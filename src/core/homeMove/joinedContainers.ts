import { join } from "node:path";
import { endEveryContainer } from "../environments/computerEnvironments";
import type { TaskEnvironmentsOptions } from "../environments/taskEnvironments";
import { serviceBeside } from "./joinHere";

/**
 * Destroys the containers of the work service this first mate took over
 * (docs/devices.md, "Moving the first mate"): their tasks open new ones under
 * this profile's own mark. A service that still runs beside it keeps its own.
 */
export async function endJoinedContainers(options: {
  homeData: string;
  log: (line: string) => void;
  hostOf?: TaskEnvironmentsOptions["hostOf"];
}): Promise<void> {
  const { homeData, ...rest } = options;
  if (!serviceBeside(homeData))
    await endEveryContainer({ ...rest, dataDir: join(homeData, "work") });
}
