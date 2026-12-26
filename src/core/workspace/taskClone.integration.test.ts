import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { service } from "../../../tests/helpers/workspaceServices";
import { adoptTaskBranch } from "./adoptTaskBranch";
import { followFolder } from "./folderFollow";
import { git } from "./git";
import { taskOfBranch } from "./taskBranches";
import { syncTaskClone } from "./taskClone";
import { keptRefFor } from "./workspaceRefs";

/**
 * The approved plan's words (INF-18976): "Each task gets its own clone and
 * container, with the clone ... mounted at [its] own path". The clone must
 * hold nothing of the project's to change, and what a crewmate leaves in it
 * must be saved at its close as a worktree's is (docs/helper.md, "One rule on
 * every computer").
 */

// Integration budget (docs/test-cohorts.md): real git, some thirty git processes a test.
vi.setConfig({ testTimeout: 15_000 });

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

const ME = ["-c", "user.name=Crew", "-c", "user.email=crew@example.test"];

async function commit(dir: string, file: string, text: string, message: string): Promise<string> {
  writeFileSync(join(dir, file), text);
  await git(dir, ["add", file]);
  await git(dir, [...ME, "commit", "--quiet", "-m", message]);
  return git(dir, ["rev-parse", "HEAD"]);
}

/** Every task but this one runs in a container of its own. */
const WORKTREE_TASK = "11112222";
const clones = () => service({ ownClone: (taskId) => taskId !== WORKTREE_TASK });

async function cloned(branch?: string) {
  const { workspace, paths } = await clones();
  const repo = paths.defaultWorkspaceDir;
  const copy = await workspace.createTaskWorktree("aabbccdd", repo, undefined, undefined, branch);
  return { workspace, paths, repo, copy };
}

const refs = async (repo: string) =>
  (await git(repo, ["for-each-ref", "--format=%(refname) %(objectname)"])).split("\n");

describe("a task's own clone", () => {
  it("holds its own objects and names the project's address, never its folder or a sign-in", async () => {
    const { workspace, paths } = await clones();
    const repo = paths.defaultWorkspaceDir;
    await git(repo, ["remote", "add", "origin", "https://me:t0ken@forge.example/team/shop.git"]);
    const main = await git(repo, ["rev-parse", "main"]);
    await git(repo, ["update-ref", "refs/remotes/origin/main", main]);
    await git(repo, ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
    const other = await workspace.createTaskWorktree(WORKTREE_TASK, repo, undefined, {
      origin: "https://forge.example/other/shop.git",
    });
    const { cwd, branch } = await workspace.createTaskWorktree(
      "aabbccdd",
      repo,
      { sha: main, ref: "main", fetch: "none" },
      { origin: "https://forge.example/team/shop.git" },
    );
    expect(await git(cwd, ["rev-parse", "--absolute-git-dir"])).toBe(
      await git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
    );
    const config = readFileSync(join(cwd, ".git", "config"), "utf8");
    expect(config).toContain("https://forge.example/team/shop.git");
    for (const kept of [repo, "t0ken", other.branch]) expect(config).not.toContain(kept);
    expect(await git(cwd, ["symbolic-ref", "refs/remotes/origin/HEAD"])).toBe(
      "refs/remotes/origin/main",
    );
    expect(await git(cwd, ["branch", "--show-current"])).toBe(branch);
    expect(await git(cwd, ["status", "--porcelain"])).toBe("");
    // The project's folder can go: nothing the clone needs is in it.
    renameSync(repo, `${repo}-away`);
    expect(await git(cwd, ["fsck", "--connectivity-only"])).not.toContain("missing");
  });

  it("brings its branch to the project's repository, with commits made elsewhere in it kept apart", async () => {
    const { repo, copy } = await cloned();
    const { cwd, branch } = copy;
    const before = await refs(repo);
    const own = await commit(cwd, "own.txt", "own", "own work");
    await git(cwd, ["checkout", "--quiet", "-b", "side", "main"]);
    const side = await commit(cwd, "side.txt", "side", "side work");
    await syncTaskClone(cwd);
    expect(await git(repo, ["rev-parse", branch])).toBe(own);
    const added = (await refs(repo)).filter((ref) => !before.includes(ref));
    expect(added.sort()).toEqual(
      [`refs/heads/${branch} ${own}`, `refs/infinitary/clone/aabbccdd/${side} ${side}`].sort(),
    );
  });

  it("saves its commits, its other branches, a stash and its edits when it closes, then leaves nothing", async () => {
    const { workspace, repo, copy } = await cloned();
    const { cwd, branch } = copy;
    const own = await commit(cwd, "own.txt", "own", "own work");
    writeFileSync(join(cwd, "own.txt"), "stashed");
    await git(cwd, [...ME, "stash"]);
    const stash = await git(cwd, ["rev-parse", "stash@{0}"]);
    await git(cwd, ["checkout", "--quiet", "-b", "side", "main"]);
    const side = await commit(cwd, "side.txt", "side", "side work");
    await git(cwd, ["checkout", "--quiet", branch]);
    writeFileSync(join(cwd, "edit.txt"), "not committed");

    expect(await workspace.taskWorkStatus(copy, { strict: true })).toMatchObject({ dirty: true });
    const retired = await workspace.retireTaskWorktree(copy);
    expect(retired).toMatchObject({ outcome: "removed", kept: { ref: keptRefFor("aabbccdd") } });
    const kept = keptRefFor("aabbccdd");
    expect(await git(repo, ["show", `${kept}:edit.txt`])).toBe("not committed");
    const parents = (await git(repo, ["rev-list", "--parents", "-1", kept])).split(" ").slice(1);
    expect(parents.sort()).toEqual([own, side, stash].sort());
    expect(existsSync(cwd)).toBe(false);
    expect(readdirSync(join(cwd, ".."))).toEqual([]);
    expect((await refs(repo)).map((ref) => ref.split(" ")[0])).toEqual(["refs/heads/main", kept]);
  });

  it("closes with nothing saved when it holds nothing new", async () => {
    const { workspace, copy } = await cloned();
    expect(await workspace.retireTaskWorktree(copy)).toEqual({ outcome: "removed", kept: null });
  });

  it("is found again with no record of it, as a boot finds a folder a crash left", async () => {
    const { workspace, repo, copy } = await cloned();
    const own = await commit(copy.cwd, "own.txt", "own", "own work");
    expect(workspace.listWorktreeDirs()).toEqual(["aabbccdd"]);
    expect(await workspace.workspaceAt("aabbccdd")).toEqual({
      taskId: "aabbccdd",
      cwd: copy.cwd,
      branch: copy.branch,
      repoDir: repo,
    });
    expect(await git(repo, ["rev-parse", copy.branch])).toBe(own);
  });

  it("is used again by a retry, and takes a standing worktree's place only where it holds no edits", async () => {
    let contained = true;
    const { workspace, paths } = await service({ ownClone: () => contained });
    const repo = paths.defaultWorkspaceDir;
    const copy = await workspace.createTaskWorktree("aabbccdd", repo);
    const own = await commit(copy.cwd, "own.txt", "own", "own work");
    expect(await workspace.createTaskWorktree("aabbccdd", repo)).toEqual({
      taskId: "aabbccdd",
      cwd: copy.cwd,
      branch: copy.branch,
      repoDir: repo,
    });
    expect(await git(copy.cwd, ["rev-parse", "HEAD"])).toBe(own);
    contained = false;
    await workspace.createTaskWorktree(WORKTREE_TASK, repo);
    contained = true;
    const cwd = join(paths.worktreesDir, WORKTREE_TASK);
    writeFileSync(join(cwd, "draft.txt"), "not saved yet");
    await expect(workspace.createTaskWorktree(WORKTREE_TASK, repo)).rejects.toThrow(
      "The working copy has edits; nothing was replaced.",
    );
    expect(readFileSync(join(cwd, "draft.txt"), "utf8")).toBe("not saved yet");
    rmSync(join(cwd, "draft.txt"));
    await workspace.createTaskWorktree(WORKTREE_TASK, repo);
    expect(lstatSync(join(cwd, ".git")).isDirectory()).toBe(true);
  });

  it("starts a review at its builder's commit and moves on with it", async () => {
    const { workspace, repo, copy } = await cloned();
    const review = (at: { headSha: string; previousHead?: string }) =>
      workspace.createTaskWorktree("22223333", repo, at);
    const first = await commit(copy.cwd, "own.txt", "one", "one");
    await syncTaskClone(copy.cwd);
    const reviewer = await review({ headSha: first });
    expect(await git(reviewer.cwd, ["rev-parse", "HEAD"])).toBe(first);
    const second = await commit(copy.cwd, "own.txt", "two", "two");
    await syncTaskClone(copy.cwd);
    await review({ headSha: second, previousHead: first });
    expect(readFileSync(join(reviewer.cwd, "own.txt"), "utf8")).toBe("two");
    expect(await git(repo, ["rev-parse", reviewer.branch])).toBe(second);
  });

  it("follows its task to a rebuilt branch", async () => {
    const { repo, copy } = await cloned("inf/first");
    await git(copy.cwd, ["checkout", "--quiet", "-b", "inf/rebuilt"]);
    const head = await commit(copy.cwd, "own.txt", "own", "rebuilt");
    await adoptTaskBranch({
      repoDir: repo,
      cwd: copy.cwd,
      taskId: "aabbccdd",
      from: "inf/first",
      to: "inf/rebuilt",
    });
    expect(await taskOfBranch(repo, "inf/rebuilt")).toBe("aabbccdd");
    expect(await taskOfBranch(repo, "inf/first")).toBeNull();
    expect(await git(repo, ["rev-parse", "inf/rebuilt"])).toBe(head);
  });

  it("brings its commits to the project's folder once that folder moved", async () => {
    const { repo, copy } = await cloned();
    const moved = `${repo}-moved`;
    renameSync(repo, moved);
    const followed = await followFolder(moved, [{ cwd: copy.cwd, branch: copy.branch }]);
    expect(followed).not.toHaveProperty("missing");
    const own = await commit(copy.cwd, "own.txt", "own", "own work");
    await syncTaskClone(copy.cwd);
    expect(await git(moved, ["rev-parse", copy.branch])).toBe(own);
  });

  it("never reads another repository a command inside put in its place", async () => {
    const { workspace, repo, copy } = await cloned();
    const elsewhere = scratchDir("infinitary-elsewhere-");
    renameSync(join(copy.cwd, ".git"), join(elsewhere, "git"));
    writeFileSync(join(copy.cwd, ".git"), `gitdir: ${join(repo, ".git")}\n`);
    await expect(syncTaskClone(copy.cwd)).rejects.toThrow("no longer holds a git repository");
    expect(await workspace.retireTaskWorktree(copy)).toMatchObject({ outcome: "kept" });
    expect(existsSync(copy.cwd)).toBe(true);
  });

  it("starts no program its own settings name when the app reads it", async () => {
    const { copy } = await cloned();
    const ran = join(scratchDir("infinitary-ran-"), "ran");
    await git(copy.cwd, ["config", "core.fsmonitor", `touch '${ran}'; false`]);
    await git(copy.cwd, ["status", "--porcelain"]);
    expect(existsSync(ran)).toBe(false);
  });
});
