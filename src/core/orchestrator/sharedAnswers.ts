import { capWithOverflow, MESSAGE_EXCERPT_LIMIT } from "../overflow";
import type { WriteAskSent } from "./githubGateway";

/** What the file holding one call's whole answer is named by. */
const CALL_ANSWER_TAG = "call-answer";

/**
 * One click can answer 250 calls and its asker hears of them in one message,
 * so the answers of a message that names several share one excerpt's length,
 * the oldest first. An answer rides whole or not at all: a cut could part a
 * fence's closing mark from the outside words it ends. One left out goes to
 * a file, except words kept only for some days (docs/task-retention.md,
 * "Words from outside"): the pass that deletes them reads conversations,
 * never these files. A single call's answer keeps its place's own limit.
 */
export function sharedAnswers<T extends { sent: WriteAskSent }>(outcomes: readonly T[]): T[] {
  let left = MESSAGE_EXCERPT_LIMIT;
  if (outcomes.length < 2) return [...outcomes];
  return outcomes.map((one) => {
    const { answer } = one.sent;
    if (answer === undefined) return one;
    if (answer.length <= left) {
      left -= answer.length;
      return one;
    }
    return { ...one, sent: { ...one.sent, answer: leftOut(one.sent, answer) } };
  });
}

function leftOut(sent: WriteAskSent, answer: string): string {
  // i18n-exempt: served to the model that asked for the call, which reads English
  const lead = `Its answer, ${answer.length} characters, is left out: this message already holds as many characters of answers as it takes.`;
  if (!sent.dated) {
    let file = "";
    capWithOverflow(answer, CALL_ANSWER_TAG, {
      force: true,
      byContent: true,
      onFile: (path) => {
        file = path;
      },
    });
    // i18n-exempt: served to the model that asked for the call, which reads English
    return `${lead} The whole answer is in ${file}.`;
  }
  // i18n-exempt: served to the model that asked for the call, which reads English
  return `${lead} Read ${sent.place} for what you need of it, and never repeat a call that sent or changed something.`;
}
