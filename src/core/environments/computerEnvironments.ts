import { createHash } from "node:crypto";
import { join } from "node:path";
import type { LoadLine } from "../placed/loadLine";
import { TaskEnvironments } from "./taskEnvironments";

/**
 * This computer's task containers, on the home and on every computer that
 * runs work alike. `dataDir` is the app profile's own, whose hash marks each
 * container it makes, so two profiles on one computer keep apart.
 */
export function computerEnvironments(options: {
  dataDir: string;
  /** The folder the app's `worker-environments` scripts ship in (electron-builder.yml). */
  resourcesDir: string;
  folderOf: (taskId: string) => string;
  load?: LoadLine;
  log: (line: string) => void;
}): TaskEnvironments {
  const { dataDir, resourcesDir, folderOf, load, log } = options;
  return new TaskEnvironments({
    stateDir: join(dataDir, "environments"),
    scriptsDir: join(resourcesDir, "worker-environments"),
    owner: `infinitary-${createHash("sha256").update(dataDir).digest("hex").slice(0, 12)}`,
    folderOf,
    ...(load ? { load: (taskId: string) => load.forTask(taskId) } : {}),
    log,
  });
}
