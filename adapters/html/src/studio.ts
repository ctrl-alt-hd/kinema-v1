// kinema studio <folder>: opens a coded video in the browser, next to the builder, and saves the
// camera moves back into the video's own folder. Two kinds of video are understood:
//
//   html      a folder with index.html (a HyperFrames-style project)
//   remotion  a Remotion project (package.json depends on remotion, entry in src/index.*)
//   scene     a 3D scene file, .glb or .gltf (what Blender exports and Three.js loads)
//
// What it writes, all inside <folder>/kinema/:
//   camera.kinema     the Kinema script, readable and editable
//   camera.json       what the builder needs to open the moves again
//   camera.js         (html) one self-contained file that plays the camera in the video's page
//   KinemaCamera.js   (remotion) the same camera as a wrapper for the video's component,
//                     with kinema-runtime.js beside it
// and one small edit that switches the camera on: a <script> line in index.html, or
// component={withKinemaCamera(...)} on the video's <Composition>. Nothing else is touched.
//
// A 3D scene file is never changed. Beside it go kinema/<name>.kinema and kinema/<name>.json, and
// <name>.with-camera.glb (or .gltf): a copy of the scene with the camera in it as an animation.

import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync, createReadStream } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, normalize, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { BuildOptions } from "esbuild";
import { compile } from "@kinema/compiler";
import { bake } from "@kinema/runtime";
import { addKinema, readScene, writeScene } from "@kinema/adapter-gltf";
import type { Facing, OwnMotion } from "@kinema/adapter-gltf";
import { drawingsOf, emptyWorld, problemsOf } from "@kinema/adapter-cutout/world";
import type { CutoutWorld } from "@kinema/adapter-cutout/world";
import type { Diagnostic } from "@kinema/parser";
import type { Layer, Thing } from "./attach.js";

const TAG = '<script src="kinema/camera.js" data-kinema></script>';
const TAG_PATTERN = /[ \t]*<script\b[^>]*\bdata-kinema\b[^>]*><\/script>\n?/g;

/** The video's page without the saved camera, so the studio can preview unsaved moves. */
export const withoutCamera = (html: string) => html.replace(TAG_PATTERN, "");
/** The video's page with the one line that loads the camera, added once, just before </body>. */
export function withCamera(html: string): string {
  const clean = withoutCamera(html);
  const at = clean.lastIndexOf("</body>");
  return at < 0 ? `${clean}\n${TAG}\n` : `${clean.slice(0, at)}${TAG}\n${clean.slice(at)}`;
}

const bundles = new Map<string, Promise<string>>();
async function bundle(name: string, entry: string, options: BuildOptions): Promise<string> {
  // The add-on for Claude carries these scripts ready made, beside itself (scripts/build-plugin.js).
  const ready = fileURLToPath(new URL(`./players/${name}.js`, import.meta.url));
  if (existsSync(ready)) return readFileSync(ready, "utf8");
  const { build } = await import("esbuild");
  const result = await build({
    entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
    bundle: true, platform: "browser", target: "es2020", minify: true, write: false, logLevel: "silent", ...options,
  });
  return result.outputFiles![0].text;
}
const bundleOf = (name: string, entry: string, options: BuildOptions) => {
  if (!bundles.has(name)) bundles.set(name, bundle(name, entry, options));
  return bundles.get(name)!;
};
/** attach.ts and everything it needs, as one script that defines the global KinemaHtml. */
export const bundleRuntime = () => bundleOf("html", "./attach.ts", { format: "iife", globalName: "KinemaHtml" });
/** remotion.ts as a module that exports makeWrapper. React and Remotion come from the video's own project. */
export const bundleRemotionRuntime = () => bundleOf("remotion", "./remotion.ts", { format: "esm", external: ["react", "remotion"] });

/** The cutout world's page with everything it needs, as one script that defines the global KinemaCutout. */
const bundleCutout = () => bundleOf("cutout", "../../cutout/src/page.ts", { format: "iife", globalName: "KinemaCutout" });
/** The page that shows a cutout world from all sides (`kinema world look`), as one script that defines the global KinemaLook. */
export const bundleLook = () => bundleOf("look", "../../cutout/src/look.ts", { format: "iife", globalName: "KinemaLook" });

export type Kind = "html" | "remotion" | "scene" | "cutout";
/** The picture files in a cutout world's art folder. */
export const artIn = (folder: string): string[] => existsSync(join(folder, "art")) ? readdirSync(join(folder, "art")).filter(f => statSync(join(folder, "art", f)).isFile()) : [];
/** What kind of video a folder holds (or, for a 3D scene, a file), or null when it is none of them. */
export function kindOf(folder: string): Kind | null {
  if (existsSync(folder) && statSync(folder).isFile()) return /\.(glb|gltf)$/i.test(folder) ? "scene" : null;
  if (existsSync(join(folder, "world.json"))) return "cutout";
  if (existsSync(join(folder, "index.html"))) return "html";
  if (Object.keys(drawingsOf(artIn(folder))).length > 0) return "cutout";
  const pkg = join(folder, "package.json");
  if (!existsSync(pkg)) return null;
  const { dependencies = {}, devDependencies = {} } = JSON.parse(readFileSync(pkg, "utf8"));
  return "remotion" in dependencies || "remotion" in devDependencies ? "remotion" : null;
}

export interface CameraFile { build: unknown; spots: unknown[]; layers: Layer[]; /** Parts of the picture the script moves. */ things?: Thing[]; script: string; composition?: string }
export type SaveResult = { ok: true; files: string[]; switchedOn: boolean } | { ok: false; diagnostics: Diagnostic[] };

// ---- Remotion: switch the camera on by wrapping the video's component --------

const MARK = "// kinema";
const sourcesOf = (dir: string): string[] => !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? (e.name === "node_modules" ? [] : sourcesOf(join(dir, e.name))) : /\.(tsx|jsx|ts|js)$/.test(e.name) ? [join(dir, e.name)] : []);

/** `source` with the composition's component wrapped, or null when it cannot be done safely. */
export function wrapComposition(source: string, composition: string, importPath: string): string | null {
  let from = 0, found: { at: number; tag: string } | null = null;
  for (;;) {
    const at = source.indexOf("<Composition", from);
    if (at < 0) break;
    const end = source.indexOf("/>", at);
    if (end < 0) break;
    const tag = source.slice(at, end);
    if (new RegExp(`\\bid=(\\{\\s*)?["'\`]${composition.replace(/[^\w-]/g, "\\$&")}["'\`]`).test(tag)) { if (found) return null; found = { at, tag }; }
    from = end;
  }
  if (!found) return null;
  if (found.tag.includes("withKinemaCamera(")) return source;
  const components = [...found.tag.matchAll(/\bcomponent=\{\s*([A-Za-z_$][\w$.]*)\s*\}/g)];
  if (components.length !== 1) return null;
  const tag = found.tag.replace(components[0][0], `component={withKinemaCamera(${components[0][1]})}`);
  const body = source.slice(0, found.at) + tag + source.slice(found.at + found.tag.length);
  return body.includes("withKinemaCamera }") ? body : `import { withKinemaCamera } from "${importPath}"; ${MARK}\n${body}`;
}
/** `source` with every wrap and its import taken out again. */
export const unwrapCompositions = (source: string) => source
  .split("\n").filter(line => !(line.includes("withKinemaCamera }") && line.trimEnd().endsWith(MARK))).join("\n")
  .replace(/withKinemaCamera\(([A-Za-z_$][\w$.]*)\)/g, "$1");

function switchOnRemotion(folder: string, composition: string): boolean {
  for (const file of sourcesOf(join(folder, "src"))) {
    const source = readFileSync(file, "utf8");
    if (!source.includes("<Composition")) continue;
    let path = relative(dirname(file), join(folder, "kinema", "KinemaCamera")).split(sep).join("/");
    if (!path.startsWith(".")) path = `./${path}`;
    const next = wrapComposition(source, composition, path);
    if (next === null) continue;
    if (next !== source) writeFileSync(file, next);
    return true;
  }
  return false;
}
const remotionIsOn = (folder: string) => sourcesOf(join(folder, "src")).some(f => readFileSync(f, "utf8").includes("withKinemaCamera("));

async function writeRemotionCamera(dir: string, ir: unknown, layers: Layer[], things: Thing[]): Promise<void> {
  writeFileSync(join(dir, "kinema-runtime.js"), await bundleRemotionRuntime());
  writeFileSync(join(dir, "KinemaCamera.js"),
    "// Camera moves for this video, made with Kinema. The moves are in camera.kinema.\n" +
    `import { makeWrapper } from "./kinema-runtime.js";\nexport const withKinemaCamera = makeWrapper(${JSON.stringify(ir)}, ${JSON.stringify({ layers, things })});\n`);
  writeFileSync(join(dir, "KinemaCamera.d.ts"), 'import type { ComponentType } from "react";\nexport declare function withKinemaCamera<P extends object>(video: ComponentType<P>): ComponentType<P>;\n');
}

export async function saveCamera(folder: string, camera: CameraFile): Promise<SaveResult> {
  const result = compile(camera.script);
  if (!result.ok) return { ok: false, diagnostics: result.diagnostics };
  // Only the parts the script really moves are kept.
  const used = new Set(result.ir!.scenes.flatMap(s => Object.keys(s.objects ?? {})));
  const things = (camera.things ?? []).filter(t => used.has(t.name));
  const dir = join(folder, "kinema");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "camera.kinema"), camera.script);
  writeFileSync(join(dir, "camera.json"), JSON.stringify({ version: 1, composition: camera.composition, build: camera.build, spots: camera.spots, layers: camera.layers, things }, null, 2) + "\n");
  if (kindOf(folder) === "remotion") {
    await writeRemotionCamera(dir, result.ir!, camera.layers, things);
    const switchedOn = camera.composition ? switchOnRemotion(folder, camera.composition) : false;
    return { ok: true, files: ["kinema/camera.kinema", "kinema/camera.json", "kinema/KinemaCamera.js", "kinema/KinemaCamera.d.ts", "kinema/kinema-runtime.js"], switchedOn };
  }
  const runtime = await bundleRuntime();
  writeFileSync(join(dir, "camera.js"),
    "// Camera moves for this video, made with Kinema. The moves are in camera.kinema.\n" +
    "// To take them out, delete the <script ... data-kinema> line from index.html.\n" +
    `${runtime}\nKinemaHtml.attach(${JSON.stringify(result.ir)}, ${JSON.stringify({ layers: camera.layers, things })});\n`);
  const index = join(folder, "index.html");
  writeFileSync(index, withCamera(readFileSync(index, "utf8")));
  return { ok: true, files: ["kinema/camera.kinema", "kinema/camera.json", "kinema/camera.js", "index.html"], switchedOn: true };
}

// ---- 3D scenes: a copy of the scene file with the camera in it ----------------

export interface SceneCamera { build: unknown; spots: unknown[]; script: string; scale: number; things: Record<string, number>; aspectRatio?: number; /** What the scene's own animations do. */ motion?: OwnMotion; /** Things that face the way they go. */ facing?: Facing }
const COPY = ".with-camera";
/** The files a scene's camera is kept in: the script, the builder's notes, and the copy of the scene. */
export function sceneFiles(file: string): { script: string; notes: string; copy: string } {
  const ext = extname(file), name = basename(file, ext), dir = dirname(file);
  return { script: join(dir, "kinema", `${name}.kinema`), notes: join(dir, "kinema", `${name}.json`), copy: join(dir, `${name}${COPY}${ext}`) };
}
export function saveScene(file: string, camera: SceneCamera): SaveResult {
  const result = compile(camera.script);
  if (!result.ok) return { ok: false, diagnostics: result.diagnostics };
  // Only objects the script really moves need a node; the rest of the list is ignored.
  const used = new Set(result.ir!.scenes.flatMap(s => Object.keys(s.objects ?? {})));
  const things = Object.fromEntries(Object.entries(camera.things).filter(([name]) => used.has(name)));
  const copy = addKinema(readScene(readFileSync(file)), bake(result.ir!, { fps: 30 }), {
    scale: camera.scale, things, aspectRatio: camera.aspectRatio, motion: camera.motion, facing: camera.facing, read: uri => readFileSync(join(dirname(file), decodeURIComponent(uri))),
  });
  const files = sceneFiles(file);
  mkdirSync(dirname(files.script), { recursive: true });
  writeFileSync(files.script, camera.script);
  writeFileSync(files.notes, JSON.stringify({ version: 1, build: camera.build, spots: camera.spots, scale: camera.scale, motion: camera.motion, facing: camera.facing }, null, 2) + "\n");
  writeFileSync(files.copy, writeScene(copy));
  const dir = dirname(file);
  return { ok: true, files: [files.script, files.notes, files.copy].map(f => relative(dir, f).split(sep).join("/")), switchedOn: true };
}

// ---- cutout worlds: drawings that stand in space --------------------------------

export interface CutoutCamera { world: CutoutWorld; build: unknown; spots: unknown[]; script: string }
const CUTOUT_TAG = "data-kinema-cutout";
/** The world's page. It follows the HyperFrames convention, so it renders like any HyperFrames video. */
const cutoutPage = () => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>A cutout world, filmed with Kinema</title>
  <style>html, body { margin: 0; background: #000; } #world { position: relative; overflow: hidden; }</style>
</head>
<body>
  <div id="world" data-composition-id="world" data-start="0" data-width="" data-height="" data-duration="" style="">
    <!-- The world is drawn here. You can add your own titles and sound below; Kinema leaves them alone. -->
  </div>
  <script src="kinema/cutout.js" ${CUTOUT_TAG}></script>
</body>
</html>
`;
/** The page with the world's size and length in it, and everything else as it was. */
function fitPage(html: string, { width, height }: CutoutWorld, duration: number): string {
  const values: Record<string, string> = { "data-width": String(width), "data-height": String(height), "data-duration": String(duration), style: `width:${width}px;height:${height}px` };
  return html.replace(/<div id="world"[^>]*>/, tag => Object.entries(values).reduce((t, [name, value]) => t.replace(new RegExp(` ${name}="[^"]*"`), ` ${name}="${value}"`), tag));
}

export async function saveCutout(folder: string, camera: CutoutCamera): Promise<SaveResult | { ok: false; message: string }> {
  const { world } = camera, files = artIn(folder), drawings = drawingsOf(files);
  const problems = problemsOf(world, drawings);
  if (problems.length) return { ok: false, message: problems.join(" ") };
  const result = compile(camera.script);
  if (!result.ok) return { ok: false, diagnostics: result.diagnostics };
  const index = join(folder, "index.html"), page = existsSync(index) ? readFileSync(index, "utf8") : cutoutPage();
  if (!page.includes(CUTOUT_TAG)) return { ok: false, message: "This folder already has an index.html of its own, and Kinema does not write over it. Put the art folder in a new folder and open that." };
  // Only the drawings that are used go into the video.
  const used = new Set(world.pieces.flatMap(p => [...Object.values(drawings[p.drawing].views), ...Object.values(drawings[p.drawing].night)]));
  const art = Object.fromEntries([...used].map(f => [f, `data:${TYPES[extname(f).toLowerCase()]};base64,${readFileSync(join(folder, "art", f)).toString("base64")}`]));
  const dir = join(folder, "kinema");
  const script = "// A cutout world and its camera moves, made with Kinema. The moves are in camera.kinema, the world in ../world.json.\n" +
    `${await bundleCutout()}\nKinemaCutout.play(${JSON.stringify(world)}, ${JSON.stringify(result.ir)}, ${JSON.stringify(art)});\n`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(folder, "world.json"), JSON.stringify(world, null, 2) + "\n");
  writeFileSync(join(dir, "camera.kinema"), camera.script);
  writeFileSync(join(dir, "camera.json"), JSON.stringify({ version: 1, build: camera.build, spots: camera.spots }, null, 2) + "\n");
  writeFileSync(join(dir, "cutout.js"), script);
  writeFileSync(index, fitPage(page, world, result.ir!.duration));
  return { ok: true, files: ["world.json", "kinema/camera.kinema", "kinema/camera.json", "kinema/cutout.js", "index.html"], switchedOn: true };
}

/** Puts a new drawing in the art folder. It never replaces one. */
function addArt(folder: string, name: string, data: string): { ok: boolean; message?: string } {
  if (!/^[\w][\w -]*\.(svg|png|jpe?g|webp)$/i.test(name)) return { ok: false, message: `${name}: use a picture (svg, png, jpg or webp) with letters, digits, spaces and dashes in its name.` };
  const file = join(folder, "art", name);
  if (existsSync(file)) return { ok: false, message: `There already is a drawing called ${name}. Give the new one another name.` };
  mkdirSync(join(folder, "art"), { recursive: true });
  writeFileSync(file, Buffer.from(data, "base64"));
  return { ok: true };
}

/** Takes the camera out of the video. The files in kinema/ stay, so it can be put back. */
export function removeCamera(folder: string): void {
  if (kindOf(folder) === "remotion") {
    for (const file of sourcesOf(join(folder, "src"))) {
      const source = readFileSync(file, "utf8"), next = unwrapCompositions(source);
      if (next !== source) writeFileSync(file, next);
    }
    return;
  }
  const index = join(folder, "index.html");
  writeFileSync(index, withoutCamera(readFileSync(index, "utf8")));
}

export const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf",
  ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".bin": "application/octet-stream", ".ktx2": "image/ktx2",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".ogg": "audio/ogg",
};

/** A file under `base`, or null when the path leaves it or is not a file. */
function inside(base: string, path: string): string | null {
  const full = normalize(join(base, decodeURIComponent(path)));
  if (full !== base && !full.startsWith(base + sep)) return null;
  return existsSync(full) && statSync(full).isFile() ? full : null;
}

function sendFile(req: IncomingMessage, res: ServerResponse, file: string, transform?: (text: string) => string): void {
  const type = TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
  if (transform) { res.writeHead(200, { "content-type": type, "cache-control": "no-store" }).end(transform(readFileSync(file, "utf8"))); return; }
  const size = statSync(file).size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (range && (range[1] || range[2])) {
    // Video and audio players ask for parts of a file.
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    if (start > end || start >= size) { res.writeHead(416, { "content-range": `bytes */${size}` }).end(); return; }
    res.writeHead(206, { "content-type": type, "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1, "cache-control": "no-store" });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { "content-type": type, "accept-ranges": "bytes", "content-length": size, "cache-control": "no-store" });
  createReadStream(file).pipe(res);
}

const readBody = (req: IncomingMessage) => new Promise<string>((done, fail) => {
  let body = "";
  req.setEncoding("utf8");
  req.on("data", chunk => { body += chunk; if (body.length > 20_000_000) { fail(new Error("too large")); req.destroy(); } });
  req.on("end", () => done(body));
  req.on("error", fail);
});

// ---- Remotion: a page the studio can step through ----------------------------

/**
 * Runs inside the bundled Remotion page. It starts the video the way Remotion's own renderer
 * does (this is not a public interface: it changed between Remotion versions, so the bundle's version decides) and then
 * offers what the studio expects of any video: a root element with data-composition-id, width,
 * height and duration, and a clock in window.__timelines.
 */
const REMOTION_SHIM = `(() => {
  const say = (message) => { window.__kinemaError = message; };
  const until = (test) => new Promise((done, fail) => { let n = 0; const id = setInterval(() => { if (test()) { clearInterval(id); done(); } else if (++n > 600) { clearInterval(id); fail(new Error("the video did not start")); } }, 50); });
  addEventListener("load", async () => {
    try {
      // The way Remotion's renderer talks to this page changed over time. Remotion 3 has no bundle modes.
      // Remotion numbers the later changes ("site version"; early Remotion 4 does not say): from 13 on, a
      // frame is set with one object; before that, with a frame number and the composition's name.
      const site = Number(window.siteVersion);
      await until(() => typeof window.getStaticCompositions === "function");
      if (typeof window.remotion_setBundleMode !== "function") return say("This video uses Remotion 3 or older. The Kinema studio needs Remotion 4.");
      window.remotion_setBundleMode({ type: "evaluation" });
      await until(() => window.remotion_renderReady === true);
      const all = await window.getStaticCompositions();
      const wanted = new URLSearchParams(location.search).get("composition");
      const c = all.find(x => x.id === wanted) || all[0];
      if (!c) return say("This Remotion project has no composition.");
      // Remotion 4.0.0 took the props as they are; later versions take them serialized. Each reads only its own.
      window.remotion_setBundleMode({ type: "composition", compositionName: c.id, props: c.props, serializedResolvedPropsWithSchema: c.serializedResolvedPropsWithCustomSchema,
        compositionDurationInFrames: c.durationInFrames, compositionFps: c.fps, compositionHeight: c.height, compositionWidth: c.width,
        compositionDefaultCodec: c.defaultCodec, compositionDefaultOutName: c.defaultOutName, compositionDefaultVideoImageFormat: c.defaultVideoImageFormat,
        compositionDefaultPixelFormat: c.defaultPixelFormat, compositionDefaultProResProfile: c.defaultProResProfile, compositionDefaultSampleRate: c.defaultSampleRate });
      const canvas = () => document.getElementById("remotion-canvas");
      await until(() => canvas() && canvas().firstElementChild && canvas().firstElementChild.firstElementChild);
      let now = 0;
      // Sound. A Remotion page that is being rendered does not play audio: each frame it lists the sounds
      // that frame needs (for the renderer to mix later). The studio plays that list itself, with one
      // <audio> element per sound, kept in step with the frame being shown.
      const players = new Map();
      window.__kinemaPlayers = players;  // so a check can see what is playing
      let sounding = false;
      const quiet = () => { for (const a of players.values()) a.pause(); };
      const hear = () => {
        const wanted = typeof window.remotion_collectAssets === "function" ? window.remotion_collectAssets() : [];
        const live = new Set();
        for (const asset of wanted) {
          if ((asset.type !== "audio" && asset.type !== "video") || !asset.src || !(asset.volume > 0)) continue;
          live.add(asset.id);
          let a = players.get(asset.id);
          if (!a) { a = new Audio(asset.src); a.preload = "auto"; players.set(asset.id, a); }
          const at = Math.max(0, (asset.mediaFrame === undefined ? 0 : asset.mediaFrame) / c.fps);
          a.volume = Math.min(1, asset.volume);
          a.playbackRate = asset.playbackRate || 1;
          if (a.paused) { a.currentTime = at; a.play().catch(() => {}); }
          else if (Math.abs(a.currentTime - at) > 0.12) a.currentTime = at;
        }
        for (const [id, a] of players) if (!live.has(id)) a.pause();
      };
      let shown = -1;
      const show = (t) => {
        now = t;
        const frame = Math.max(0, Math.min(c.durationInFrames - 1, Math.round(t * c.fps)));
        // The list is only written afresh when the frame changes, so it is read once per frame. What the
        // frame before this one asked for is known by now; one frame late is not heard.
        if (sounding && frame !== shown) hear();
        shown = frame;
        if (site >= 13) window.remotion_setFrame({ frame, videoEnabled: true, audioEnabled: sounding, attempt: 1 });
        else window.remotion_setFrame(frame, c.id, 1);
      };
      show(0);
      const root = canvas().firstElementChild;
      document.body.style.margin = "0";
      canvas().style.overflow = "hidden";
      window.__kinema = { host: root.firstElementChild, compositions: all.map(x => x.id), composition: c.id,
        sound: (on) => { if (on === sounding) return; sounding = on; if (!on) { quiet(); if (typeof window.remotion_collectAssets === "function") window.remotion_collectAssets(); } } };
      window.__timelines = { [c.id]: { time: (t) => { if (t !== undefined) show(t); return now; }, duration: () => c.durationInFrames / c.fps, pause() {}, eventCallback() { return null; } } };
      Object.assign(root.dataset, { width: c.width, height: c.height, duration: c.durationInFrames / c.fps, compositionId: c.id });
    } catch (error) { say("The Kinema studio could not start this video with its Remotion " + (window.remotion_version || "(site version " + window.siteVersion + ")") + ": " + String(error && error.message || error)); }
  });
})();`;
const REMOTION_HEAD = `<script>window.__kinemaStudio = true; window.remotion_inputProps = "{}"; window.remotion_envVariables = "{}"; window.remotion_initialFrame = 0; window.remotion_attempt = 1; window.remotion_logLevel = "info"; window.remotion_puppeteerTimeout = 30000; window.remotion_isMainTab = true; window.remotion_audioEnabled = true; window.remotion_videoEnabled = true;</script><script>${REMOTION_SHIM}</script>`;

/** Bundles a Remotion project with the project's own copy of Remotion. Returns the folder of the built page. */
async function bundleRemotion(folder: string): Promise<string> {
  const entry = ["index.ts", "index.tsx", "index.js", "index.jsx"].map(f => join(folder, "src", f)).find(existsSync);
  if (!entry) throw new Error(`No src/index.ts (or .tsx, .js, .jsx) in ${folder}: that is where a Remotion project starts.`);
  let bundler: { bundle(options: { entryPoint: string; outDir: string; publicPath: string }): Promise<string> };
  try { bundler = createRequire(join(folder, "package.json"))("@remotion/bundler"); }
  catch { throw new Error(`This Remotion project has no @remotion/bundler installed. Run "npm install" in ${folder} first (it comes with @remotion/cli).`); }
  // The project is built with its saved camera in it, so write that afresh from the saved script first:
  // files from an older Kinema must not stop the video from opening.
  const dir = join(folder, "kinema");
  if (existsSync(join(dir, "camera.kinema")) && existsSync(join(dir, "camera.json"))) {
    const result = compile(readFileSync(join(dir, "camera.kinema"), "utf8"));
    const notes = JSON.parse(readFileSync(join(dir, "camera.json"), "utf8"));
    if (result.ok) await writeRemotionCamera(dir, result.ir, notes.layers ?? [], notes.things ?? []);
  }
  // The studio serves the built page under /video/. Older Remotion 4 builds ask for their files from the root otherwise.
  return bundler.bundle({ entryPoint: entry, outDir: mkdtempSync(join(tmpdir(), "kinema-remotion-")), publicPath: "/video/" });
}

export interface StudioOptions {
  /** The video's folder: it holds index.html, or it is a Remotion project, or it has drawings in a folder called art. Or a 3D scene file, .glb or .gltf. */
  folder: string;
  /** 0 picks a free port. */
  port?: number;
  /** Folder with the built studio page. Default: the playground's build in this repository. */
  ui?: string;
}
export interface Studio { url: string; close(): Promise<void> }

export async function startStudio(options: StudioOptions): Promise<Studio> {
  const target = resolve(options.folder);
  const kind = kindOf(target);
  if (!kind) throw new Error(`No index.html in ${target}, and it is not a Remotion project, a 3D scene or a cutout world. Give the folder of an HTML video or of a Remotion project, a folder with your drawings in a folder called art, or a .glb or .gltf file.`);
  if (kind === "scene" && basename(target).includes(`${COPY}.`)) throw new Error("This file is a copy that Kinema saved, with the camera already in it. Open the original scene file instead.");
  // A scene is one file; what is served is the folder it is in, so a .gltf finds its pictures.
  const folder = kind === "scene" ? dirname(target) : target;
  const pages = [new URL("./studio/", import.meta.url), new URL("../../../apps/playground/dist/", import.meta.url)].map(u => fileURLToPath(u));
  const ui = resolve(options.ui ?? pages.find(p => existsSync(join(p, "cutout.html"))) ?? pages[1]);
  const page = kind === "scene" ? "scene.html" : kind === "cutout" ? "cutout.html" : "studio.html";
  if (!existsSync(join(ui, page))) throw new Error(`The studio page is not built yet (${ui}). Run: npm run playground:build`);
  // For Remotion the video is the page Remotion builds from the project; for HTML it is the folder itself.
  const video = kind === "remotion" ? await bundleRemotion(folder) : folder;
  const videoPage = (html: string) => kind === "remotion" ? html.replace("<body>", `<body>${REMOTION_HEAD}`) : withoutCamera(html);
  const json = (res: ServerResponse, status: number, value: unknown) => res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(value));

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      // Only this computer's own pages may change files.
      if (req.method === "POST" && new URL(req.headers.origin ?? "http://x").host !== req.headers.host) return json(res, 403, { ok: false });
      if (kind === "scene") {
        const files = sceneFiles(target);
        if (req.method === "GET" && path === "/api/project") return json(res, 200, { name: basename(target), kind, saved: existsSync(files.notes) ? JSON.parse(readFileSync(files.notes, "utf8")) : null, copy: basename(files.copy) });
        if (req.method === "POST" && path === "/api/save") return json(res, 200, saveScene(target, JSON.parse(await readBody(req))));
        if (req.method === "POST") return json(res, 404, { ok: false });
      }
      if (kind === "cutout") {
        const read = (file: string) => existsSync(join(folder, file)) ? JSON.parse(readFileSync(join(folder, file), "utf8")) : null;
        if (req.method === "GET" && path === "/api/project") {
          const world = read("world.json") ?? emptyWorld(), files = artIn(folder);
          return json(res, 200, { name: basename(folder), kind, world, files, problems: problemsOf(world, drawingsOf(files)), saved: read("kinema/camera.json") });
        }
        if (req.method === "POST" && path === "/api/save") return json(res, 200, await saveCutout(folder, JSON.parse(await readBody(req))));
        if (req.method === "POST" && path === "/api/art") { const { name, data } = JSON.parse(await readBody(req)); return json(res, 200, addArt(folder, String(name), String(data))); }
        if (req.method === "POST") return json(res, 404, { ok: false });
      }
      if (req.method === "GET" && path === "/api/project") {
        const savedFile = join(folder, "kinema", "camera.json");
        return json(res, 200, {
          name: basename(folder), kind, saved: existsSync(savedFile) ? JSON.parse(readFileSync(savedFile, "utf8")) : null,
          inVideo: kind === "remotion" ? remotionIsOn(folder) : withoutCamera(readFileSync(join(folder, "index.html"), "utf8")) !== readFileSync(join(folder, "index.html"), "utf8"),
        });
      }
      if (req.method === "POST" && path === "/api/save") return json(res, 200, await saveCamera(folder, JSON.parse(await readBody(req))));
      if (req.method === "POST" && path === "/api/remove") { removeCamera(folder); return json(res, 200, { ok: true }); }
      if (req.method === "GET" && path === "/kinema-html.js") return res.writeHead(200, { "content-type": TYPES[".js"], "cache-control": "no-store" }).end(await bundleRuntime());
      if (req.method === "GET" && path.startsWith("/video/")) {
        const file = inside(video, path.slice("/video/".length) || "index.html");
        if (!file) return json(res, 404, { ok: false });
        return sendFile(req, res, file, file === join(video, "index.html") ? videoPage : undefined);
      }
      if (req.method === "GET") {
        const file = inside(ui, path === "/" ? page : path.slice(1));
        if (file) return sendFile(req, res, file);
      }
      json(res, 404, { ok: false });
    } catch (error) {
      json(res, 500, { ok: false, message: error instanceof Error ? error.message : String(error) });
    }
  });
  await new Promise<void>((done, fail) => { server.once("error", fail); server.listen(options.port ?? 4747, "127.0.0.1", done); });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : options.port;
  return { url: `http://127.0.0.1:${port}/`, close: () => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }) };
}
