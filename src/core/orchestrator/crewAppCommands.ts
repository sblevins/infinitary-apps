import { contractChange } from "../connection/contractChanges";
import { SERVES_APP_COMMANDS } from "../placed/placedSpecs";
import { LOCAL_MACHINE_ID } from "../session/session";
import type { CrewmateSpec } from "./crewSession";
import type { CrewSupervisorOptions } from "./crewSupervisorOptions";

type Reach = Pick<CrewSupervisorOptions, "taskCommands" | "machines">;

/** A computer that runs work answers the crewmate's guides from its own build (`crew-guides.md`). */
const CREW_GUIDES = contractChange("crew-guides");

/** Where a crewmate runs the app's commands: its shell, or its command tool. */
export type AppCommandsCarrier = "shell" | "tool";

/**
 * Where a crewmate runs the app's commands (docs/axi-commands.md, "Served as
 * commands"): in its shell where a task channel grants them, here by this
 * Mac's channel or there by a computer that lists the change and supports task
 * commands independently of its browser; otherwise through its command tool
 * over the tools it holds ("With no task channel"). An unsafe data reader has
 * no shell, so it is served only the tool. A computer that can serve neither
 * is refused at its open as behind (`appCommandsRefusal`).
 */
export function appCommandsCarrier(
  reach: Reach,
  crewmate: Pick<CrewmateSpec, "machineId" | "fenced">,
): AppCommandsCarrier {
  if (crewmate.fenced) return "tool";
  if (crewmate.machineId === LOCAL_MACHINE_ID)
    return reach.taskCommands?.grantAppTools !== undefined ? "shell" : "tool";
  const machines = reach.machines;
  return machines?.keepsTaskCommands?.(crewmate.machineId) === true &&
    machines.listsChange?.(crewmate.machineId, SERVES_APP_COMMANDS) === true
    ? "shell"
    : "tool";
}

/**
 * Whether a crewmate can open its guides (`crewGuides.ts`): through the commands it is served,
 * here or on a computer that lists the change. Any other - an unsafe data reader, an older
 * computer - reads each guide's text whole in its prompt instead.
 */
export function opensGuides(
  reach: Reach,
  crewmate: Pick<CrewmateSpec, "machineId" | "fenced">,
): boolean {
  if (crewmate.fenced) return false;
  return (
    crewmate.machineId === LOCAL_MACHINE_ID ||
    reach.machines?.listsChange?.(crewmate.machineId, CREW_GUIDES) === true
  );
}

/**
 * The crewmate as its session opens, naming its command tool where no shell carries its commands
 * and whether its prompt names its guides in place of their texts.
 */
export function withAppCommands(reach: Reach, crewmate: CrewmateSpec): CrewmateSpec {
  return {
    ...crewmate,
    ...(appCommandsCarrier(reach, crewmate) === "tool" ? { appCommandTool: true as const } : {}),
    ...(opensGuides(reach, crewmate) ? { guides: true as const } : {}),
  };
}
