import { copyFile, lstat, mkdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { KeyedTurns } from "../keyedTurns";
import { git, inheritWorktreeRemotes, taskRemoteName } from "./git";
import { lacking, localFetch } from "./localFetch";
import { type TaskClone, taskCloneAt, taskCloneFile } from "./taskCloneFile";
import { cloneRefPrefix, cloneTreeRefFor } from "./workspaceRefs";
import { pathExists } from "./worktreeLink";

/**
 * The clone a task gets when its commands run in a container
 * (docs/worker-environments.md, "In the app"). A git worktree keeps its
 * objects, refs and settings in the project's own folder, which a container
 * would then have to be given whole, with every other task's work in it to
 * change. A clone holds only copies.
 *
 * The app reads a task's branch, commits and saved work in the project's
 * repository, so the clone's go back there (`syncTaskClone`) before each
 * reading; the app fetches them, and nothing inside the container reaches
 * the project.
 */

const turns = new KeyedTurns();

/** The repository the working copy at `cwd` belongs to: the one its clone was made from, or its worktree's. */
export async function repositoryAt(cwd: string): Promise<string> {
  const clone = taskCloneAt(cwd);
  if (clone) return clone.repoDir;
  const common = await git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return basename(common) === ".git" ? dirname(common) : common;
}

/**
 * Makes the task's clone of `repoDir` at `cwd`, on `branch` as `repoDir`
 * holds it. It is made beside its place and moved there whole, its note
 * first, so a quit on the way leaves a folder no start takes for a copy.
 */
export async function makeTaskClone(input: TaskClone & { cwd: string }): Promise<void> {
  const { cwd, repoDir, branch, taskId } = input;
  const making = join(dirname(cwd), `.cloning-${taskId}`);
  await rm(making, { recursive: true, force: true });
  await mkdir(making, { recursive: true });
  try {
    const gitDir = join(making, ".git");
    // A hard link would let the container change the project's own objects, and
    // objects borrowed from another folder are not there inside it.
    const borrows = await pathExists(await gitFile(repoDir, "objects/info/alternates"));
    await git(dirname(cwd), [
      "clone",
      "--quiet",
      "--bare",
      borrows ? "--no-local" : "--no-hardlinks",
      "--",
      repoDir,
      gitDir,
    ]);
    await localFetch(gitDir, repoDir, [
      "+refs/remotes/*:refs/remotes/*",
      `^refs/remotes/${taskRemoteName("*")}`,
    ]);
    await carryOriginHead(repoDir, gitDir);
    await carrySettings(repoDir, gitDir);
    const exclude = await gitFile(repoDir, "info/exclude");
    if (await pathExists(exclude)) {
      await mkdir(join(gitDir, "info"), { recursive: true });
      await copyFile(exclude, join(gitDir, "info", "exclude"));
    }
    await git(gitDir, ["symbolic-ref", "HEAD", `refs/heads/${branch}`]);
    await git(gitDir, ["config", "core.bare", "false"]);
    await git(making, ["reset", "--quiet", "--hard"]);
    const clone: TaskClone = { taskId, repoDir: resolve(repoDir), branch };
    await writeFile(taskCloneFile(cwd), `${JSON.stringify(clone)}\n`, { mode: 0o600 });
    await rename(making, cwd);
  } catch (caught) {
    await rm(making, { recursive: true, force: true }).catch(() => undefined);
    throw caught;
  }
}

/**
 * Brings what the clone at `cwd` holds into its project's repository: its
 * task's branch as it stands there, and each other commit no ref of the
 * project's holds, such as a detached checkout's, another branch's or a
 * stash's, on refs of the task's own (`cloneRefPrefix`). Any other folder,
 * and a clone whose folder is gone, has nothing to bring.
 */
export function syncTaskClone(cwd: string): Promise<void> {
  if (!taskCloneAt(cwd)) return Promise.resolve();
  return turns.run(resolve(cwd), async () => {
    // Read again: a move to another branch may have been queued before this.
    const now = taskCloneAt(cwd);
    if (now && (await pathExists(cwd))) await bringHome(cwd, now);
  });
}

async function bringHome(cwd: string, { taskId, repoDir, branch }: TaskClone): Promise<void> {
  const gitDir = await ownGitDir(cwd);
  const read = (args: string[]) => git(gitDir, args).catch(() => "");
  const heads = new Map(
    // i18n-exempt: a git format
    (await git(gitDir, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads"]))
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split(" ") as [string, string]),
  );
  const own = heads.get(`refs/heads/${branch}`);
  const here = await git(repoDir, [
    "rev-parse",
    "--verify",
    "--quiet",
    `refs/heads/${branch}`,
  ]).catch(() => "");
  const head = await read(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  const tips = new Set([
    head,
    ...heads.values(),
    ...(await read(["reflog", "show", "--format=%H", "refs/stash"])).split("\n"),
  ]);
  tips.delete("");
  if (own) tips.delete(own);

  const prefix = cloneRefPrefix(taskId);
  const kept = new Set(
    (await git(repoDir, ["for-each-ref", "--format=%(objectname)", prefix]))
      .split("\n")
      .filter(Boolean),
  );
  const bring = own && own !== here ? [`+${own}:refs/heads/${branch}`] : [];
  // A branch only fetched inside holds nothing made there; the checkout is read from here either way.
  for (const sha of await lacking(repoDir, [...tips]))
    if (
      sha === head ||
      (await git(gitDir, ["rev-list", "--count", "-1", sha, "--not", "--remotes"])) !== "0"
    )
      bring.push(`+${sha}:${prefix}${sha}`);
  await localFetch(repoDir, gitDir, bring);
  for (const sha of kept)
    if (!tips.has(sha)) await git(repoDir, ["update-ref", "-d", `${prefix}${sha}`]);
}

/** The commits of the clone at `cwd` that are on none of the project's own refs, as last brought. */
export async function strayCloneTips(cwd: string): Promise<string[]> {
  const clone = taskCloneAt(cwd);
  if (!clone) return [];
  const found = await git(clone.repoDir, [
    "for-each-ref",
    "--format=%(objectname)",
    cloneRefPrefix(clone.taskId),
  ]);
  return found.split("\n").filter(Boolean);
}

/**
 * Runs `use` while the project's repository holds `tree`, one written in the
 * working copy at `cwd` and on no commit yet; a worktree's is there already.
 */
export async function withTree<T>(cwd: string, tree: string, use: () => Promise<T>): Promise<T> {
  const clone = taskCloneAt(cwd);
  if (!clone) return use();
  const ref = cloneTreeRefFor(clone.taskId);
  await localFetch(clone.repoDir, await ownGitDir(cwd), [`+${tree}:${ref}`]);
  try {
    return await use();
  } finally {
    await git(clone.repoDir, ["update-ref", "-d", ref]);
  }
}

/**
 * Gives the clone at `cwd` what `names` stand for in the project's
 * repository, each under the same name: a full ref, a branch, or a commit's
 * id, which gets a ref of its own. A name the project no longer holds is left
 * out, as a brief may name a branch that went since.
 */
export async function giveToClone(cwd: string, names: readonly string[]): Promise<void> {
  const clone = taskCloneAt(cwd);
  if (!clone) return;
  const given: string[] = [];
  for (const name of names) {
    if (/^[0-9a-f]{40,64}$/.test(name)) given.push(`+${name}:refs/infinitary/given/${name}`);
    else {
      const ref = name.startsWith("refs/") ? name : `refs/heads/${name}`;
      // The clone's own branch is where its work is, and never goes back to what the project holds.
      if (ref !== `refs/heads/${clone.branch}` && (await holds(clone.repoDir, ref)))
        given.push(`+${ref}:${ref}`);
    }
  }
  await localFetch(await ownGitDir(cwd), clone.repoDir, given);
}

function holds(repoDir: string, ref: string): Promise<boolean> {
  return git(repoDir, ["rev-parse", "--verify", "--quiet", ref]).then(
    () => true,
    () => false,
  );
}

/** Binds the clone's own `branch` to the task's remote, as the project's repository binds it. */
export async function bindCloneRemote(
  cwd: string,
  remote: { origin: string; pushOrigin?: string } | undefined,
  branch: string,
): Promise<void> {
  if (remote && taskCloneAt(cwd)) await inheritWorktreeRemotes(cwd, cwd, remote, branch);
}

/** The clone's task branch is `to` from now on (`adoptTaskBranch`), and its commits come home as that. */
export async function moveCloneBranch(cwd: string, to: string): Promise<void> {
  if (await renote(cwd, { branch: to })) await syncTaskClone(cwd);
}

/** The project's repository is at `repoDir` from now on: its folder moved. */
export async function moveCloneHome(cwd: string, repoDir: string): Promise<void> {
  await renote(cwd, { repoDir: resolve(repoDir) });
}

/** Changes the clone's note between its syncs, whole; answers whether it is a clone and it changed. */
function renote(cwd: string, change: Partial<TaskClone>): Promise<boolean> {
  return turns.run(resolve(cwd), async () => {
    const clone = taskCloneAt(cwd);
    if (!clone) return false;
    const text = JSON.stringify({ ...clone, ...change });
    if (text === JSON.stringify(clone)) return false;
    const file = taskCloneFile(cwd);
    await writeFile(`${file}.new`, `${text}\n`, { mode: 0o600 });
    await rename(`${file}.new`, file);
    return true;
  });
}

/** Once the clone's folder is gone: its note, and the refs its other commits came home on. */
export async function forgetTaskClone(cwd: string): Promise<void> {
  const clone = taskCloneAt(cwd);
  if (!clone) return;
  for (const sha of await strayCloneTips(cwd).catch(() => []))
    await git(clone.repoDir, ["update-ref", "-d", `${cloneRefPrefix(clone.taskId)}${sha}`]);
  await rm(taskCloneFile(cwd), { force: true });
}

/**
 * The clone's git folder, refused unless it is a folder of the clone's own:
 * a link or a file in its place, which a command inside can leave, would
 * have the app read some other repository as the task's.
 */
async function ownGitDir(cwd: string): Promise<string> {
  const gitDir = join(cwd, ".git");
  const own = await lstat(gitDir).catch(() => undefined);
  if (!own?.isDirectory()) throw new Error(`${cwd} no longer holds a git repository of its own.`);
  return realpath(gitDir);
}

async function gitFile(repoDir: string, path: string): Promise<string> {
  return git(repoDir, ["rev-parse", "--path-format=absolute", "--git-path", path]);
}

/** A fetch writes what a symbolic ref points at, so origin's named default branch is set again. */
async function carryOriginHead(repoDir: string, gitDir: string): Promise<void> {
  const head = "refs/remotes/origin/HEAD";
  const named = await git(repoDir, ["symbolic-ref", "--quiet", head]).catch(() => "");
  if (named) await git(gitDir, ["symbolic-ref", head, named]);
}

/**
 * The project's remotes and what its branches follow, as its repository has
 * them, without any task's (`taskRemoteName`), and no address with its
 * sign-in: `origin` would otherwise name the project's folder, which a
 * container does not hold.
 */
async function carrySettings(repoDir: string, gitDir: string): Promise<void> {
  await git(gitDir, ["config", "--remove-section", "remote.origin"]).catch(() => "");
  const settings = await git(
    repoDir,
    ["config", "--local", "--null", "--get-regexp", "^(remote|branch|extensions\\.partialclone)"],
    { trim: false },
  ).catch(() => "");
  const entries = settings
    .split("\0")
    .filter((entry) => entry.includes("\n"))
    .map((entry) => {
      const at = entry.indexOf("\n");
      const key = entry.slice(0, at);
      const [, kind, name = ""] = /^(remote|branch)\.(.+)\.[^.]+$/.exec(key) ?? [];
      return { key, value: entry.slice(at + 1), kind, name };
    });
  const isTasks = ({ key, value }: (typeof entries)[number]) =>
    /\.infinitarytask$/i.test(key) || value.startsWith(taskRemoteName(""));
  const tasks = new Set(
    entries.filter((entry) => entry.kind === "branch" && isTasks(entry)).map(({ name }) => name),
  );
  for (const { key, value, kind, name } of entries) {
    if (kind === "branch" && tasks.has(name)) continue;
    if (kind === "remote" && name.startsWith(taskRemoteName(""))) continue;
    const isAddress = /\.(url|pushurl)$/i.test(key);
    await git(gitDir, ["config", "--add", key, isAddress ? withoutSignIn(value) : value]);
  }
}

/** `https://name:token@host/path` as `https://host/path`; an SSH address keeps its user name, which is no secret. */
function withoutSignIn(address: string): string {
  return address.replace(/^(https?:\/\/)[^/@]*@/i, "$1");
}
