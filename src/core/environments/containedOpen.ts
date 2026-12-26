import { mkdir } from "node:fs/promises";
import { RUNTIME_NAMES } from "@shared/runsIn";
import { saidPart } from "../../shared/i18n/said";
import { SaidError } from "../../shared/i18n/saidError";
import { containedCrewSpec } from "../axi/crewCommandTool";
import { APP_COMMAND_TOOL_NAME } from "../axi/names";
import type { SessionSpec } from "../session/session";
import type { BoundTool } from "../session/tools";
import { syncTaskClone } from "../workspace/taskClone";
import { runtimeRefusal } from "./runtimeFacts";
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
  environments: Pick<TaskEnvironments, "open" | "fact"> | undefined,
  spec: SessionSpec,
  folders: readonly string[],
): Promise<SessionSpec> {
  const { runsIn: runtime } = spec;
  if (!runtime) return spec;
  if (!environments) throw new Error(NOT_HERE);
  // Its own program runs its commands, so no container could hold them.
  if (spec.binding.backend === "antigravity")
    throw new SaidError(saidPart("crewmateContainerNoAntigravity"));
  // A runtime makes a missing shared folder itself, as root on some computers.
  for (const folder of folders) await mkdir(folder, { recursive: true, mode: 0o700 });
  const { enter } = await environments
    .open({ taskId: spec.owner, runtime, cwd: spec.cwd, folders })
    .catch(async (caught: unknown) => {
      // A runtime that stopped since the task began, as with its computer, is named with what helps.
      const refused = runtimeRefusal(await environments.fact(runtime), null);
      throw refused ? new SaidError(refused) : caught;
    });
  const contained = containedCrewSpec(spec, { enter, runtime: RUNTIME_NAMES[runtime] });
  return { ...contained, tools: contained.tools.map((tool) => afterSync(tool, spec.cwd)) };
}

/**
 * The app reads a task's commits in the project's repository, so its clone's
 * go there before each of the app's commands. One that cannot be read stops
 * no command, a report that says so among them: each reading that needs the
 * commits brings them itself and fails there.
 */
function afterSync(tool: BoundTool, cwd: string): BoundTool {
  if (tool.name !== APP_COMMAND_TOOL_NAME) return tool;
  return {
    ...tool,
    run: async (params, signal) => {
      await syncTaskClone(cwd).catch((caught: unknown) =>
        console.warn(`[environments] the commits of ${cwd} did not come home:`, caught),
      );
      return tool.run(params, signal);
    },
  };
}
