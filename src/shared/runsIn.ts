import { z } from "zod";

/**
 * Where a project's crewmates run their commands (docs/worker-environments.md):
 * `null` is a working copy on the computer, the default, and each name is the
 * local container runtime that holds a container for each task.
 */
export const containerRuntimeSchema = z.enum(["docker", "podman", "container"]);
export type ContainerRuntime = z.infer<typeof containerRuntimeSchema>;

export const runsInSchema = containerRuntimeSchema.nullable();
export type RunsIn = z.infer<typeof runsInSchema>;

export const CONTAINER_RUNTIMES = containerRuntimeSchema.options;

/** The runtimes' own names. */
// i18n-exempt: product names, the same in every language
export const RUNTIME_NAMES: Readonly<Record<ContainerRuntime, string>> = {
  docker: "Docker",
  podman: "Podman",
  container: "Apple container",
};

/**
 * A saved value as read back. One this build does not know throws: read as a
 * working copy, it would run on the computer what its project keeps off it.
 * A row keeps the value as saved and this is asked where a command would run,
 * so one such task stops itself alone and never the whole list.
 */
export function savedRunsIn(value: unknown): RunsIn {
  return runsInSchema.parse(value ?? null);
}

/** What a computer says of one runtime it could hold a task's container in. */
export const runtimeFactSchema = z.object({
  runtime: containerRuntimeSchema,
  /** `stopped`: installed, and its engine or service does not answer. */
  state: z.enum(["ready", "stopped", "missing"]),
});
export type RuntimeFact = z.infer<typeof runtimeFactSchema>;
