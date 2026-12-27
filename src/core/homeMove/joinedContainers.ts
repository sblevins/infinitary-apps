import { join } from "node:path";
import { computerEnvironments } from "../environments/computerEnvironments";
import type { TaskEnvironmentsOptions } from "../environments/taskEnvironments";
import { pathExists } from "../workspace/worktreeLink";
import { serviceBeside } from "./joinHere";

/**
 * Destroys the containers of the work service this first mate took over
 * (docs/devices.md, "Moving the first mate"): their tasks open new ones under
 * this profile's own mark. A service that still runs beside it keeps its own.
 */
export async function endJoinedContainers(options: {
  homeData: string;
  resourcesDir: string;
  log: (line: string) => void;
  hostOf?: TaskEnvironmentsOptions["hostOf"];
}): Promise<void> {
  const { homeData, ...rest } = options;
  const dataDir = join(homeData, "work");
  if (!(await pathExists(join(dataDir, "environments"))) || serviceBeside(homeData)) return;
  await computerEnvironments({
    ...rest,
    dataDir,
    folderOf: (taskId) => join(dataDir, "tasks", taskId),
    runsInside: () => true,
  }).sweep(() => false);
}
