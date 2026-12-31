// The repository's own conformance run: the reference compiler and the reference sampler against
// every fixture. Other implementations use certify.ts, which applies the same rules.

import { basename } from "node:path";
import { readFileSync } from "node:fs";
import { compile, compileV1 } from "@kinema/compiler";
import { bake } from "@kinema/runtime";
import { runCompilerSuite, runRuntimeSuite, wrapV01, RUNTIME_FPS, RUNTIME_SCRIPTS } from "./lib/suite.js";
import type { Outcome } from "./lib/suite.js";

const referenceBake = (name: string) => {
  const script = RUNTIME_SCRIPTS.find(p => basename(p, ".kinema") === name.replace(/\.baked\.json$/, ""));
  if (!script) throw new Error(`no script is listed for ${name}`);
  return JSON.parse(JSON.stringify(bake(compileV1(readFileSync(script, "utf-8")).ir!, { fps: RUNTIME_FPS })));
};

const outcomes: Outcome[] = [
  ...runCompilerSuite("", "conformance", compile),
  // Draft v1.0: its own fixtures, then every v0.1 fixture again through the v1.0 compiler.
  ...runCompilerSuite("v1.0/", "conformance/v1.0", compileV1),
  ...runCompilerSuite("v0.1-as-v1.0/", "conformance", compileV1, wrapV01),
  ...runRuntimeSuite("conformance/v1.0/baked", referenceBake),
];

for (const o of outcomes) {
  if (o.pass) console.log(`PASS ${o.fixture}`);
  else console.error(`FAIL ${o.fixture}: ${o.reason}`);
}
const failed = outcomes.filter(o => !o.pass).length;
console.log(`\n${outcomes.length - failed} passed, ${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);
