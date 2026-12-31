// Kinema playground: a small page that exercises the compiler and the
// Three.js player, using the draft Kinema 1.0 language (every v0.1 script is
// also a 1.0 script). The world below is the playground's own; the player
// writes only to the camera and to the subjects a script declares by name.

import * as THREE from "three";
import { compileV1 } from "@kinema/compiler";
import type { IR, IRV1, IRScene } from "@kinema/compiler";
import type { Diagnostic } from "@kinema/parser";
import { KinemaPlayerV1, createSamplerV1 } from "@kinema/runtime-three";
import type { Clock, PlayerV1, Sampler, SamplerV1 } from "@kinema/runtime-three";
import { Synth, setMuted } from "./sounds.js";
import { PRESETS } from "./presets.js";
import type { Preset } from "./presets.js";
import { describeLimits, moveAt, rollOf } from "./limits.js";
import { mountBuilder } from "./builder-ui.js";

const FIXED_STEP = 1 / 60;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  preset: $<HTMLSelectElement>("preset"), source: $<HTMLTextAreaElement>("source"),
  compile: $<HTMLUListElement>("compile"), canvas: $<HTMLCanvasElement>("view"),
  play: $<HTMLButtonElement>("play"), step: $<HTMLButtonElement>("step"),
  scrub: $<HTMLInputElement>("scrub"), time: $<HTMLOutputElement>("time"), state: $<HTMLOutputElement>("state"),
  loop: $<HTMLInputElement>("loop"), fixed: $<HTMLInputElement>("fixed"),
  dispose: $<HTMLButtonElement>("dispose"), recreate: $<HTMLButtonElement>("recreate"),
  position: $("r-position"), target: $("r-target"), fov: $("r-fov"), roll: $("r-roll"), move: $("r-move"),
  notices: $<HTMLUListElement>("notices"),
  fade: $<HTMLImageElement>("fade"), mute: $<HTMLInputElement>("mute"), signal: $<HTMLButtonElement>("signal"),
  scene: $("r-scene"), subjects: $<HTMLTableSectionElement>("subjects"), events: $<HTMLUListElement>("events"),
};

// ---- world: owned by the playground, never by the player --------------------

const renderer = new THREE.WebGLRenderer({ canvas: ui.canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0e1014);
const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 200);

// Lights a script can direct: "fill", "key" and "spot".
const fill = new THREE.HemisphereLight(0xdfe8ff, 0x30281c, 1.1);
fill.name = "fill";
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.name = "key";
sun.position.set(6, 12, 4);
const spot = new THREE.SpotLight(0xffe2b0, 90, 30, Math.PI / 7, 0.4);
spot.name = "spot";
spot.position.set(0, 7, 3);
spot.target.position.set(0, 1.4, 0);
scene.add(fill, sun, spot, spot.target);
const grid = new THREE.GridHelper(40, 40, 0x4a5060, 0x2a2e38);
scene.add(grid);
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(40, 40),
  new THREE.MeshStandardMaterial({ color: 0x1b1e25, roughness: 1 }),
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.01;
scene.add(floor);
// A plinth and a deliberately asymmetric statue, so orientation is readable.
const stone = new THREE.MeshStandardMaterial({ color: 0xc9c2b2, roughness: 0.8 });
const accent = new THREE.MeshStandardMaterial({ color: 0xd9643a, roughness: 0.6 });
const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 1.2), stone);
plinth.position.set(0, 0.3, 0);
const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 1.6, 20), stone);
body.position.set(0, 1.4, 0);
const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), stone);
head.position.set(0, 2.5, 0);
const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.14, 0.14), accent);
arm.position.set(0.6, 1.9, 0);
// Objects a script can direct: "statue", "crate", "orb" and "door".
const statue = new THREE.Group();
statue.name = "statue";
statue.add(plinth, body, head, arm);
const crate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.9 }));
crate.name = "crate";
crate.position.set(2.5, 0.4, 2);
const orb = new THREE.Mesh(new THREE.SphereGeometry(0.35, 24, 16), new THREE.MeshStandardMaterial({ color: 0x7fd6ff, emissive: 0x2a6f99, roughness: 0.3 }));
orb.name = "orb";
orb.position.set(-2.5, 1, 2);
const door = new THREE.Mesh(new THREE.BoxGeometry(1.6, 3, 0.12), new THREE.MeshStandardMaterial({ color: 0x3f5f8f, roughness: 0.7 }));
door.name = "door";
door.position.set(-4, 1.5, 5);
scene.add(statue, crate, orb, door);
// Sounds a script can direct, synthesised so the playground needs no audio files.
const sounds = { hum: new Synth("hum"), chime: new Synth("chime"), theme: new Synth("theme") };
const WORLD_NAMES = "objects statue, crate, orb, door; lights key, fill, spot; sounds hum, chime, theme";
const columnGeometry = new THREE.CylinderGeometry(0.3, 0.3, 5, 16);
const columnColors = [0x5b8def, 0x58b37a, 0xe3b341, 0xb06ad9];
[[-7, -7], [7, -7], [7, 7], [-7, 7]].forEach(([x, z], i) => {
  const column = new THREE.Mesh(columnGeometry, new THREE.MeshStandardMaterial({ color: columnColors[i], roughness: 0.7 }));
  column.position.set(x, 2.5, z);
  scene.add(column);
});
// Anchor markers: rebuilt whenever a script compiles.
const markers = new THREE.Group();
scene.add(markers);
const markerGeometry = new THREE.OctahedronGeometry(0.12);
const markerMaterial = new THREE.MeshBasicMaterial({ color: 0xffd166 });
const overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xff5d8f });

function showAnchors(anchors: IRScene["anchors"], overrides: Preset["anchors"]): void {
  markers.clear();
  for (const [name, at] of Object.entries(anchors)) {
    const overridden = overrides?.[name];
    const marker = new THREE.Mesh(markerGeometry, overridden ? overrideMaterial : markerMaterial);
    marker.position.fromArray(overridden ?? at);
    markers.add(marker);
  }
}

// ---- clocks -----------------------------------------------------------------

/** Wall clock: playback follows real time. */
const realClock: Clock = {
  now: () => performance.now(),
  requestFrame: cb => requestAnimationFrame(cb),
  cancelFrame: handle => cancelAnimationFrame(handle as number),
};

/** Fixed-step clock: every frame advances exactly 1/60 s, whatever the frame rate. */
function fixedClock(): Clock {
  let now = 0;
  return {
    now: () => now,
    requestFrame: cb => requestAnimationFrame(() => { now += FIXED_STEP * 1000; cb(); }),
    cancelFrame: handle => cancelAnimationFrame(handle as number),
  };
}

// ---- player lifecycle -------------------------------------------------------

let preset: Preset = PRESETS[0];
let overrides: Preset["anchors"];
let ir: IRV1 | null = null;
let sampler: SamplerV1 | null = null;
let player: PlayerV1 | null = null;
let disposed = false;
let shownScene = -1;
/** For each scene that opens with a fade: a picture of the previous scene's last frame. */
let fadeFrames: (string | null)[] = [];
let events: string[] = [];

function listItem(cls: string, html: string): HTMLLIElement {
  const li = document.createElement("li");
  li.className = cls;
  li.innerHTML = html;
  return li;
}
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

function showDiagnostics(ok: boolean, diagnostics: Diagnostic[]): void {
  const items = diagnostics.map(d => listItem(d.severity,
    `<code>${d.line}:${d.column} ${esc(d.code)}</code> ${esc(d.message)}` +
    (d.suggestedFix && d.suggestedFix !== d.message ? `<small>Fix: ${esc(d.suggestedFix)}</small>` : "")));
  if (ok && ir) {
    const count = (key: "objects" | "lights" | "sounds") => new Set(ir!.scenes.flatMap(s => Object.keys(s[key] ?? {}))).size;
    const parts = [
      ir.scenes.length > 1 ? `${ir.scenes.length} scenes` : "",
      (n => `${n} camera move${n === 1 ? "" : "s"}`)(ir.scenes.reduce((n, s) => n + s.camera.moves.length, 0)),
      ...(["objects", "lights", "sounds"] as const).map(k => (count(k) ? `${count(k)} ${count(k) === 1 ? k.slice(0, -1) : k}` : "")),
      `${ir.duration}s`,
      ir.scenes.some(s => s.constraints?.noCuts) ? "no cuts" : "",
    ].filter(Boolean);
    items.unshift(listItem("ok", `Compiled: ${parts.join(", ")}`));
  } else {
    items.push(listItem("info", player ? "Showing the last script that compiled." : "Nothing to play yet."));
  }
  ui.compile.replaceChildren(...items);
}

function disposePlayer(): void {
  player?.dispose();
  player = null;
}

function createPlayer(): void {
  if (!ir) return;
  const keepTime = player?.time ?? 0;
  disposePlayer();
  const created = player = KinemaPlayerV1.create({
    script: ir,
    world: { scene, camera, sounds },
    anchors: overrides,
    clock: ui.fixed.checked ? fixedClock() : realClock,
  });
  // Photograph the frame each fade starts from, before anything is playing.
  resize();
  fadeFrames = ir.scenes.map((s, i) => {
    if (i === 0 || s.transition.type !== "fade") return null;
    created.seek(Math.max(0, s.start - 1e-4));
    renderer.render(scene, camera);
    return ui.canvas.toDataURL("image/jpeg", 0.85);
  });
  events = [];
  const log = (text: string, at = created.time) => { events = [...events.slice(-5), `${at.toFixed(3)}s  ${text}`]; };
  created.on("cue", c => log(`cue ${c.name}`, c.time));
  created.on("wait", w => log(`waiting for ${w.name}`, w.time));
  created.on("scene", s => log(`scene "${s.name}"`));
  created.on("end", () => log("end"));
  created.loop(ui.loop.checked);
  created.seek(Math.min(keepTime, created.duration));
  disposed = false;
  shownScene = -1;
  ui.scrub.max = String(created.duration);
}

/** The current scene's camera lane, in the shape the v0.1 read-outs expect. */
function cameraView(index: number): { ir: IR; sampler: Sampler } {
  const s = ir!.scenes[index];
  const last = index === ir!.scenes.length - 1;
  return {
    ir: { language: "kinema", spec: "0.1.0", scene: s.name, anchors: s.anchors, camera: s.camera, duration: s.duration },
    sampler: {
      duration: s.duration,
      sampleAt: t => sampler!.sampleAt(last ? s.start + t : Math.min(s.start + t, s.end - 1e-9)).camera,
    },
  };
}

function load(source: string, resetTime: boolean): void {
  const result = compileV1(source);
  if (result.ok) {
    ir = result.ir!;
    sampler = createSamplerV1(ir, { anchors: overrides });
    if (resetTime) disposePlayer();
    createPlayer();
  }
  showDiagnostics(result.ok, result.diagnostics);
}

// ---- controls ---------------------------------------------------------------

for (const p of PRESETS) ui.preset.add(new Option(p.label, p.id));

function selectPreset(id: string): void {
  preset = PRESETS.find(p => p.id === id) ?? PRESETS[0];
  overrides = preset.anchors;
  ui.preset.value = preset.id;
  ui.source.value = preset.source;
  load(preset.source, true);
}

ui.preset.addEventListener("change", () => selectPreset(ui.preset.value));

// ---- two ways to make a scene: build it with buttons, or write the script ----

const modes = { build: $<HTMLButtonElement>("mode-build"), write: $<HTMLButtonElement>("mode-write") };
const builderRoot = $<HTMLDivElement>("builder");
const scriptBox = $<HTMLDetailsElement>("scriptbox");
/** What the person last had in "Write it myself", so switching back and forth loses nothing. */
let written: string | null = null;
function setMode(build: boolean): void {
  modes.build.setAttribute("aria-pressed", String(build));
  modes.write.setAttribute("aria-pressed", String(!build));
  builderRoot.hidden = !build;
  // While building, the technical read-outs stay out of the way.
  document.body.classList.toggle("building", build);
  $("preset-label").hidden = build;
  ui.source.readOnly = build;
  scriptBox.querySelector("summary")!.textContent = build ? "Show the script this makes" : "The script";
  if (!build) scriptBox.open = true;
}
const builder = mountBuilder(builderRoot, {
  show(script, playFrom) {
    overrides = undefined;
    ui.source.value = script;
    load(script, true);
    if (playFrom !== null && player) { player.seek(playFrom); player.play(); }
  },
});
modes.build.addEventListener("click", () => {
  if (!builderRoot.hidden) return;
  written = ui.source.value;
  setMode(true);
  overrides = undefined;
  ui.source.value = builder.script();
  load(ui.source.value, true);
});
modes.write.addEventListener("click", () => {
  if (builderRoot.hidden) return;
  setMode(false);
  // First visit: start from the script the buttons made, so it can be edited by hand.
  if (written !== null) { ui.source.value = written; load(written, true); }
});

let debounce = 0;
ui.source.addEventListener("input", () => {
  clearTimeout(debounce);
  debounce = window.setTimeout(() => load(ui.source.value, false), 200);
});

ui.play.addEventListener("click", () => {
  if (!player) return;
  if (player.playing) player.pause(); else player.play();
});
ui.step.addEventListener("click", () => {
  if (!player) return;
  player.pause();
  player.seek(player.time + FIXED_STEP);
});
ui.scrub.addEventListener("input", () => player?.seek(Number(ui.scrub.value)));
ui.loop.addEventListener("change", () => player?.loop(ui.loop.checked));
ui.fixed.addEventListener("change", () => {
  // The clock is fixed at creation, so switching modes rebuilds the player.
  const wasPlaying = player?.playing ?? false;
  createPlayer();
  if (wasPlaying) player?.play();
});
ui.dispose.addEventListener("click", () => { disposePlayer(); disposed = true; });
ui.signal.addEventListener("click", () => { if (player?.waitingFor) player.signal(player.waitingFor); });
ui.mute.addEventListener("change", () => setMuted(ui.mute.checked));
ui.recreate.addEventListener("click", () => createPlayer());

// ---- render loop and read-outs ----------------------------------------------

const up = new THREE.Vector3();
const vec = (v: readonly number[]) => v.map(n => (Math.abs(n) < 5e-4 ? 0 : n).toFixed(3).padStart(8)).join(" ");
let lastNotices = "";
let lastTable = "";

function resize(): void {
  const { clientWidth: w, clientHeight: h } = ui.canvas.parentElement!;
  if (ui.canvas.width !== Math.round(w * renderer.getPixelRatio()) || ui.canvas.height !== Math.round(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
}

function readout(): void {
  const live = player !== null;
  for (const el of [ui.play, ui.step, ui.scrub, ui.dispose]) (el as HTMLButtonElement).disabled = !live;
  ui.recreate.disabled = ir === null;
  const state = disposed ? "disposed" : player?.waitingFor ? "waiting" : player?.playing ? "playing" : "paused";
  ui.state.textContent = state;
  ui.state.dataset.state = state;
  ui.play.textContent = player?.playing ? "Pause" : "Play";

  ui.signal.hidden = !player?.waitingFor;
  if (player?.waitingFor) ui.signal.textContent = `Signal "${player.waitingFor}"`;
  if (!player || !ir || !sampler) {
    ui.time.textContent = "– / – s";
    ui.fade.hidden = true;
    return;
  }
  const t = player.time;
  if (document.activeElement !== ui.scrub || player.playing) ui.scrub.value = String(t);
  ui.time.textContent = `${t.toFixed(3)} / ${player.duration.toFixed(3)} s`;

  const now = player.current;
  const sample = now.camera;
  const view = cameraView(now.sceneIndex);
  if (now.sceneIndex !== shownScene) {
    shownScene = now.sceneIndex;
    showAnchors(ir.scenes[shownScene].anchors, overrides);
  }
  const picture = now.transition ? fadeFrames[now.sceneIndex] : null;
  ui.fade.hidden = !picture;
  if (picture) {
    if (ui.fade.dataset.scene !== String(now.sceneIndex)) { ui.fade.src = picture; ui.fade.dataset.scene = String(now.sceneIndex); }
    ui.fade.style.opacity = String(1 - now.transition!.progress);
  }
  ui.scene.textContent = ir.scenes.length > 1
    ? `${now.scene}  (${now.sceneIndex + 1} of ${ir.scenes.length}, ${now.sceneTime.toFixed(3)}s in)` : now.scene;
  const rows = [
    ...Object.entries(now.objects).map(([n, o]) => ["object", n, `${o.position ? vec(o.position) : "where the world has it"}  turned ${o.rotation.toFixed(1)}°  ${o.visible ? "visible" : "hidden"}`]),
    ...Object.entries(now.lights).map(([n, l]) => ["light", n, `${l.level.toFixed(1)}%`]),
    ...Object.entries(now.sounds).map(([n, x]) => ["sound", n, `${x.playing ? "playing" : "stopped"}  ${x.volume.toFixed(1)}%`]),
  ];
  const table = rows.map(r => r.join("|")).join("\n") + "\n" + events.join("\n");
  if (table !== lastTable) {
    lastTable = table;
    ui.subjects.replaceChildren(...rows.map(([kind, name, text]) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<th>${esc(kind)}</th><td>${esc(name)}</td><td>${esc(text)}</td>`;
      return tr;
    }));
    if (rows.length === 0) ui.subjects.innerHTML = `<tr><td colspan="3" class="muted">This scene declares no objects, lights or sounds. The world has ${esc(WORLD_NAMES)}.</td></tr>`;
    ui.events.replaceChildren(...events.map(e => listItem("info", esc(e))));
  }
  ui.position.textContent = vec(sample.position);
  ui.target.textContent = vec(sample.target);
  ui.fov.textContent = `${sample.fov.toFixed(2)}°`;
  up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  const roll = rollOf(sample, [up.x, up.y, up.z]);
  ui.roll.textContent = roll === null ? "undefined (view is vertical)" : `${roll.toFixed(2)}°`;
  // More than one camera move can run at once in 1.0 (a zoom alongside a move).
  const st = now.sceneTime;
  const active = view.ir.camera.moves.filter(m => st >= m.start && st < m.end);
  const shown = active.length ? active : [moveAt(view.ir, st)].filter(m => m !== null);
  ui.move.textContent = shown.length
    ? shown.map(m => `${m.id} ${m.type}${"ease" in m ? ` (${m.ease})` : ""}  ${m.start}s → ${m.end}s`).join("\n")
    : "–";

  const notices = describeLimits(view.ir, view.sampler, st, Object.keys(overrides ?? {}));
  if (player.unbound.length) {
    notices.push({ level: "warn", text: `This world has no ${player.unbound.join(", ")}. Those lines play without effect. The world has ${WORLD_NAMES}.` });
  }
  const key = JSON.stringify(notices);
  if (key !== lastNotices) {
    lastNotices = key;
    ui.notices.replaceChildren(...notices.map(n => listItem(n.level, esc(n.text))));
  }
}

let frame = 0;
function render(): void {
  frame = requestAnimationFrame(render);
  resize();
  readout();
  renderer.render(scene, camera);
}

// ---- cleanup ----------------------------------------------------------------

function teardown(): void {
  cancelAnimationFrame(frame);
  clearTimeout(debounce);
  disposePlayer();
  scene.traverse(object => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    for (const material of [mesh.material].flat()) material?.dispose();
  });
  renderer.dispose();
  for (const s of Object.values(sounds)) s.stop();
}
window.addEventListener("pagehide", teardown);
if (import.meta.hot) import.meta.hot.dispose(teardown);

// The page opens on the builder. A link that names an example (?preset=pan) opens that example's script instead.
const asked = new URLSearchParams(location.search).get("preset");
setMode(asked === null);
if (asked === null) { ui.source.value = builder.script(); load(ui.source.value, true); } else selectPreset(asked);
render();

// For manual poking from the console, and for automated checks.
Object.assign(window, { kinema: { get player() { return player; }, get ir() { return ir; }, camera, scene, renderer } });
