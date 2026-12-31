#!/usr/bin/env tsx
// Checks an implementation of Kinema against the conformance suite and prints a report.
// How to use it and what a passing report lets you claim: conformance/README.md.
//
//   tsx conformance/certify.ts compiler --cmd "<command with {file}>" [--suite 1.0|0.1] [-o report.json]
//   tsx conformance/certify.ts runtime  --samples <directory> [--without sounds]   [-o report.json]

import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCompilerSuite, runRuntimeSuite, wrapV01, TOLERANCE, RUNTIME_FPS } from "./lib/suite.js";
import type { CompileResult, Outcome, SubjectKind } from "./lib/suite.js";

const args = process.argv.slice(2);
const part = args[0];
const option = (name: string) => { const i = args.indexOf(name); return i === -1 ? undefined : args[i + 1]; };
const usage = () => {
  console.error("Usage:");
  console.error("  tsx conformance/certify.ts compiler --cmd \"<command with {file}>\" [--suite 1.0|0.1] [-o report.json]");
  console.error("  tsx conformance/certify.ts runtime  --samples <directory> [--without sounds,lights,objects] [-o report.json]");
  console.error("See conformance/README.md.");
  process.exit(2);
};

let outcomes: Outcome[] = [];
let suite = "1.0";
let detail: Record<string, unknown> = {};
let scope = "";

if (part === "compiler") {
  const cmd = option("--cmd");
  suite = option("--suite") ?? "1.0";
  if (!cmd || !cmd.includes("{file}") || !["1.0", "0.1"].includes(suite)) usage();
  // The command prints one JSON object, {ok, ir, diagnostics}, whatever its exit code.
  const run = (_source: string, path: string): CompileResult => {
    let out: string;
    try {
      out = execSync(cmd!.replace("{file}", JSON.stringify(path)), { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
    } catch (e: any) {
      if (typeof e.stdout !== "string" || e.stdout.trim() === "") throw new Error(`no output (${String(e.message).split("\n")[0]})`);
      out = e.stdout;
    }
    const result = JSON.parse(out);
    if (typeof result?.ok !== "boolean" || !Array.isArray(result.diagnostics)) throw new Error("output is not {ok, ir, diagnostics}");
    return { ok: result.ok, ir: result.ir ?? undefined, diagnostics: result.diagnostics };
  };
  outcomes = suite === "0.1"
    ? runCompilerSuite("", "conformance", run)
    : [...runCompilerSuite("v1.0/", "conformance/v1.0", run), ...runCompilerSuite("v0.1-as-v1.0/", "conformance", run, wrapV01)];
  detail = { command: cmd };
} else if (part === "runtime") {
  const dir = option("--samples");
  if (!dir) usage();
  // A runtime may leave out whole kinds of subject, if it says so (SPEC v1.0 §12).
  const without = (option("--without") ?? "").split(",").filter(Boolean);
  if (without.some(k => !["objects", "lights", "sounds"].includes(k))) usage();
  outcomes = runRuntimeSuite("conformance/v1.0/baked", name => JSON.parse(readFileSync(join(dir!, name), "utf-8")), new Set(without as SubjectKind[]));
  detail = { samples: dir, fps: RUNTIME_FPS, tolerance: TOLERANCE, without };
  if (without.length) scope = ` (without ${without.join(", ")})`;
} else {
  usage();
}

for (const o of outcomes) console.log(`${o.pass ? "PASS" : "FAIL"} ${o.fixture}${o.pass ? "" : `: ${o.reason}`}`);
const failed = outcomes.filter(o => !o.pass).length;
const conforming = outcomes.length > 0 && failed === 0;
console.log(`\n${outcomes.length - failed} of ${outcomes.length} fixtures passed.`);
console.log(conforming
  ? `Result: passes Kinema ${suite} ${part} conformance${scope}.`
  : `Result: does not pass Kinema ${suite} ${part} conformance${scope}.`);

const report = { kinema: suite, part, ...detail, passed: outcomes.length - failed, total: outcomes.length, conforming, fixtures: outcomes };
const out = option("-o");
if (out) writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
process.exit(conforming ? 0 : 1);
