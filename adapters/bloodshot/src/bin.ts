#!/usr/bin/env tsx
// Renders a Kinema script in a 3D model with Bloodshot. See ../README.md.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bakeForModel, enlargeTiny } from "./index.js";

const USAGE = `Usage: tsx adapters/bloodshot/src/bin.ts <script.kinema> --model <scene.glb> --bloodshot <folder> -o <film.mp4>

  --model <file>      The 3D model the script plays in (.glb or .gltf)
  --bloodshot <dir>   Your copy of Bloodshot, set up as its docs/setup.md says
  -o <file>           The film (.mp4, .mov, .webm), or one picture (.png, with -- --at 2s)
  --sounds <dir>      Folder with a <name>.wav for each sound in the script
  --fps <n>           Frames per second, a whole number (default 30)
  --scale <n>         Meters per unit of the model (default 1, or what the studio saved with the script)
  --exposure <n>      Brightness of the picture (default 1)
  --samples <n>       Light paths per pixel: more is cleaner and slower (default 48)
  -- <options>        Everything after this goes to Bloodshot, such as --size 1280x720`;

function fail(message: string, code = 1): never { console.error(message); process.exit(code); }

const argv = process.argv.slice(2);
const split = argv.indexOf("--");
const own = split === -1 ? argv : argv.slice(0, split), extra = split === -1 ? [] : argv.slice(split + 1);
const NAMES = ["--model", "--bloodshot", "-o", "--sounds", "--fps", "--scale", "--exposure", "--samples"];
const given = new Map<string, string>(), files: string[] = [];
for (let i = 0; i < own.length; i++) {
  if (NAMES.includes(own[i]) && own[i + 1] !== undefined) given.set(own[i], own[++i]);
  else if (own[i].startsWith("-")) fail(`Unknown or empty option ${own[i]}.\n\n${USAGE}`, 2);
  else files.push(own[i]);
}
const model = given.get("--model"), home = given.get("--bloodshot"), out = given.get("-o");
if (files.length !== 1 || !model || !home || !out) fail(USAGE, 2);
const number = (name: string, fallback: number) => {
  const value = Number(given.get(name) ?? fallback);
  return Number.isFinite(value) && value > 0 ? value : fail(`${name} needs a number above 0.`, 2);
};
// The studio saves a script as <name>.kinema, and beside it <name>.json with the scale it was made at.
const notes = files[0].replace(/\.kinema$/, ".json");
const saved = notes !== files[0] && existsSync(notes) ? JSON.parse(readFileSync(notes, "utf8")).scale : undefined;
const fps = number("--fps", 30), scale = number("--scale", typeof saved === "number" ? saved : 1);
if (!Number.isInteger(fps) || fps > 240) fail("--fps needs a whole number up to 240: Bloodshot has no fractional frame rates.", 2);
const launcher = join(resolve(home), "scripts/bloodshot");
if (!existsSync(launcher)) fail(`${home} is not a copy of Bloodshot: it has no scripts/bloodshot.`);

const work = mkdtempSync(join(tmpdir(), "kinema-bloodshot-"));
try {
  const baked = join(work, "script.baked.json");
  const original = readFileSync(model), tiny = enlargeTiny(original);
  writeFileSync(baked, JSON.stringify(bakeForModel(readFileSync(files[0], "utf8"), original, { fps, scale })));
  let shown = resolve(model);
  if (tiny.factor !== 1) writeFileSync(shown = join(work, "model.glb"), tiny.model);

  // Bloodshot builds the films in its own folders, so the film is copied into one of them.
  const film = join(resolve(home), "src/examples/studies/kinema");
  mkdirSync(film, { recursive: true });
  cpSync(fileURLToPath(new URL("../kinema", import.meta.url)), film, { recursive: true });
  if (spawnSync(launcher, ["build", "kinema"], { stdio: "inherit" }).status !== 0) throw new Error("Bloodshot could not build the film.");

  const set = [`script=${baked}`, `model=${shown}`, `scale=${scale / tiny.factor}`, `exposure=${number("--exposure", 1)}`, `samples=${number("--samples", 48)}`];
  if (given.has("--sounds")) set.push(`sounds=${resolve(given.get("--sounds")!)}`);
  // Bloodshot's check before a render refuses a film that is not at broadcast loudness. Here the script sets the volume.
  const run = spawnSync(join(resolve(home), "target/kinema"), [
    ...(out.endsWith(".png") ? ["--still"] : ["--no-verify", "--render"]), resolve(out), ...set.flatMap(s => ["--set", s]), ...extra,
  ], { stdio: "inherit" });
  if (run.status !== 0) throw new Error("Bloodshot could not render the film.");
} catch (e: any) {
  console.error(`Kinema: ${e.message}`);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
