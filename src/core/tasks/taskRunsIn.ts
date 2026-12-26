import type { RepoView } from "@shared/repos";
import { type RunsIn, savedRunsIn } from "@shared/runsIn";
import type { TaskRecord } from "../storage/taskRecordTypes";

/**
 * Where a task's commands run (docs/worker-environments.md, "In the app"):
 * as settled at its start, else as its project says now. Work done in a
 * folder itself, such as a folder repair or the personal workspace, and a
 * reader, which runs no command, never have a container.
 */
export function runsInOf(
  record: Pick<TaskRecord, "startedAt" | "runsIn" | "shape">,
  repo: Pick<RepoView, "kind" | "runsIn"> | undefined,
): RunsIn {
  if (record.startedAt) return savedRunsIn(record.runsIn);
  if (!repo || repo.kind === "personal") return null;
  if (record.shape?.in_place || record.shape?.unsafe_data_reader) return null;
  return savedRunsIn(repo.runsIn);
}
