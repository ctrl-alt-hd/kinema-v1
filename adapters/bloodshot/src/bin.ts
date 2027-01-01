#!/usr/bin/env tsx
// Renders a Kinema script in a 3D model with Bloodshot. See ../README.md.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "@kinema/compiler";
import { faceTravel, readScene } from "@kinema/adapter-gltf";
import type { Facing, OwnMotion } from "@kinema/adapter-gltf";
import { bakeForModel, enlargeTiny, prepare } from "./index.js";

const USAGE = `Usage: tsx adapters/bloodshot/src/bin.ts <script.kinema> --model <scene.glb> --bloodshot <folder> -o <film.mp4>

  --model <file>      The 3D model the script plays in (.glb or .gltf)
  --bloodshot <dir>   Your copy of Bloodshot, set up as its docs/setup.md says
  -o <file>           The film (.mp4, .mov, .webm), or one picture (.png, with -- --at 2s)
  --sounds <dir>      Folder with a <name>.wav for each sound in the script
  --fps <n>           Frames per second, a whole number (default 30)
  --scale <n>         Meters per unit of the model (default 1, or what the studio saved with the script)
  --motion <name>     The animation in the model to play: its name, all, or none (default all, or what the studio saved)
  --repeat <yes|no>   Play it over and over (default yes for a model with characters, or what the studio saved)
  --face <names>      Things that turn to face the way they go, such as fox,car:180 (see the guide; default what the studio saved)
  --exposure <n>      Brightness of the picture (default 1)
  --samples <n>       Light paths per pixel: more is cleaner and slower (default 48)
  -- <options>        Everything after this goes to Bloodshot, such as --size 1280x720`;

function fail(message: string, code = 1): never { console.error(message); process.exit(code); }

const argv = process.argv.slice(2);
const split = argv.indexOf("--");
const own = split === -1 ? argv : argv.slice(0, split), extra = split === -1 ? [] : argv.slice(split + 1);
const NAMES = ["--model", "--bloodshot", "-o", "--sounds", "--fps", "--scale", "--motion", "--repeat", "--face", "--exposure", "--samples"];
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
// The studio saves a script as <name>.kinema, and beside it <name>.json with the scale it was made at and the movement it plays.
const notes = files[0].replace(/\.kinema$/, ".json");
const saved = notes !== files[0] && existsSync(notes) ? JSON.parse(readFileSync(notes, "utf8")) : undefined;
const fps = number("--fps", 30), scale = number("--scale", typeof saved?.scale === "number" ? saved.scale : 1);
if (!Number.isInteger(fps) || fps > 240) fail("--fps needs a whole number up to 240: Bloodshot has no fractional frame rates.", 2);
const launcher = join(resolve(home), "scripts/bloodshot");
if (!existsSync(launcher)) fail(`${home} is not a copy of Bloodshot: it has no scripts/bloodshot.`);

/** Which of the model's own animations play. */
function motionOf(json: Record<string, any>): OwnMotion {
  const names: string[] = (json.animations ?? []).map((a: any, i: number) => a.name ?? `movement ${i + 1}`), name = given.get("--motion"), again = given.get("--repeat");
  if (again !== undefined && again !== "yes" && again !== "no") throw new Error("--repeat needs yes or no.");
  const play = name === undefined ? saved?.motion?.play ?? "all" : name === "all" || name === "none" ? name : names.findIndex(n => n.toLowerCase() === name.toLowerCase());
  if (play === -1) throw new Error(`The model has no animation called ${name}. It has: ${names.join(", ") || "none"}.`);
  return { play, repeat: again ? again === "yes" : saved?.motion?.repeat ?? (json.skins?.length ?? 0) > 0 };
}

/** Which things face the way they go, and where the front of each is. */
function facingOf(objects: string[]): Facing {
  const names = given.get("--face");
  if (names === undefined) return saved?.facing ?? {};
  return Object.fromEntries(names.split(",").map(part => {
    const [name, front = "0"] = part.trim().split(":");
    if (!objects.includes(name)) throw new Error(`--face: the script has no object called ${name}. It has: ${objects.join(", ") || "none"}.`);
    if (front.trim() === "" || !Number.isFinite(Number(front))) throw new Error(`--face: ${part.trim()} needs a number of degrees after the colon.`);
    return [name, Number(front)];
  }));
}

const work = mkdtempSync(join(tmpdir(), "kinema-bloodshot-"));
try {
  const baked = join(work, "script.baked.json");
  const source = readFileSync(files[0], "utf8"), original = readFileSync(model), scene = readScene(original), { ir } = compile(source);
  const objects = [...new Set(ir?.scenes.flatMap(s => Object.keys(s.objects ?? {})) ?? [])];
  const ready = await prepare(scene, {
    objects, duration: ir?.duration ?? 0, motion: motionOf(scene.json),
    read: uri => readFileSync(join(dirname(model), decodeURIComponent(uri))),
  });
  writeFileSync(baked, JSON.stringify(faceTravel(bakeForModel(source, ready.model, { fps, scale }), facingOf(objects))));
  const tiny = enlargeTiny(ready.model), movement = join(work, "movement");
  let shown = resolve(model);
  if (tiny.factor !== 1 || ready.motion) writeFileSync(shown = join(work, scene.glb ? "model.glb" : "model.gltf"), tiny.model);
  if (ready.motion) writeFileSync(movement, ready.motion);

  // Bloodshot builds the films in its own folders, so the film is copied into one of them.
  const film = join(resolve(home), "src/examples/studies/kinema");
  mkdirSync(film, { recursive: true });
  cpSync(fileURLToPath(new URL("../kinema", import.meta.url)), film, { recursive: true });
  if (spawnSync(launcher, ["build", "kinema"], { stdio: "inherit" }).status !== 0) throw new Error("Bloodshot could not build the film.");

  const set = [`script=${baked}`, `model=${shown}`, `scale=${scale / tiny.factor}`, `exposure=${number("--exposure", 1)}`, `samples=${number("--samples", 48)}`];
  if (ready.motion) set.push(`motion=${movement}`);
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
