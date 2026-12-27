/**
 * INF-15301's approved plan, part start-merge-setting, with the captain's pick
 * "Set at start; only a named exception or risk rule holds it": a task the
 * first mate set at its start to merge by itself under a heard direction's
 * item shows its merge card, the app reads the merge question, and merges at
 * green on an unsure answer, naming the direction and item on the card; the
 * merge question's ask naming that direction, or an unclear kept reading of
 * it, keeps the card for the captain's click with the reason on it. Drives a
 * real CrewSupervisor and change delivery through the kept merge fixture
 * (tests/helpers/crewHarnessGit.ts), a real project folder.
 */

import type { DecisionAnswer } from "@shared/decisions";
import { describe, expect, it, vi } from "vitest";
import { fakeCrewTimersEachTest, tick } from "../../../tests/helpers/crewHarness";
import { APPROVED, approved } from "../../../tests/helpers/crewHarnessGit";
import { wordsRead } from "../../../tests/helpers/mergeReadings";
import type { ComputerCopiesSide } from "../computers/copies";
import { nativeServing } from "../decisions/decisionModel";
import type { EventScreenModels } from "../decisions/eventScreen";
import type { MergeDirection } from "../decisions/mergeQuestion";
import type { MergeWords } from "../decisions/mergeWords";
import { KnowledgeService } from "../knowledge/knowledgeService";
import { DecisionStore } from "../storage/decisionStore";

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

fakeCrewTimersEachTest();

const FIXES = {
  id: "d-meter-fixes",
  text: "In meter, a pull request that is only one of these merges on its own once all its checks pass: 1. A fix for a held batch. 2. Tests added or repaired, never weakened. Everything else asks first.",
  revision: 1,
  origin: "captain-turn" as const,
  heard: { from: "turn" as const },
  scope: "meter",
};

/** Recorded in the directions store while an approval waits. */
const NEW = { id: "d-meter-new", text: "In meter, never merge anything yourself." };

const DOCS = {
  ...FIXES,
  id: "d-meter-docs",
  text: "In meter, ask me before merging any change to the docs.",
};

/**
 * A start-set task's merge card, offered with the merge question answering
 * `merge`, each direction's risk reading answering `reading`, and its words
 * about merging read as `words` says, those of NEW only once `hear` is called.
 */
async function offered(
  reading: string,
  merge: Pick<DecisionAnswer, "value" | "outcome">,
  words: Partial<Record<string, MergeWords>> = {},
  waiting = false,
) {
  let knowledge: KnowledgeService | undefined;
  const directions = (): MergeDirection[] => [
    FIXES,
    DOCS,
    ...(knowledge?.directions.standing({ kind: "firstmate", origin: "agent", canCreate: false }) ??
      []),
  ];
  let on = false;
  let hear = () => {};
  const heard = new Promise<void>((resolve) => {
    hear = resolve;
  });
  const decide = vi.fn<EventScreenModels["decide"]>(async (_caller, state, questions) => {
    const id = String(state.facts.direction ?? "").match(/d-meter-\w+/)?.[0] ?? "";
    if (id === NEW.id) await heard;
    const said = wordsRead(questions, words[id]);
    if (said) return said;
    const serving = nativeServing(questions, "meter-decision-model");
    return Object.fromEntries(
      Object.keys(questions).map((id) => [
        id,
        id === "merge"
          ? { ...merge, version: serving.versions.merge ?? "" }
          : { value: reading, outcome: "answered" as const, version: serving.versions[id] ?? "" },
      ]),
    );
  });
  const h = await approved({
    mergeDecision: (db) => ({
      models: { allowsUse: () => on, switchMark: () => 0, decide },
      ledger: new DecisionStore(db),
      words: () => "Repair the held batch",
      directions,
      everyDirection: directions,
    }),
    knowledge: (registry) => {
      knowledge = new KnowledgeService({
        projects: { get: (id) => registry.get(id), list: () => registry.list() },
      });
      return knowledge;
    },
    copiesOf: () =>
      ({
        fileStats: async () => [{ path: "src/meter/batch.ts", status: "M", added: 6, deleted: 2 }],
      }) as unknown as ComputerCopiesSide,
  });
  h.tasks.updateFields(
    h.taskId,
    {
      policies: {
        autonomy: true,
        autonomyDirection: { id: FIXES.id, revision: FIXES.revision, item: "1" },
      },
    },
    "firstmate",
  );
  on = true;
  // The fixture's first card went up before the task was set to merge by
  // itself; an open merge card for the same pull request would supersede the
  // app's approval of the new one.
  h.supervisor.closeCard(h.card.id, { kind: "crewmate", taskId: h.taskId }, "replaced");
  await h.supervisor.steer.steerCrewmate(h.taskId, "show the merge card again");
  // Another settle holding the task keeps the app's approval standing, as a place in line does.
  const settling = waiting
    ? h.supervisor.settling.locks.claim(h.taskId, "merge-pr")
    : undefined;
  await h.emit("Ready to merge the batch fix");
  h.crewmate.finishPrompt();
  await tick();
  const card = () => h.cards().find((entry) => entry.title === "Ready to merge the batch fix");
  const record = () =>
    knowledge?.directions.change({
      op: "add",
      ...NEW,
      scope: h.tasks.get(h.taskId)?.repoId ?? "",
      reason: "The captain said so.",
      heard: { from: "turn" },
    });
  return { h, card, record, settling, hear };
}

describe("a task set at its start to merge by itself under a direction", () => {
  it("merges at green on an unsure answer and names the direction and item on its card", async () => {
    const { h, card } = await offered("none", { value: "unsure", outcome: "abstained" });
    await vi.waitFor(() => expect(h.forge.merges).toEqual([APPROVED]));
    expect(card()?.body).toContain(
      "Set by your first mate at the start, from item 1 of your direction d:d-meter-fixes.",
    );
  });

  it("merges when the merge question answers ask naming another direction", async () => {
    const { h, card } = await offered("none", { value: `ask:d:${DOCS.id}`, outcome: "answered" });
    await vi.waitFor(() => expect(h.forge.merges).toEqual([APPROVED]));
    expect(card()?.actions).toEqual([]);
  });

  it("keeps the card for the captain when the merge question answers ask naming that direction", async () => {
    const { h, card } = await offered("none", {
      value: `ask:d:${FIXES.id}`,
      outcome: "answered",
    });
    await vi.waitFor(() => expect(card()?.actions.length).toBeGreaterThan(0));
    expect(card()?.body).toContain("Your direction d:d-meter-fixes leaves this merge to you.");
    expect(h.forge.merges).toEqual([]);
  });

  it("keeps the card for the captain when the direction's kept reading is unsure", async () => {
    const { h, card } = await offered("unsure", { value: "unsure", outcome: "abstained" });
    await vi.waitFor(() => expect(card()?.actions.length).toBeGreaterThan(0));
    expect(card()?.body).toContain(
      "The decision model has no clear reading of what your direction d:d-meter-fixes says about merging, so this merge asks you.",
    );
    expect(h.forge.merges).toEqual([]);
  });

  // INF-18256's report: the first mate set a merge at a task's start under a
  // direction on how work is done, and another direction's ban went unheard.
  it("keeps the card for the captain when the direction set at start says nothing about merging", async () => {
    const { h, card } = await offered(
      "none",
      { value: "none", outcome: "answered" },
      { [FIXES.id]: "nothing" },
    );
    await vi.waitFor(() => expect(card()?.actions.length).toBeGreaterThan(0));
    expect(card()?.body).toContain(
      "Your direction d:d-meter-fixes does not say that changes may merge without you, so this merge asks you.",
    );
    expect(h.forge.merges).toEqual([]);
  });

  it.each([
    [
      "forbids every merge",
      "bans-all",
      { value: "none", outcome: "answered" },
      "Your direction d:d-meter-docs leaves this merge to you.",
    ],
    [
      "forbids some merges and the question names it",
      "bans-some",
      { value: `ask:d:${DOCS.id}`, outcome: "answered" },
      "Your direction d:d-meter-docs leaves this merge to you.",
    ],
    [
      "forbids some merges and the question cannot tell",
      "bans-some",
      { value: "unsure", outcome: "answered" },
      "The decision model could not tell whether your direction d:d-meter-docs forbids this merge, so this merge asks you.",
    ],
  ] as const)(
    "keeps the card for the captain when another direction %s",
    async (_name, words, merge, line) => {
      const { h, card } = await offered("none", merge, { [DOCS.id]: words });
      await vi.waitFor(() => expect(card()?.actions.length).toBeGreaterThan(0));
      expect(card()?.body).toContain(line);
      expect(h.forge.merges).toEqual([]);
    },
  );

  // The same report: the setting's approval may wait its turn, so a ban recorded meanwhile must still reach it.
  it.each([
    ["ends, naming a ban, and merges nothing", "bans-all"],
    ["merges once the direction reads as no ban", "nothing"],
  ] as const)(
    "holds an approval still waiting to merge until a direction recorded meanwhile is read, then %s",
    async (_name, words) => {
      const { h, record, settling, hear } = await offered(
        "none",
        { value: "none", outcome: "answered" },
        { [NEW.id]: words },
        true,
      );
      await vi.waitFor(() =>
        expect(h.authorization()).toMatchObject({ status: "standing", issuer: "autonomy" }),
      );
      record();
      await tick();
      settling?.release();
      for (let i = 0; i < 20; i++) await tick();
      expect(h.forge.merges).toEqual([]);
      expect(h.authorization()).toMatchObject({ status: "standing" });
      hear();
      if (words === "nothing") {
        await vi.waitFor(() => expect(h.forge.merges).toEqual([APPROVED]));
        return;
      }
      await vi.waitFor(() =>
        expect(h.authorization()).toMatchObject({
          status: "revoked",
          reason: "direction d:d-meter-new leaves this merge to you",
        }),
      );
      expect(h.forge.merges).toEqual([]);
    },
  );

  // Its batch would leave the change out without ending the approval, so nobody would hear that it waits.
  it("ends an approval waiting on its checks once a ban recorded meanwhile is read", async () => {
    const { h, record, settling, hear } = await offered(
      "none",
      { value: "none", outcome: "answered" },
      { [NEW.id]: "bans-all" },
      true,
    );
    h.forge.states = ["pending"];
    settling?.release();
    for (let i = 0; i < 20; i++) await tick();
    expect(h.authorization()).toMatchObject({ status: "standing", issuer: "autonomy" });
    record();
    hear();
    await vi.waitFor(() =>
      expect(h.authorization()).toMatchObject({
        status: "revoked",
        reason: "direction d:d-meter-new leaves this merge to you",
      }),
    );
    expect(h.forge.merges).toEqual([]);
  });

  it("merges when another direction forbids only merges the question says this is not", async () => {
    const { h } = await offered(
      "none",
      { value: "none", outcome: "answered" },
      { [DOCS.id]: "bans-some" },
    );
    await vi.waitFor(() => expect(h.forge.merges).toEqual([APPROVED]));
  });
});
