import { RISK_DIMENSIONS } from "@shared/risk";
import { describe, expect, it, vi } from "vitest";
import { endTurn, fakeCrewTimersEachTest, tick } from "../../../tests/helpers/crewHarness";
import { type LocalTask, localTask } from "../../../tests/helpers/localMergeTask";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { stageChangePresentation } from "../pi/changePresentation";

// Intent: INF-15990's approved plan, "One story, one report": a builder ends a change with one
// call of six short fields, the app reads the versions itself and draws the same merge card, and
// what the builder leaves open goes "in that one report and the first mate files them". A change
// the captain called careful keeps the full form.

// Real git, not about the utility-QoS clamp (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);
fakeCrewTimersEachTest();
// Each case starts a task in a real working copy (docs/test-cohorts.md).
vi.setConfig({ testTimeout: 10_000 });

const OPEN = "The gauge beside the meter still reads high.";
const SHORT = {
  title: "The meter reads true",
  why: "The meter read high.",
  changed: ["The meter shows the true value."],
  checked: [{ check: "Meter test", result: "3 passed." }],
  risk: {
    ...Object.fromEntries(RISK_DIMENSIONS.map((dimension) => [dimension, "low"])),
    behavior: "medium: Every reading changes.",
  } as Record<(typeof RISK_DIMENSIONS)[number], string>,
  open: [OPEN],
};

const stage = (lab: LocalTask, story: Partial<typeof SHORT> = {}) =>
  stageChangePresentation(
    { ...SHORT, ...story },
    { taskId: lab.taskId, worktree: lab.worktree, dir: scratchDir("short-story-stage-") },
  );
const ledger = (lab: LocalTask) => lab.at.tasks.delivery.changePresentation(lab.taskId);
const reports = (lab: LocalTask) => lab.at.tasks.lastReportEntries(lab.taskId);
const asked = (lab: LocalTask) =>
  reports(lab).map(({ declared }) => (declared as { needsFirstmate?: string }).needsFirstmate);

describe("a change ended with a short story", () => {
  it("shows the merge card and records the story as the report, once", async () => {
    const lab = await localTask();
    const answer = await lab.showMergeCard("merge-meter", await stage(lab));

    expect(answer).toContain("Showed the merge card from story revision 1");
    expect(answer).toContain("Story revision 1 is your report");
    await tick();
    const card = lab.at.cards().find((shown) => shown.title === SHORT.title);
    expect(card?.body).toContain("The meter shows the true value.");
    expect(card?.body).toContain(OPEN);
    // Why and What changed already say them.
    expect(card?.body).not.toContain("<strong>Before:</strong>");
    expect(card?.risk?.declared.behavior).toEqual({
      level: "medium",
      why: "Every reading changes.",
    });
    expect(ledger(lab)?.revisions[0]).toMatchObject({ base: lab.start, head: lab.oldHead });

    // A report counts when its turn ends.
    await endTurn(lab.crewmate, lab.taskId);
    expect(reports(lab)).toHaveLength(1);
    const [report] = reports(lab);
    expect(report?.text).toBe(
      `## Intent\n\nThe meter read high.\n\n## What changed\n\n- The meter shows the true value.\n\n## Verified\n\n- Meter test: 3 passed.\n\n## Risk\n\n- Behavior, medium: Every reading changes.\n\n## Not done\n\n- ${OPEN}`,
    );
    expect(asked(lab)[0]).toContain(OPEN);

    const again = await lab.showMergeCard("merge-meter", await stage(lab));
    expect(again).toContain("Story revision 1 is your report");
    await endTurn(lab.crewmate, lab.taskId);
    expect(reports(lab)).toHaveLength(1);
  });

  it("asks the first mate to file only what a later story newly leaves open", async () => {
    const lab = await localTask();
    await lab.showMergeCard("merge-meter", await stage(lab));
    await endTurn(lab.crewmate, lab.taskId);
    await lab.at.supervisor.steer.steerCrewmate(lab.taskId, "Look at the dial too.");
    await tick();
    const dial = "The dial has no test.";
    await lab.showMergeCard("merge-meter", await stage(lab, { open: [OPEN, dial] }));
    await endTurn(lab.crewmate, lab.taskId);

    expect(reports(lab)).toHaveLength(2);
    expect(asked(lab).at(-1)).toContain(dial);
    expect(asked(lab).at(-1)).not.toContain(OPEN);
  });

  it("records no report while the crewmate still has a step to do", async () => {
    const lab = await localTask();
    await lab.spec.onPrepareChange?.(await stage(lab));
    lab.commit(lab.worktree, "meter.ts", "export const meter = 2;\n", "fix(meter): again");

    expect(await lab.showMergeCard("merge-meter")).toContain("Pass story again at this version");
    expect(ledger(lab)?.revisions[0]?.brief).toBe(true);
    await endTurn(lab.crewmate, lab.taskId);
    expect(reports(lab)).toEqual([]);
  });

  it("counts the report and still delivers the job's end when the command finished between turns", async () => {
    const lab = await localTask();
    await endTurn(lab.crewmate, lab.taskId);

    await lab.showMergeCard("merge-meter", await stage(lab));
    expect(reports(lab)).toHaveLength(1);
    lab.at.supervisor.watch.deliverJobEnd({
      jobId: "j7",
      ownerId: lab.taskId,
      command: "infinitary-change-axi merge-card",
      exitCode: 0,
      durationMs: 4_000,
      tail: "Story revision 1 is your report",
    });
    await tick();
    expect(lab.crewmate.promptCalls.filter((prompt) => prompt.includes("j7"))).toHaveLength(1);
  });

  it("keeps the first base for a later story after the branch moved onto a newer main", async () => {
    const lab = await localTask();
    await lab.showMergeCard("merge-meter", await stage(lab));
    lab.commit(lab.dir, "release.txt", "0.8.18\n", "chore(release): newer release");
    lab.git(lab.worktree, "rebase", "-q", "main");
    const later = await lab.showMergeCard("merge-meter", await stage(lab));

    expect(later).toContain("Showed the merge card from story revision 2");
    expect(ledger(lab)?.revisions.at(-1)).toMatchObject({ revision: 2, base: lab.start });
  });

  it("starts from the approved version its task was built on, not from main", async () => {
    const lab = await localTask();
    lab.at.tasks.graph.startedOn = () => ({
      task: lab.at.tasks.get(lab.taskId) as NonNullable<ReturnType<typeof lab.at.tasks.get>>,
      branch: "inf/earlier-part",
      head: lab.oldHead,
    });
    lab.commit(lab.worktree, "gauge.ts", "export const gauge = 1;\n", "fix(gauge): read true");
    await lab.showMergeCard("merge-meter", await stage(lab));

    expect(ledger(lab)?.revisions[0]?.base).toBe(lab.oldHead);
  });

  it("keeps the full story form for Careful work", async () => {
    const lab = await localTask(false, "reviewed");
    const answer = await lab.showMergeCard("merge-meter", await stage(lab));

    expect(answer).toContain("This task is Careful, so its story keeps the full form");
    expect(ledger(lab)).toBeUndefined();
    expect(reports(lab)).toEqual([]);
    expect(lab.at.cards().some((card) => card.title === SHORT.title)).toBe(false);
  });

  it("shows no card from a short story once its task was raised to Careful", async () => {
    const lab = await localTask();
    const staged = await stage(lab);
    await lab.spec.onPrepareChange?.(staged);
    expect(ledger(lab)?.revisions).toHaveLength(1);
    lab.at.tasks.updateFields(lab.taskId, { policies: { rigor: "reviewed" } }, "firstmate");
    const answer = await lab.showMergeCard("merge-meter");

    expect(answer).toContain("This task is Careful, so its story keeps the full form");
    expect(answer).toContain(`keep its base ${lab.start}`);
    expect(reports(lab)).toEqual([]);
    expect(lab.at.cards().some((card) => card.title === SHORT.title)).toBe(false);
  });
});
