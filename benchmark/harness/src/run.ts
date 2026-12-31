#!/usr/bin/env tsx
// Runs the benchmark: every prompt, under both conditions, for each model given.
//   npm run benchmark -- --model anthropic:claude-opus-5-6 [--model ...] [--set camera|scene|all] [--limit 5] [--repairs 0] [--concurrency 4]
//   npm run benchmark -- --report        rebuild results.md from the raw files already there

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CONDITIONS } from "./conditions.js";
import { loadPrompts, SETS } from "./prompts.js";
import type { PromptSet } from "./prompts.js";
import { providerFor } from "./providers.js";
import { renderReport } from "./report.js";
import { runTrial } from "./trial.js";
import type { TrialRecord } from "./trial.js";

const benchDir = fileURLToPath(new URL("../../", import.meta.url));
const rawDir = benchDir + "results/";

export function readRaw(): { records: TrialRecord[]; files: string[] } {
  if (!existsSync(rawDir)) return { records: [], files: [] };
  const files = readdirSync(rawDir).filter(f => f.endsWith(".jsonl")).sort();
  const records = files.flatMap(f => readFileSync(rawDir + f, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l) as TrialRecord));
  return { records, files: files.map(f => `results/${f}`) };
}

function writeReport(): void {
  const { records, files } = readRaw();
  writeFileSync(benchDir + "results.md", renderReport(records, files));
  console.log(`results.md written from ${records.length} trial record(s).`);
}

async function main(argv: string[]): Promise<number> {
  const models: string[] = [];
  let limit = Infinity, repairs = 0, concurrency = 4, reportOnly = false, set = "camera";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => { if (argv[i + 1] === undefined) throw new Error(`${a} needs a value.`); return argv[++i]; };
    if (a === "--model") models.push(next());
    else if (a === "--set") set = next();
    else if (a === "--limit") limit = Number(next());
    else if (a === "--repairs") repairs = Number(next());
    else if (a === "--concurrency") concurrency = Number(next());
    else if (a === "--report") reportOnly = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (reportOnly) { writeReport(); return 0; }
  if (models.length === 0) throw new Error("Name at least one model: --model anthropic:<id> | openai:<id> | google:<id>");

  const providers = models.map(providerFor);
  if (set !== "all" && !SETS.includes(set as PromptSet)) throw new Error("--set must be camera, scene or all.");
  // --limit applies to each set.
  const prompts = (set === "all" ? SETS : [set as PromptSet]).flatMap(one => loadPrompts(one).slice(0, limit));
  mkdirSync(rawDir, { recursive: true });
  const rawFile = `${rawDir}${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`;

  const jobs = providers.flatMap(p => prompts.flatMap(prompt => CONDITIONS.map(condition => ({ p, prompt, condition }))));
  console.log(`${jobs.length} trials: ${providers.length} model(s) × ${prompts.length} prompt(s) × ${CONDITIONS.length} conditions.`);
  let done = 0, next = 0;
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      const record = await runTrial(job.p, job.prompt, job.condition, repairs);
      appendFileSync(rawFile, JSON.stringify(record) + "\n");
      done++;
      const status = record.score?.correct ? "correct" : record.executed ? "ran, off target" : `failed (${record.failure?.stage})`;
      console.log(`[${done}/${jobs.length}] ${record.model} ${record.prompt} ${record.condition}: ${status}`);
    }
  }));
  writeReport();
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then(code => process.exit(code), e => { console.error(`Error: ${e instanceof Error ? e.message : e}`); process.exit(2); });
}
