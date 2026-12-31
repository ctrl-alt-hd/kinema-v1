// Builds benchmark/results.md from raw trial records. Every number in the
// report is computed here from the raw data; nothing is typed in by hand.

import type { Condition } from "./conditions.js";
import type { PromptSet } from "./prompts.js";
import { TOLERANCE } from "./score.js";
import type { TrialRecord } from "./trial.js";

const pct = (n: number, d: number) => (d === 0 ? "–" : `${(100 * n / d).toFixed(0)}% (${n}/${d})`);
const mean = (xs: number[]) => (xs.length === 0 ? NaN : xs.reduce((a, b) => a + b, 0) / xs.length);
const num = (x: number, digits = 2) => (Number.isFinite(x) ? x.toFixed(digits) : "–");

export interface Summary {
  set: PromptSet;
  model: string;
  condition: Condition;
  trials: number;
  executed: number;
  firstTry: number;
  correct: number;
  violations: number;
  driftMean: number;
  aimMean: number;
  fovMean: number;
}

export function summarize(records: TrialRecord[]): Summary[] {
  const groups = new Map<string, TrialRecord[]>();
  for (const r of records) {
    const key = `${r.set}\u0000${r.model}\u0000${r.condition}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map(rs => {
    // Drift, aim and FOV are averaged over answers that ran and produced finite poses.
    const scored = rs.flatMap(r => (r.score && Number.isFinite(r.score.driftMean) ? [r.score] : []));
    return {
      set: rs[0].set, model: rs[0].model, condition: rs[0].condition, trials: rs.length,
      executed: rs.filter(r => r.executed).length,
      firstTry: rs.filter(r => r.firstTryExecuted).length,
      correct: rs.filter(r => r.score?.correct).length,
      violations: rs.filter(r => (r.score?.violations.length ?? 0) > 0).length,
      driftMean: mean(scored.map(s => s.driftMean)),
      aimMean: mean(scored.map(s => s.aimMean)),
      fovMean: mean(scored.map(s => s.fovMean)),
    };
  }).sort((a, b) => a.set.localeCompare(b.set) || a.model.localeCompare(b.model) || a.condition.localeCompare(b.condition));
}

export const NO_RESULTS = `# Kinema benchmark results

**No results yet.** The harness has not been run against any model, so there is no headline number.

Running it needs API keys for the models under test:

\`\`\`bash
npm run benchmark -- --set all --model anthropic:<model id> --model openai:<model id> --model google:<model id>
\`\`\`

See [harness/README.md](harness/README.md) for what is measured and how.
`;

const SET_TITLE: Record<PromptSet, string> = { "camera": "Camera shots (prompts-camera.md)", "scene": "Objects, lights, sound, cues and scenes (prompts-scene.md)" };
const CORRECT: Record<PromptSet, string> = {
  "camera": `A shot is correct when the answer runs and stays within ${TOLERANCE.driftM} m, ${TOLERANCE.aimDeg}° of aim and ${TOLERANCE.fovDeg}° of FOV of the reference at every sample, with duration within ${TOLERANCE.durationFraction * 100}%.`,
  "scene": `A shot is correct when the answer runs, its camera stays within ${TOLERANCE.driftM} m, ${TOLERANCE.aimDeg}° of aim and ${TOLERANCE.fovDeg}° of FOV of the reference at every sample, every object within ${TOLERANCE.objectM} m and ${TOLERANCE.turnDeg}° of turn, every light and audible sound within ${TOLERANCE.levelPoints} percentage points, objects are visible and sounds playing exactly when they should be, cues and gates match in order and within ${TOLERANCE.eventS} s, and duration is within ${TOLERANCE.durationFraction * 100}%.`,
};

export function renderReport(records: TrialRecord[], rawFiles: string[]): string {
  if (records.length === 0) return NO_RESULTS;
  const all = summarize(records);
  const dates = records.map(r => r.at.slice(0, 10)).sort();
  const condName = (c: Condition) => (c === "kinema" ? "Kinema" : "Raw Three.js");

  let out = "# Kinema benchmark results\n\n";
  out += `Generated from raw trial records by \`benchmark/harness\`. Runs dated ${dates[0]} to ${dates[dates.length - 1]}.\n\n`;
  // One section per prompt set: the two sets ask for different things and are never pooled.
  for (const set of ["camera", "scene"] as PromptSet[]) {
    const summaries = all.filter(s => s.set === set);
    if (summaries.length === 0) continue;
    const total = (c: Condition, f: (s: Summary) => number) => summaries.filter(s => s.condition === c).reduce((a, s) => a + f(s), 0);
    out += `## ${SET_TITLE[set]}\n\n### Headline\n\n`;
    for (const c of ["kinema", "three"] as Condition[]) {
      out += `- **${condName(c)}:** correct shot on ${pct(total(c, s => s.correct), total(c, s => s.trials))} of trials, across ${new Set(summaries.filter(s => s.condition === c).map(s => s.model)).size} model(s).\n`;
    }
    out += `\n${CORRECT[set]}\n\n`;
    out += "### By model\n\n";
    out += "| Model | Condition | Trials | Ran | Ran first try | Correct shot | Rule violations | Mean drift (m) | Mean aim error (°) | Mean FOV error (°) |\n";
    out += "|---|---|---|---|---|---|---|---|---|---|\n";
    for (const s of summaries) {
      out += `| ${s.model} | ${condName(s.condition)} | ${s.trials} | ${pct(s.executed, s.trials)} | ${pct(s.firstTry, s.trials)} | ${pct(s.correct, s.trials)} | ${s.violations} | ${num(s.driftMean, 3)} | ${num(s.aimMean)} | ${num(s.fovMean)} |\n`;
    }
    out += "\nDrift, aim and FOV errors are the camera's, averaged over answers that ran. Answers that did not run count against \"Ran\" and \"Correct shot\" only.\n\n";
  }
  out += "## Not measured\n\n- **Human preference rating:** not collected. It needs human raters and is not produced by the harness.\n- **Fades between scenes:** how a fade is drawn is up to the runtime, so no prompt asks for one.\n\n";
  out += "## Raw data\n\n" + rawFiles.map(f => `- [${f}](${f})`).join("\n") + "\n\n";
  out += "Each line is one trial: model, prompt, prompt set, condition, the model's answer, whether it ran, and its scores. Prompts and reference scripts are in [prompts-camera.md](prompts-camera.md) and [prompts-scene.md](prompts-scene.md).\n";
  return out;
}
