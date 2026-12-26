/**
 * One press on a card of 250 calls reaches its asker as one message (INF-18817's approved plan: up to 250 waiting calls
 * share a card, and the asker hears once), so its answers share the length `MESSAGE_EXCERPT_LIMIT` (`src/core/overflow.ts`)
 * already sets for what a message carries. The answers are a server's as the service hands them on, fenced as outside words.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fencedAnswer, fencedSpans } from "@shared/outsideData";
import { beforeEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { initOverflowDir } from "../overflow";
import type { WriteAskSent } from "./githubGateway";
import { writeAnsweredOf } from "./integrationAsks";
import { renderWake } from "./wakes";

const ROWS = 250;
/** What one message holds of answers, as docs/integrations.md states it. */
const SHARED = 10_000;

let dir = "";
beforeEach(() => {
  dir = scratchDir("infinitary-shared-answers-");
  initOverflowDir(dir);
});

const answerOf = (n: number) =>
  fencedAnswer(
    JSON.stringify({
      booking: n,
      guest: `guest${n}@example.com`,
      note: "A window table. ".repeat(20),
    }),
    { label: "mcp-data", value: n.toString(16).padStart(16, "0"), at: Date.UTC(2026, 11, 26) + n },
  );

const sent = (over: Partial<WriteAskSent>): WriteAskSent => ({
  ok: true,
  call: "add_booking",
  place: "Club desk",
  outcome: { kind: "ran" },
  ...over,
});

const told = (outcomes: readonly { id: string; sent: WriteAskSent }[]) => {
  const [first, ...rest] = outcomes;
  if (!first) throw new Error("no outcome");
  return renderWake({ facts: { ...writeAnsweredOf(first, rest), to: "firstmate" } });
};

const rows = (over: Partial<WriteAskSent> = {}) =>
  Array.from({ length: ROWS }, (_, n) => ({
    id: `ask-${n}.`,
    sent: sent({ answer: answerOf(n), ...over }),
  }));

describe("the answers of one press on 250 calls", () => {
  it("names every call's outcome whole, holds the oldest answers whole within one length and keeps each other one in a file", () => {
    const words = told(rows());
    for (let n = 0; n < ROWS; n++)
      expect(words).toContain(`ask-${n}. (add_booking) to Club desk, once, and it ran.`);
    const spans = fencedSpans(words);
    expect(spans.every((span) => span.closed)).toBe(true);
    // The answers' own lengths, worked out from the input: the oldest that fit.
    let room = SHARED;
    let whole = 0;
    while (answerOf(whole).length <= room) room -= answerOf(whole++).length;
    expect(whole).toBeGreaterThan(1);
    expect(spans.map((span) => JSON.parse(span.words).booking)).toEqual(
      Array.from({ length: whole }, (_, n) => n),
    );
    const files = readdirSync(dir).map((name) => join(dir, name));
    expect(files).toHaveLength(ROWS - whole);
    expect(files.map((file) => readFileSync(file, "utf8")).sort()).toEqual(
      Array.from({ length: ROWS - whole }, (_, n) => answerOf(whole + n)).sort(),
    );
    for (const file of files) expect(words).toContain(file);
    expect(words).toContain(`Its answer, ${answerOf(ROWS - 1).length} characters, is left out`);
  });

  it("writes no file of words kept only for some days, and names the place to read them at", () => {
    const words = told(rows({ dated: true }));
    expect(readdirSync(dir)).toEqual([]);
    expect(words).toContain(`Its answer, ${answerOf(ROWS - 1).length} characters, is left out`);
    expect(words).toContain("Read Club desk for what you need of it");
  });

  it("gives a call alone in its message its whole answer, whatever its length", () => {
    const long = fencedAnswer("A window table. ".repeat(1_000), {
      label: "mcp-data",
      value: "00000000000000aa",
      at: Date.UTC(2026, 11, 26),
    });
    expect(told([{ id: "ask-1.", sent: sent({ answer: long }) }])).toContain(long);
    expect(readdirSync(dir)).toEqual([]);
  });
});
