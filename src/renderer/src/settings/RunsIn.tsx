import * as m from "@shared/i18n/messages.generated";
import type { RepoView } from "@shared/repos";
import { CONTAINER_RUNTIMES, type RunsIn, runsInSchema } from "@shared/runsIn";
import { runsInLabel } from "@shared/runsInWords";

/**
 * A project's Runs in (design skill `components/devices/RunsIn`;
 * docs/worker-environments.md, "In the app"): whether its next task's
 * commands run in a working copy on the computer or in a local container. A
 * value this build does not know stays shown, as an option of its own.
 */
export function RunsInControl({
  repo,
  onChoose,
}: {
  repo: Pick<RepoView, "runsIn">;
  onChoose: (runsIn: RunsIn) => void;
}) {
  const chosen = repo.runsIn ?? null;
  const unknown = chosen !== null && !runsInSchema.safeParse(chosen).success;
  return (
    <select
      aria-label={m.settingsProjectsRunsIn()}
      className="fm-runs-on"
      value={chosen ?? ""}
      onChange={(event) => onChoose(runsInSchema.parse(event.target.value || null))}
    >
      <option value="">{runsInLabel(null)}</option>
      <optgroup label={m.settingsProjectsRunsInContainer()}>
        {CONTAINER_RUNTIMES.map((runtime) => (
          <option key={runtime} value={runtime}>
            {runsInLabel(runtime)}
          </option>
        ))}
      </optgroup>
      {unknown && (
        <option value={chosen} disabled>
          {runsInLabel(chosen)}
        </option>
      )}
    </select>
  );
}
