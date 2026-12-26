import { mkdir } from "node:fs/promises";
import { RUNTIME_NAMES } from "@shared/runsIn";
import { containedCrewSpec } from "../axi/crewCommandTool";
import type { SessionSpec } from "../session/session";
import type { TaskEnvironments } from "./taskEnvironments";

// i18n-exempt: said to the first mate and an agent as an open's failure
const NOT_HERE =
  "This computer's Infinitary cannot open a container, so this task's commands have nowhere to run";

/**
 * A crewmate's spec as this computer opens it: with the task's container open
 * and every command going into it, or as it came for a task in a working
 * copy. A container that cannot open fails the session's open, so no command
 * ever runs on the computer in its place.
 */
export async function containedOpen(
  environments: Pick<TaskEnvironments, "open"> | undefined,
  spec: SessionSpec,
  folders: readonly string[],
): Promise<SessionSpec> {
  const { runsIn: runtime } = spec;
  if (!runtime) return spec;
  if (!environments) throw new Error(NOT_HERE);
  // A runtime makes a missing shared folder itself, as root on some computers.
  for (const folder of folders) await mkdir(folder, { recursive: true, mode: 0o700 });
  const { enter } = await environments.open({
    taskId: spec.owner,
    runtime,
    cwd: spec.cwd,
    folders,
  });
  return containedCrewSpec(spec, { enter, runtime: RUNTIME_NAMES[runtime] });
}
