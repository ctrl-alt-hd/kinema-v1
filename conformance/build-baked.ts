// Regenerates the runtime reference tracks in conformance/v1.0/baked/ from the reference sampler.
// Run it only when the specification changes what a script means; review the diff before committing.
//   npx tsx conformance/build-baked.ts
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { compileV1 } from "@kinema/compiler";
import { bake } from "@kinema/runtime";
import { RUNTIME_FPS, RUNTIME_SCRIPTS } from "./lib/suite.js";

for (const script of RUNTIME_SCRIPTS) {
  const baked = bake(compileV1(readFileSync(script, "utf-8")).ir!, { fps: RUNTIME_FPS });
  // One track per line, so a change shows up as a readable diff.
  const text = JSON.stringify(baked).replace(/("(?:times|position|target|fov|rotation|scale|visible|level|volume|plays)":)/g, "\n$1");
  writeFileSync(`conformance/v1.0/baked/${basename(script, ".kinema")}.baked.json`, text + "\n");
}
