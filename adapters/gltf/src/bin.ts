#!/usr/bin/env tsx
// Usage: tsx adapters/gltf/src/bin.ts <baked.json> [-o out.gltf]
import { readFileSync, writeFileSync } from "node:fs";
import { toGltf } from "./index.js";

const args = process.argv.slice(2);
const out = args.indexOf("-o");
const input = args.find((a, i) => a !== "-o" && i !== out + 1 || (out === -1 && !a.startsWith("-")));
if (!input) {
  console.error("Usage: tsx adapters/gltf/src/bin.ts <baked.json> [-o out.gltf]");
  process.exit(2);
}
try {
  const gltf = JSON.stringify(toGltf(JSON.parse(readFileSync(input, "utf8"))));
  if (out !== -1 && args[out + 1]) writeFileSync(args[out + 1], gltf + "\n");
  else process.stdout.write(gltf + "\n");
} catch (e: any) {
  console.error(`Kinema glTF adapter: ${e.message}`);
  process.exit(1);
}
