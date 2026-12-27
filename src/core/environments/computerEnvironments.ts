import { createHash } from "node:crypto";
import { join } from "node:path";
import type { LoadLine } from "../placed/loadLine";
import { TaskEnvironments, type TaskEnvironmentsOptions } from "./taskEnvironments";

/**
 * This computer's task containers, on the home and on every computer that
 * runs work alike. `dataDir` is the app profile's own, whose hash marks each
 * container it makes, so two profiles on one computer keep apart.
 */
export function computerEnvironments(options: {
  dataDir: string;
  /** The folder the app's `worker-environments` scripts ship in (electron-builder.yml). */
  resourcesDir: string;
  folderOf: TaskEnvironmentsOptions["folderOf"];
  runsInside: TaskEnvironmentsOptions["runsInside"];
  load?: LoadLine;
  /** Takes a resource reading here, which the line then hears (`ResourceSampler.readAgain`). */
  sample?: () => Promise<unknown>;
  log: (line: string) => void;
  hostOf?: TaskEnvironmentsOptions["hostOf"];
}): TaskEnvironments {
  const { dataDir, resourcesDir, folderOf, runsInside, load, sample, log, hostOf } = options;
  return new TaskEnvironments({
    stateDir: join(dataDir, "environments"),
    scriptsDir: join(resourcesDir, "worker-environments"),
    owner: `infinitary-${createHash("sha256").update(dataDir).digest("hex").slice(0, 12)}`,
    folderOf,
    runsInside,
    ...(load ? { load: (taskId: string) => load.forTask(taskId) } : {}),
    // A reading someone else asked for serves the line too, so none is taken beside it.
    ...(load && sample
      ? {
          reading: () => {
            // i18n-exempt: a log line
            if (load.unread)
              sample().catch((error: unknown) => log(`no resource reading: ${String(error)}`));
          },
        }
      : {}),
    log,
    ...(hostOf ? { hostOf } : {}),
  });
}
