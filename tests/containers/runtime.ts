import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { containerRuntimeSchema } from "../../src/shared/runsIn";
import { scratchDir } from "../helpers/scratchDirs";

/** The runtime this computer has, as the journey's own shell reaches it: never through the app. */
export const RUNTIME = containerRuntimeSchema.parse(
  process.env.INFINITARY_CONTAINER_RUNTIME ?? "docker",
);

/** A runtime that never answers fails its step here, since a blocked worker can end no test. */
const run = (...args: string[]) =>
  execFileSync(RUNTIME, args, { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" }).trim();

/**
 * What the app's environment needs to reach this computer's own runtime.
 * Podman keeps its images and containers in the person's home, and a journey's
 * app has a throwaway one: its Podman would download the image again into a
 * store of its own, whose locks are the first store's too, so both can hang.
 */
export function runtimeEnv(): Record<string, string> {
  if (RUNTIME !== "podman") return {};
  const { store } = JSON.parse(run("info", "--format", "json"));
  const file = join(scratchDir("infinitary-podman-"), "storage.conf");
  writeFileSync(
    file,
    `[storage]\ndriver = "${store.graphDriverName}"\ngraphroot = "${store.graphRoot}"\nrunroot = "${store.runRoot}"\n`,
  );
  return { CONTAINERS_STORAGE_CONF: file };
}

/** Every container on this computer by name, stopped ones too. */
export function containers(): string[] {
  const listed =
    RUNTIME === "container" ? run("ls", "-a", "-q") : run("ps", "-a", "--format", "{{.Names}}");
  return listed.split("\n").filter(Boolean).sort();
}

/** Someone else's container, which no task's close may touch. Answers its removal. */
export function startBystander(name: string): () => void {
  run("run", "-d", "--name", name, "docker.io/library/node:24-bookworm", "sleep", "600");
  return () => void run("rm", "-f", name);
}

export const readInside = (name: string, file: string): string => run("exec", name, "cat", file);
