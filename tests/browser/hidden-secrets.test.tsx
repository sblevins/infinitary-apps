import type { CrewTranscript } from "@shared/crewTranscript";
import type { ShownSecret } from "@shared/hiddenSecrets";
import { privateDetailsSecretGone } from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import type { TaskDetail } from "../../src/shared/tasks";
import { CREWMATE_FILES_TASK as TASK_ID } from "../fixtures/crewmateTabFiles";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { drawRecord } from "./recordFrame";
import { stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * What a window draws for a secret the app hid when the home's answer is not the plain one
 * (docs/private-details.md, "Hidden secrets"): an older home sends no marks, so its words stay as they are, and an
 * answer that comes late or not at all shows nothing. The journey `tests/e2e/hidden-secrets.spec.ts` owns the rest.
 */

const MARK = "[redacted credential]";
const VALUE = "DEMO_PASSWORD=lantern-4417-harbour";
const WORDS = `I signed in with ${MARK} and printed a test page.`;

const transcript = (marks: boolean, revision: string): CrewTranscript => ({
  taskId: TASK_ID,
  earlier: 0,
  revision,
  lines: [
    {
      kind: "said",
      id: "u1",
      at: Date.UTC(2026, 11, 20, 17, 3),
      text: WORDS,
      ...(marks
        ? {
            hidden: {
              text: [
                {
                  start: WORDS.indexOf(MARK),
                  end: WORDS.indexOf(MARK) + MARK.length,
                  kind: "secret" as const,
                  ref: "q8Yt",
                },
              ],
            },
          }
        : {}),
    },
  ],
});

const said = () => document.querySelector<HTMLElement>('[data-crew-line="said"]');
const bar = () => said()?.querySelector<HTMLElement>("[data-inf-secret]") ?? null;

test("an older home's words stay as they are; a refused or late answer shows nothing, and the bar can be pressed again", async () => {
  const bridge = fakeBridge(subscribed(await seededHome()));
  let marks = false;
  bridge.answer("inf:tasks:crewmate", () => transcript(marks, marks ? "2" : "1"));
  const answers: ((answer: ShownSecret | null | Error) => void)[] = [];
  bridge.answer(
    "inf:tasks:secret",
    () =>
      new Promise((resolve, reject) =>
        answers.push((answer) => (answer instanceof Error ? reject(answer) : resolve(answer))),
      ),
  );
  await openSize();
  await openWindow(bridge);
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.getState().openCrewmateView(TASK_ID);
  await expect.poll(() => said()?.textContent).toContain(WORDS);
  await stageAtRest();
  expect(bar()).toBeNull();

  // The same tab once the home sends marks.
  marks = true;
  bridge.push("inf:event", { type: "turn_end", taskId: TASK_ID });
  await expect.poll(() => bar()?.dataset.infSecret).toBe("hidden");
  const press = async (count: number) => {
    await userEvent.click(bar() as HTMLElement);
    await expect.poll(() => bridge.requests("inf:tasks:secret").length).toBe(count);
  };

  await press(1);
  expect(bridge.requests("inf:tasks:secret")).toEqual([[TASK_ID, { ref: "q8Yt" }]]);
  answers[0]?.(new Error("The connection to the other computer went mid-request."));
  await press(2);
  expect(bar()?.dataset.infSecret).toBe("hidden");

  // Esc lets go of every secret, one still on its way included.
  const { hideShownPrivate } = await import("../../src/renderer/src/app/privateOnScreen");
  hideShownPrivate();
  answers[1]?.({ ref: "q8Yt", value: VALUE, places: [] });
  await press(3);
  expect(document.body.textContent).not.toContain(VALUE);
  answers[2]?.({ ref: "q8Yt", value: VALUE, places: [] });
  await expect.poll(() => bar()?.dataset.infSecret).toBe("shown");
  expect(said()?.textContent).toContain(`I signed in with ${VALUE} and printed a test page.`);

  // One the home no longer keeps says so to the keyboard that asked, with no second look needed.
  hideShownPrivate();
  await expect.poll(() => bar()?.dataset.infSecret).toBe("hidden");
  bar()?.blur();
  await userEvent.tab();
  bar()?.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => bridge.requests("inf:tasks:secret").length).toBe(4);
  answers[3]?.(null);
  await expect.poll(() => bar()?.dataset.infSecret).toBe("gone");
  await expect
    .poll(() => document.querySelector("[data-icon-label]:not([hidden])")?.textContent)
    .toBe(privateDetailsSecretGone());
});

test("a record an older home reads draws its report's words as they are, and a newer one's draws the bar", async () => {
  const detailOf = (await seededHome())["inf:tasks:detail"];
  if (typeof detailOf !== "function") throw new Error("the seeded home answers its tasks' records");
  const seeded = (await detailOf(TASK_ID)) as TaskDetail;
  const [event, row] = [seeded.events[0], seeded.activityLog[0]];
  if (!event || !row) throw new Error("the seeded record has a first event and its line");
  const older: TaskDetail = {
    ...seeded,
    events: [{ ...event, id: 7, kind: "report", text: WORDS, data: null }],
    // The line's words and its report are this test's own, not the ones the home worded or read for its timeline.
    activityLog: [{ ...row, id: 7, text: WORDS, said: undefined, change: undefined }],
    timeline: undefined,
  };
  const start = WORDS.indexOf(MARK);
  const newer: TaskDetail = {
    ...older,
    hiddenInReports: [
      { event: 7, field: "text", start, end: start + MARK.length, kind: "secret" as const },
    ],
  };
  const labels = { secret: "Hidden secret.", key: "Hidden key." };
  const secrets = {
    shown: {},
    gone: [],
    words: { point: labels, focus: labels, gone: "No longer kept." },
  };
  const holder = document.createElement("div");
  document.body.append(holder);
  const drawn = async (detail: TaskDetail) => {
    const page = await drawRecord("en", detail, "activity", holder, secrets);
    const line = page.querySelector('[data-record-section="timeline"]');
    return {
      words: line?.querySelector(".text")?.textContent === WORDS,
      bars: line?.querySelectorAll('[data-inf-secret="hidden"]').length,
    };
  };
  expect(await drawn(older)).toEqual({ words: true, bars: 0 });
  expect(await drawn(newer)).toEqual({ words: true, bars: 1 });
});
