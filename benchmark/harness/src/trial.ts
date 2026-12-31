// One trial: one model, one prompt, one condition. Optionally lets the model repair a failed answer.

import { extractCode, systemPrompt, userPrompt } from "./conditions.js";
import type { Condition } from "./conditions.js";
import { execute, executeKinema, worldOf } from "./execute.js";
import type { BenchPrompt, PromptSet } from "./prompts.js";
import { ModelRefused } from "./providers.js";
import type { Provider, Turn } from "./providers.js";
import { score } from "./score.js";
import type { Score } from "./score.js";

export interface TrialRecord {
  model: string;
  prompt: string;
  /** Which prompt set the prompt is from. Records written before set 1.0 existed have none: they are 0.1. */
  set?: PromptSet;
  condition: Condition;
  /** Model calls made: 1 plus repairs used. */
  attempts: number;
  /** The answer parsed and ran on the first attempt. */
  firstTryExecuted: boolean;
  executed: boolean;
  failure?: { stage: "parse" | "execute" | "refused" | "api"; error: string };
  score?: Score;
  /** The model's final answer, as extracted. */
  output: string;
  at: string;
}

export async function runTrial(provider: Provider, prompt: BenchPrompt, condition: Condition, repairs = 0): Promise<TrialRecord> {
  const reference = executeKinema(prompt.reference, prompt.set, worldOf(prompt));
  if (!reference.ok) throw new Error(`${prompt.id}: reference script does not compile: ${reference.error}`);
  const record: TrialRecord = {
    model: provider.label, prompt: prompt.id, set: prompt.set, condition, attempts: 0,
    firstTryExecuted: false, executed: false, output: "", at: new Date().toISOString(),
  };
  const turns: Turn[] = [{ role: "user", content: userPrompt(condition, prompt) }];

  for (let attempt = 0; attempt <= repairs; attempt++) {
    let reply: string;
    try {
      reply = await provider.complete(systemPrompt(condition, prompt.set), turns);
    } catch (e) {
      record.failure = { stage: e instanceof ModelRefused ? "refused" : "api", error: String(e instanceof Error ? e.message : e) };
      return record;
    }
    record.attempts++;
    record.output = extractCode(reply);
    const result = execute(condition, record.output, prompt);
    if (result.ok) {
      record.executed = true;
      record.firstTryExecuted = attempt === 0;
      record.score = score(result.trajectory, reference.trajectory);
      delete record.failure;
      return record;
    }
    record.failure = { stage: result.stage, error: result.error };
    turns.push({ role: "assistant", content: reply }, { role: "user", content: `That did not work:\n${result.error}\nSend the corrected answer in full.` });
  }
  return record;
}
