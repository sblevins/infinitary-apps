import type { DecisionAnswer, DecisionState } from "@shared/decisions";
import { expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { fakeClockEachTest, setup, tick } from "../../../tests/helpers/firstmateHarness";
import { wordsRead } from "../../../tests/helpers/mergeReadings";
import { READING_VOTES } from "../decisions/mergeReadings";
import type { KnowledgeService } from "../knowledge/knowledgeService";
import { DecisionStore } from "../storage/decisionStore";

fakeClockEachTest();

// The captain chose "Read each direction once, when its words are added or
// change, and keep the reading" (INF-14691): adding or rewording a direction
// reads it then, through the crew's own directions hook, before any merge offer.
it("reads what a direction says about merging and its risk rule when it is added and again when its words change", async () => {
  const db = freshDatabase();
  const read: string[] = [];
  let knowledge: KnowledgeService | undefined;
  const h = setup({
    db,
    silent: true,
    crewKnowledge: true,
    mergeDecision: {
      models: {
        allowsUse: () => true,
        switchMark: () => 0,
        decide: async (
          _caller,
          state: DecisionState,
          questions,
        ): Promise<Record<string, DecisionAnswer>> => {
          read.push(`${Object.keys(questions)}: ${JSON.parse(String(state.facts.direction)).text}`);
          const said = wordsRead(questions);
          if (said) return said;
          return { reading: { value: "merge-all-low", outcome: "answered", version: "reading4" } };
        },
      },
      ledger: new DecisionStore(db),
      words: () => "",
      directions: () => [],
      everyDirection: () =>
        knowledge?.directions.standing({ kind: "firstmate", origin: "agent", canCreate: false }) ??
        [],
    },
  });
  knowledge = h.knowledge as KnowledgeService;
  const { repo } = await h.repos.setup({ kind: "init", name: "meter" });
  const words =
    "In meter, a change rated low on every risk dimension merges on its own once all checks pass.";
  knowledge.directions.change({
    op: "add",
    id: "meter-low",
    scope: repo.id,
    text: words,
    reason: "The captain said so.",
    heard: { from: "turn" },
  });
  await tick();
  const votes = (question: string, text: string) =>
    Array<string>(READING_VOTES).fill(`${question}: ${text}`);
  expect(read).toEqual([...votes("words", words), ...votes("reading", words)]);

  const reworded =
    "In meter, a change rated low or medium on every risk dimension merges on its own once all checks pass.";
  knowledge.directions.change({
    op: "revise",
    id: "meter-low",
    text: reworded,
    reason: "The captain widened it.",
    heard: { from: "turn" },
  });
  await tick();
  expect(read).toEqual([
    ...votes("words", words),
    ...votes("reading", words),
    ...votes("words", reworded),
    ...votes("reading", reworded),
  ]);
});
