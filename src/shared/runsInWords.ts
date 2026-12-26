import * as m from "./i18n/messages.generated";
import { containerRuntimeSchema, RUNTIME_NAMES } from "./runsIn";

/**
 * A project's Runs in, as its row and its change card name it. A saved name
 * this build does not know is shown as it stands, since the start that reads
 * it refuses and the person has to find what to change.
 */
export function runsInLabel(value: string | null | undefined): string {
  if (value == null) return m.settingsProjectsRunsInWorkingCopy();
  const known = containerRuntimeSchema.safeParse(value);
  return known.success ? RUNTIME_NAMES[known.data] : value;
}
