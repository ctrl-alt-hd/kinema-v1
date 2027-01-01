// kinema world <command> <folder>: what an assistant needs to make a cutout world for somebody.
//
//   check   what is wrong with the drawings and with world.json, and what could be better
//   places  the places, things and moves that a list of moves can use
//   make    writes the video, with a list of moves, so that the studio opens it ready to change
//   look    contact sheets of every drawing, of the world from all sides, and of the film
//
// The moves go through the same builder as the buttons of the studio, so whatever is written here can be
// changed there.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { VIEWS, drawingsOf, problemsOf } from "@kinema/adapter-cutout/world";
import type { CutoutWorld, Vec3, View } from "@kinema/adapter-cutout/world";
import { TYPES, artIn, bundleLook, saveCutout } from "@kinema/adapter-html/studio";
import { compile } from "@kinema/compiler";
import { KEYWORDS } from "@kinema/parser";
import { blanksOf, canLook, directionsOf, emptyBuild, newStep, sentenceOf, toScript, turnTo } from "@kinema/playground/builder";
import type { Build, Place, Step, Words, World } from "@kinema/playground/builder";
import { MOVES, builderWorld } from "@kinema/playground/cutout-world";
import everyday from "../../../spec/everyday-words.json" with { type: "json" };

const words = everyday as unknown as Words;
const moveOf = (name: string) => words.moves.find(m => m.move === name)!;
const listed = (names: readonly string[]) => names.join(", ");

// ---- check ---------------------------------------------------------------------------------------

/** `problems` have to be solved before the world can be shown. `advice` is worth a look. */
export interface Findings { problems: string[]; advice: string[] }

/** The first place where the tags of an SVG do not fit together, or null. */
function brokenTag(svg: string): string | null {
  const open: string[] = [];
  const clean = svg.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^>]*>/g, "");
  for (const [whole, end, name, self] of clean.matchAll(/<(\/?)([A-Za-z][\w:.-]*)(?:"[^"]*"|'[^']*'|[^'">])*?(\/?)>/g)) {
    if (end) { if (open.pop() !== name) return whole; } else if (!self) open.push(name);
  }
  return open.length ? `<${open.at(-1)}>` : null;
}
/** How big an SVG is, from its width and height or else its viewBox. */
function sizeOf(svg: string): [number, number] | null {
  const tag = /<svg\b[^>]*>/.exec(svg)?.[0] ?? "", value = (name: string) => Number(new RegExp(`\\s${name}="([\\d.]+)(?:px)?"`).exec(tag)?.[1]);
  const box = /\sviewBox="([^"]+)"/.exec(tag)?.[1].trim().split(/[\s,]+/).map(Number);
  const [w, h] = [value("width"), value("height")];
  return w > 0 && h > 0 ? [w, h] : box?.length === 4 && box[2] > 0 && box[3] > 0 ? [box[2], box[3]] : null;
}
/** Whether an SVG begins by painting the whole picture, which leaves nothing see-through. */
function paintsAll(svg: string, [width, height]: [number, number]): boolean {
  const first = /<(?!svg\b|defs\b|title\b|desc\b|g\b)[a-z]+\b[^>]*>/i.exec(svg.replace(/<defs\b[\s\S]*?<\/defs>|<(title|desc|style)\b[\s\S]*?<\/\1>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g, ""))?.[0] ?? "";
  if (!/^<rect\b/.test(first) || /(fill|opacity)="(none|transparent|0)"/.test(first) || /\srx="/.test(first)) return false;
  const value = (name: string, of: number) => { const v = new RegExp(`\\s${name}="([-\\d.]+)(%?)`).exec(first); return v ? (v[2] ? Number(v[1]) * of / 100 : Number(v[1])) : 0; };
  return value("x", width) <= 0 && value("y", height) <= 0 && value("width", width) >= width && value("height", height) >= height;
}

const SIDE_WORDS = /-(front|side|sides|rear|behind|leftside|rightside|front-right|front-left|back-right|back-left|rightfront|leftfront|rightback|leftback|above|roof|bottom|under|underside|dark|glow|lights?|day|night-\w+)$/;

export function inspect(folder: string): Findings {
  const problems: string[] = [], advice: string[] = [], files = artIn(folder);
  const pictures = files.filter(f => /\.(svg|png|jpe?g|webp)$/i.test(f)), drawings = drawingsOf(files);
  if (pictures.length === 0) return { problems: [`There are no pictures in ${join(folder, "art")}.`], advice };

  // Names. A side with a name of its own would stand there as another drawing.
  for (const f of pictures) {
    const name = f.slice(0, -extname(f).length), wrong = SIDE_WORDS.exec(name);
    if (wrong) problems.push(`art/${f}: "-${wrong[1]}" is not the name of a side. The front has no ending; the others end in ${VIEWS.slice(1).map(v => `-${v}`).join(", ")}, and then -night for what glows.`);
    else if (!Object.values(drawings).some(d => Object.values(d.views).includes(f) || Object.values(d.night).includes(f))) problems.push(`art/${f} is a side of a drawing that has no front. Draw the front too, without an ending.`);
  }
  const sizes = new Map<string, [number, number]>(), painted = new Set<string>();
  for (const f of pictures.filter(f => /\.svg$/i.test(f))) {
    const svg = readFileSync(join(folder, "art", f), "utf8"), broken = brokenTag(svg), size = sizeOf(svg);
    if (!/<svg\b/.test(svg) || !/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg)) problems.push(`art/${f} is not an SVG picture: it needs <svg xmlns="http://www.w3.org/2000/svg" ...>.`);
    else if (broken) problems.push(`art/${f} cannot be opened: ${broken} does not fit with its other half.`);
    else if (!size) problems.push(`art/${f} does not say how big it is: give it a width and a height.`);
    else {
      sizes.set(f, size);
      if (paintsAll(svg, size)) painted.add(f);
    }
    if (/<(image|use)\b[^>]*href="(?!#|data:)/.test(svg) || /url\(\s*["']?https?:/.test(svg)) problems.push(`art/${f} loads something from another file, which a drawing cannot do here.`);
  }
  for (const d of Object.values(drawings)) {
    for (const [view, file] of Object.entries(d.night)) {
      const day = d.views[view as keyof typeof d.views], a = day && sizes.get(day), b = sizes.get(file!);
      if (!day) problems.push(`art/${file} has no drawing to glow on: there is no art/${file!.replace("-night", "")}.`);
      else if (a && b && (a[0] !== b[0] || a[1] !== b[1])) problems.push(`art/${file} is ${b.join(" by ")} and art/${day} is ${a.join(" by ")}. They lie on top of each other, so make them the same size.`);
    }
  }

  if (!existsSync(join(folder, "world.json"))) return { problems: [...problems, "There is no world.json yet, which says where every drawing stands."], advice };
  let world: CutoutWorld;
  try { world = JSON.parse(readFileSync(join(folder, "world.json"), "utf8")); } catch (e) { return { problems: [...problems, `world.json cannot be read: ${(e as Error).message}`], advice }; }
  const color = /^#[0-9a-f]{6}$/i, pairs = [world?.sky?.day, world?.sky?.night];
  if (!pairs.every(p => Array.isArray(p) && p.length === 2 && p.every(c => color.test(c))) || (world.ground !== null && ![world.ground?.day, world.ground?.night].every(c => color.test(c ?? ""))))
    problems.push("world.json needs its colors written like #4f8fd6: two for sky.day, two for sky.night, and ground.day and ground.night, or null for no ground.");
  problems.push(...problemsOf(world, drawings));
  if (problems.length) return { problems, advice };

  for (const p of world.pieces) if (KEYWORDS[p.id]) problems.push(`"${p.id}" is a word of the Kinema language. Call it ${p.id}1.`);
  const used = new Set(world.pieces.map(p => p.drawing));
  for (const name of Object.keys(drawings)) if (!used.has(name)) advice.push(`${name} is drawn but stands nowhere in world.json.`);
  const flat: string[] = [], alike: string[] = [];
  for (const name of used) {
    const { views } = drawings[name], missing = (...v: View[]) => v.filter(x => !views[x]);
    const own = world.pieces.filter(p => p.drawing === name), box = missing("right", "back", "top");
    if (own.some(p => p.stands === "box") && box.length) advice.push(`${name} stands as a box without ${listed(box.map(v => `${name}-${v}`))}: those sides show its front again${views.top ? "" : ", and it has no roof"}.`);
    if (!own.some(p => p.stands === "turns")) continue;
    // The wall of a house may fill its picture from edge to edge. A tree or a boat never does.
    for (const f of Object.values(views)) if (painted.has(f)) problems.push(`art/${f} has a background. Take out the shape that fills the whole picture, so that only the thing itself is seen.`);
    if (!views.top) flat.push(name);
    if (!views.back && !views.right) alike.push(name);
    // The front sets the scale, so a side drawn at another scale would grow or shrink as the camera passes.
    const high = (v: View) => sizes.get(views[v] ?? "")?.[1] ?? 0, front = high("front");
    for (const v of Object.keys(views) as View[]) if (!["front", "top", "below"].includes(v) && front && high(v) && Math.abs(high(v) / front - 1) > 0.2)
      advice.push(`${name}-${v} is ${high(v)} high and the front is ${front}. All sides are shown at one scale, so it will look ${high(v) > front ? "taller" : "shorter"} from there.`);
  }
  if (flat.length) advice.push(`Without a -top drawing, these are cards standing up when seen from straight above: ${listed(flat)}. That only matters if the camera goes up there.`);
  if (alike.length) advice.push(`These look the same from every side: ${listed(alike)}. That is right for a tree, a cloud or a tower. Anything with a front and a back (a boat, a person, a car) needs -right and -back too.`);
  if (!Object.values(drawings).some(d => Object.keys(d.night).length)) advice.push("Nothing glows at night: no drawing has a -night file.");
  return { problems, advice };
}

// ---- moves -----------------------------------------------------------------------------------------

interface Moves { cameraAt?: string; lookAt?: string; moves?: Record<string, unknown>[] }
const SPEEDS = ["slowly", "medium", "fast"];

/** Turns a list of moves into what the studio's buttons would have made. Says everything that is wrong at once. */
export function buildFrom(wanted: Moves, world: World): { build: Build; problems: string[] } {
  const problems: string[] = [], build = emptyBuild(world), places = world.places.map(p => p.id);
  const known = (what: string, value: unknown, allowed: readonly string[], where: string) => {
    if (typeof value === "string" && allowed.includes(value)) return true;
    problems.push(`${where}: ${what} ${JSON.stringify(value)} is not one of ${listed(allowed)}.`);
    return false;
  };
  for (const key of Object.keys(wanted)) known("field", key, ["cameraAt", "lookAt", "moves"], "the list");
  for (const key of ["cameraAt", "lookAt"] as const) if (wanted[key] !== undefined && known(key, wanted[key], places, "the start")) build[key] = wanted[key]!;
  if (!Array.isArray(wanted.moves) || wanted.moves.length === 0) return { build, problems: [...problems, 'The file needs "moves": a list with at least one move.'] };
  wanted.moves.forEach((given, i) => {
    const where = `move ${i + 1}`;
    if (!known("move", given?.move, MOVES, where)) return;
    const move = moveOf(given.move as string), step: Step = newStep(move, i + 1, world), blanks = blanksOf(move.writes), ways = directionsOf(move.writes);
    const around = move.move === "orbit";
    const fields = ["move", "together", ...blanks.filter(b => !b.includes("|")), ...(ways ? ["direction"] : []), ...(canLook(move, world) ? ["look"] : []), ...(around ? ["rise"] : [])];
    for (const key of Object.keys(given)) if (!known("field", key, fields, `${where} (${move.move})`)) return;
    const pick = (key: "place" | "thing" | "light" | "speed" | "look", allowed: readonly string[]) => { if (given[key] !== undefined && known(key, given[key], allowed, where)) (step as any)[key] = given[key]; };
    pick("place", places); pick("look", places); pick("thing", world.things.map(t => t.id)); pick("light", world.lights.map(l => l.id)); pick("speed", SPEEDS);
    if (given.direction !== undefined && known("direction", given.direction, ways!, where)) { if (around) turnTo(step, given.direction as string, world); else step.direction = given.direction as string; }
    for (const [key, least, most] of [["seconds", 0.1, 600], ["percent", 0, 1000], ["degrees", 1, 3600], ["rise", -89, 89]] as const) {
      if (given[key] === undefined) continue;
      if (typeof given[key] === "number" && given[key] >= least && given[key] <= most) step[key] = given[key];
      else problems.push(`${where}: ${key} must be a number from ${least} to ${most}.`);
    }
    if (around && given.degrees === undefined && ["up", "down"].includes(step.direction)) step.degrees = 90;
    step.together = given.together === true;
    build.steps.push(step);
  });
  return { build, problems };
}

const readWorld = (folder: string): CutoutWorld => JSON.parse(readFileSync(join(folder, "world.json"), "utf8"));
const savedCamera = (folder: string): { build: Build; spots: Place[] } | null => existsSync(join(folder, "kinema/camera.json")) ? JSON.parse(readFileSync(join(folder, "kinema/camera.json"), "utf8")) : null;

/** Writes the video. Without a list of moves it keeps those that are there, or goes once around. */
export async function make(folder: string, moves?: Moves): Promise<{ ok: boolean; lines: string[] }> {
  const { problems } = inspect(folder);
  if (problems.length) return { ok: false, lines: problems };
  const cutout = readWorld(folder), saved = savedCamera(folder), spots = saved?.spots ?? [], world = builderWorld(cutout, spots);
  const wanted = moves || !saved ? buildFrom(moves ?? { moves: [{ move: "orbit" }] }, world) : { build: saved.build, problems: [] };
  if (wanted.problems.length) return { ok: false, lines: wanted.problems };
  const { script, lines } = toScript(wanted.build, words, world), { diagnostics } = compile(script);
  const said = diagnostics.map(d => { const i = lines.indexOf(d.line); return `${i < 0 ? "the start" : `move ${i + 1}`}: ${d.message}${d.suggestedFix ? ` ${d.suggestedFix}` : ""}`; });
  if (diagnostics.some(d => d.severity === "error")) return { ok: false, lines: said };
  const result = await saveCutout(folder, { world: cutout, build: wanted.build, spots, script });
  if (!result.ok) return { ok: false, lines: ["message" in result ? result.message : "The moves cannot work."] };
  const sentences = wanted.build.steps.map((s, i) => `${i + 1}. ${s.together && i > 0 ? "At the same time: " : ""}${sentenceOf(s, moveOf(s.move), words, world)}`);
  return { ok: true, lines: [...sentences, ...said.map(s => `Note, ${s}`), `The film is ${Number(compile(script).ir!.duration.toFixed(1))} seconds long.`] };
}

// ---- look ------------------------------------------------------------------------------------------

/** A browser on this computer that can draw without a window, or null. */
export function findBrowser(): string | null {
  const { env, platform } = process, home = homedir(), names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"];
  const mac = ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"].flatMap(n => ["/Applications", join(home, "Applications")].map(d => `${d}/${n}.app/Contents/MacOS/${n}`));
  const windows = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].flatMap(d => d ? [join(d, "Google/Chrome/Application/chrome.exe"), join(d, "Microsoft/Edge/Application/msedge.exe")] : []);
  const linux = (env.PATH ?? "").split(":").flatMap(d => names.map(n => join(d, n)));
  return [env.KINEMA_CHROME, env.CHROME_PATH, ...(platform === "darwin" ? mac : platform === "win32" ? windows : linux), "/opt/pw-browsers/chromium"].find((f): f is string => !!f && existsSync(f)) ?? null;
}

/** A script that stands still at each side of the world in turn, by day and by night. */
function tour(world: CutoutWorld): { script: string; labels: string[] } {
  const places = builderWorld(world).places, at = (id: string) => places.find(p => p.id === id)!.at, middle = at("middle"), front = at("front");
  const far = front[2] - middle[2], round = (v: number[]) => v.map(n => Math.round(n * 1000) / 1000) as Vec3;
  const from = (degrees: number): Vec3 => round([middle[0] + Math.sin(degrees * Math.PI / 180) * far, front[1] + far * 0.12, middle[2] + Math.cos(degrees * Math.PI / 180) * far]);
  const stops: [string, Vec3][] = [["front", 0], ["front right", 45], ["right side", 90], ["back right", 135], ["back", 180], ["back left", 225], ["left side", 270], ["front left", 315]].map(([n, d]) => [`from the ${n}`, from(d as number)]);
  stops.push(["from straight above", at("top")], ["from low down", at("lowfront")], ["at night, from the front", from(0)], ["at night, from the corner", at("corner")]);
  const lines = ['scene "look"', ...stops.map(([, p], i) => `anchor stop${i} at ${p.join(" ")}`), `anchor middle at ${middle.join(" ")}`, "light sun", "camera at stop0", "camera look at middle", "hold for 1s"];
  stops.slice(1).forEach((_, i) => { if (i + 1 === 10) lines.push("dim sun to 0% for 0.1s"); lines.push(`cut to stop${i + 1} look at middle`, `hold for ${i + 1 === 9 ? 0.9 : 1}s`); });
  return { script: lines.join("\n") + "\n", labels: stops.map(s => s[0]) };
}

/** Draws the contact sheets into <folder>/kinema/look and returns their files. */
export async function look(folder: string): Promise<string[]> {
  const browser = findBrowser();
  if (!browser) throw new Error("There is no Chrome, Edge or Chromium on this computer to draw with. Set KINEMA_CHROME to one, or look at the world in the studio instead.");
  const world = readWorld(folder), files = artIn(folder).filter(f => TYPES[extname(f).toLowerCase()]?.startsWith("image/"));
  const art = Object.fromEntries(files.map(f => [f, `data:${TYPES[extname(f).toLowerCase()]};base64,${readFileSync(join(folder, "art", f)).toString("base64")}`]));
  const round = tour(world), all = compile(round.script).ir!, script = join(folder, "kinema/camera.kinema");
  const jobs: { name: string; ir: unknown; moments: { time: number; label: string }[] }[] = [{ name: "world", ir: all, moments: round.labels.map((label, i) => ({ time: i + 0.5, label })) }];
  if (existsSync(script)) {
    const ir = compile(readFileSync(script, "utf8")).ir;
    if (ir) jobs.push({ name: "film", ir, moments: Array.from({ length: 12 }, (_, i) => { const time = (ir.duration * i) / 11; return { time, label: `${time.toFixed(1)} seconds` }; }) });
  }
  const page = `<!doctype html><meta charset="utf-8"><body><script src="/look.js"></script><script>
    (async () => { const send = (name, body) => fetch("/done/" + name, { method: "POST", body }); try {
      const { world, art, jobs } = await (await fetch("/data")).json();
      await send("drawings", await KinemaLook.drawings(art));
      for (const j of jobs) await send(j.name, await KinemaLook.film(world, j.ir, art, j.moments));
      await send("end", "");
    } catch (e) { await send("wrong", String(e && e.message || e)); } })();</script>`;
  const out = join(folder, "kinema/look"), made: string[] = [], code = await bundleLook(), profile = mkdtempSync(join(tmpdir(), "kinema-look-"));
  let finish!: (problem: string | null) => void;
  const finished = new Promise<string | null>(done => { finish = done; });
  const server = createServer(async (req, res) => {
    const done = /^\/done\/(\w+)$/.exec(req.url ?? "")?.[1];
    if (!done) return void res.writeHead(200, { "content-type": req.url === "/look.js" ? TYPES[".js"] : req.url === "/data" ? TYPES[".json"] : TYPES[".html"] }).end(req.url === "/look.js" ? code : req.url === "/data" ? JSON.stringify({ world, art, jobs }) : page);
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    res.end();
    const body = Buffer.concat(parts).toString();
    if (done === "end" || done === "wrong") return finish(done === "end" ? null : body);
    mkdirSync(out, { recursive: true });
    made.push(join(out, `${done}.png`));
    writeFileSync(made.at(-1)!, Buffer.from(body.split(",")[1], "base64"));
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as { port: number };
  const shown = spawn(browser, ["--headless=new", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-extensions", "--no-proxy-server",
    // Chrome will not start its sandbox as root, which is how containers run.
    ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []), `http://127.0.0.1:${port}/`], { stdio: "ignore" });
  shown.on("error", e => finish(`${browser} did not start: ${e.message}`));
  shown.on("exit", () => finish(`${browser} closed before the pictures were ready.`));
  const late = setTimeout(() => finish("The pictures took longer than two minutes."), 120_000);
  const problem = await finished;
  clearTimeout(late);
  if (shown.exitCode === null) await new Promise<void>(done => { shown.once("exit", () => done()); shown.kill(); setTimeout(() => shown.kill("SIGKILL"), 3000).unref(); });
  server.closeAllConnections();
  await new Promise<void>(done => server.close(() => done()));
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a temporary folder; the system clears it */ }
  if (problem) throw new Error(problem);
  return made;
}

// ---- the command ---------------------------------------------------------------------------------------

const USAGE = `Usage: kinema world <command> <folder>

  check <folder>               What is wrong with the drawings in art/ and with world.json
  places <folder>              The places, things and moves that a list of moves can use
  make <folder> [moves.json]   Write the video. Without moves.json: keep the moves that are there, or go once around
  look <folder>                Pictures of every drawing, of the world from all sides, and of the film,
                               in <folder>/kinema/look (needs Chrome, Edge or Chromium)

Then open it for a person to change with buttons:  kinema studio <folder>`;

export async function cmdWorld(args: string[]): Promise<number> {
  const [command, given, movesFile] = args;
  if (!command || ["help", "--help", "-h"].includes(command)) { console.log(USAGE); return 0; }
  if (!["check", "places", "make", "look"].includes(command) || !given || args.length > (command === "make" ? 3 : 2)) { console.error(USAGE); return 2; }
  const folder = resolve(given);
  if (command === "make") {
    const result = await make(folder, movesFile === undefined ? undefined : JSON.parse(readFileSync(movesFile, "utf8")));
    console.log(result.ok ? `Saved. The moves:\n${result.lines.join("\n")}` : `Not saved.\n${result.lines.map(l => `- ${l}`).join("\n")}`);
    return result.ok ? 0 : 1;
  }
  const { problems, advice } = inspect(folder);
  if (command === "check" || problems.length) {
    if (problems.length) console.log(`To fix:\n${problems.map(p => `- ${p}`).join("\n")}`);
    else console.log("The world can be shown.");
    if (advice.length) console.log(`\nWorth a look:\n${advice.map(a => `- ${a}`).join("\n")}`);
    return problems.length ? 1 : 0;
  }
  if (command === "places") {
    const world = builderWorld(readWorld(folder), savedCamera(folder)?.spots), row = ({ id, label }: { id: string; label: string }) => `  ${id}: ${label}`;
    console.log(`Places:\n${world.places.map(row).join("\n")}\n\nThings:\n${world.things.map(row).join("\n")}\n\nLights:\n${world.lights.map(row).join("\n")}\n\nMoves (the words in <> are the fields to fill in):`);
    for (const name of MOVES) { const m = moveOf(name); console.log(`  ${name}: ${m.writes}${canLook(m, world) ? "   also takes: look" : name === "orbit" ? "   also takes: rise" : ""}\n      ${m.does}`); }
    return 0;
  }
  for (const file of await look(folder)) console.log(file);
  return 0;
}
