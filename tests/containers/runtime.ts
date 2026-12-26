import { execFileSync } from "node:child_process";
import { containerRuntimeSchema } from "../../src/shared/runsIn";

/** The runtime this computer has, as the journey's own shell reaches it: never through the app. */
export const RUNTIME = containerRuntimeSchema.parse(
  process.env.INFINITARY_CONTAINER_RUNTIME ?? "docker",
);

const run = (...args: string[]) => execFileSync(RUNTIME, args, { encoding: "utf8" }).trim();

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
