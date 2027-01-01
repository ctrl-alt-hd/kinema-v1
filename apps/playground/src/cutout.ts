// Kinema studio for a cutout world: a folder with drawings in art/. The world is on the right, seen
// through the Kinema camera, with a map under it to place the drawings; the builder is on the left.
// Served by `kinema studio <folder>` (adapters/html/src/studio.ts).

import { compile } from "@kinema/compiler";
import { LIGHTS, createShow, createStage, drawingsOf } from "@kinema/adapter-cutout";
import type { CutoutWorld, Piece, Show, Stands } from "@kinema/adapter-cutout";
import { emptyBuild } from "./builder.js";
import type { Build, Place, World } from "./builder.js";
import { mountBuilder } from "./builder-ui.js";
import { createMap } from "./cutout-map.js";
import { cutoutHomes, cutoutPlaces, cutoutThingPlace, cutoutThings, newPiece, usesPiece } from "./cutout-world.js";
import { createTransport } from "./transport.js";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const say = (id: string, text: string) => { $(id).textContent = text; };
const post = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const MOVES = ["push in", "pull out", "orbit", "loop", "pan", "tilt", "zoom", "fly to", "rise to", "descend to", "fall to", "slide", "shake", "cut",
  "move", "drop", "bounce", "wobble", "spin", "grow", "shrink", "show", "hide", "brighten", "dim", "hold"];
const STANDS: [Stands, string][] = [["turns", "Stands, and turns to the camera (a tree, a boat, a person)"], ["box", "A box with a roof (a house)"], ["wall", "Stands still (a wall, a fence)"], ["lies", "Lies on the ground (sand, a street)"]];
const SHAPES: [string, number, number][] = [["Wide", 1920, 1080], ["Tall, for a phone", 1080, 1920], ["Square", 1080, 1080]];

interface Project { name: string; world: CutoutWorld; files: string[]; problems: string[]; saved: { build: Build; spots: Place[] } | null }

async function start(): Promise<void> {
  const project: Project = await (await fetch("/api/project")).json();
  say("project", `Your world: ${project.name}`);
  if (project.problems.length) { say("hint", project.problems.join(" ")); return; }
  const address = (file: string) => `/video/art/${encodeURIComponent(file)}`;
  const art = Object.fromEntries(project.files.map(f => [f, address(f)]));
  const drawings = drawingsOf(project.files);
  let cutout = project.world;
  const stage = await createStage($<HTMLCanvasElement>("view"), cutout, art);

  // ---- the world, as the builder sees it ---------------------------------------
  const spots: Place[] = project.saved?.spots ?? [];
  const world: World = {
    places: [], things: [], hidden: [], lights: LIGHTS, sounds: [], moves: MOVES, start: { cameraAt: "front", lookAt: "middle" },
    thingPlace: (place, step, move) => cutoutThingPlace(cutout, place, step, move),
    defaults: { "fly to": { place: "corner" }, cut: { place: "leftside" }, "rise to": { place: "top" }, "descend to": { place: "lowfront" }, "fall to": { place: "lowfront" },
      orbit: { place: "middle" }, move: { place: "floorfront" }, drop: { place: "floor" }, grow: { percent: 150 }, shrink: { percent: 50 }, dim: { percent: 0, seconds: 3 }, brighten: { percent: 100, seconds: 3 } },
  };
  const readWorld = () => {
    world.places.splice(0, Infinity, ...cutoutPlaces(cutout), ...spots);
    world.things.splice(0, Infinity, ...cutoutThings(cutout));
    world.hidden!.splice(0, Infinity, ...cutoutHomes(cutout));
  };
  readWorld();

  // ---- drawing one moment --------------------------------------------------------
  let show: Show | null = null, path: (readonly number[])[] = [], selected: string | null = null;
  const clock = createTransport(1, now => {
    if (!show) return;
    show.at(now);
    const { camera } = show.sampleAt(now);
    map.camera(camera.position, camera.target, path);
  });
  const fit = () => {
    const box = $("viewport"), dense = Math.min(2, devicePixelRatio);
    box.style.aspectRatio = `${cutout.width} / ${cutout.height}`;
    stage.setSize(Math.max(2, Math.round(box.clientWidth * dense)), Math.max(2, Math.round(box.clientHeight * dense)));
    clock.show(clock.now);
  };

  function useScript(script: string, playFrom: number | null): void {
    $<HTMLTextAreaElement>("source").value = script;
    const result = compile(script);
    if (!result.ok) return;
    show?.end();
    show = createShow(stage, cutout, result.ir!);
    const n = Math.min(400, Math.ceil(show.duration * 10));
    path = Array.from({ length: n + 1 }, (_, i) => show!.sampleAt((i / n) * show!.duration).camera.position);
    clock.setLength(show.duration);
    if (playFrom !== null) clock.play(playFrom); else clock.show(clock.now);
    say("saved", "");
  }

  // ---- changing the world ------------------------------------------------------------
  const past: string[] = [];
  async function setWorld(next: CutoutWorld, what: string): Promise<void> {
    show?.end();
    show = null;
    cutout = next;
    await stage.setWorld(next);
    readWorld();
    builder.redraw();
    useScript(builder.script(), null);
    fit();
    drawPanel();
    say("told", what);
  }
  /** One change to the world, which one press of Undo takes back. */
  const change = (what: string, edit: (draft: CutoutWorld) => void) => {
    const before = JSON.stringify(cutout), draft: CutoutWorld = JSON.parse(before);
    edit(draft);
    if (JSON.stringify(draft) === before) return Promise.resolve();
    past.push(before);
    return setWorld(draft, what);
  };
  const changePiece = (what: string, edit: (piece: Piece) => void) => change(what, w => edit(w.pieces.find(p => p.id === selected)!));
  $("undo").addEventListener("click", () => {
    const before = past.at(-1);
    if (!before) return;
    // A drawing that was just brought in may already be used by a camera move.
    const back: CutoutWorld = JSON.parse(before);
    const needed = cutout.pieces.find(p => !back.pieces.some(b => b.id === p.id) && usesPiece(builder.script(), p.id));
    if (needed) { say("told", `The camera moves use ${needed.label}. Change those steps first.`); return; }
    past.pop();
    if (!back.pieces.some(p => p.id === selected)) selected = null;
    void setWorld(back, "Undone.");
  });

  const map = createMap($("map"), {
    picture: name => ({ href: address(drawings[name]?.views.front ?? ""), wide: stage.widthOf(name) }),
    onSelect: id => { if (id !== selected) { selected = id; drawPanel(); } },
    onDrag: piece => { stage.objects[piece.id]?.position.fromArray(piece.at); stage.draw(); },
    onMove: (id, x, z) => { selected = id; void changePiece("Moved.", p => { p.at = [x, p.at[1], z]; }); },
  });
  $("closer").addEventListener("click", () => { map.zoom(0.7); clock.show(clock.now); });
  $("wider").addEventListener("click", () => { map.zoom(1.4); clock.show(clock.now); });
  $("all").addEventListener("click", () => { map.fit(cutout, path); clock.show(clock.now); });

  // ---- the panel for one drawing -----------------------------------------------------------
  const button = (text: string, label: string, press: () => void) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = text; b.setAttribute("aria-label", label);
    b.addEventListener("click", press);
    return b;
  };
  const field = (name: string, ...controls: HTMLElement[]) => {
    const row = document.createElement(controls.length === 1 && !(controls[0] instanceof HTMLButtonElement) ? "label" : "div"), span = document.createElement("span");
    row.className = "b-field"; span.textContent = name;
    row.append(span, ...controls);
    return row;
  };
  const slider = (name: string, min: number, max: number, step: number, value: number, unit: (v: number) => string, set: (v: number) => void) => {
    const input = document.createElement("input"), out = document.createElement("output");
    Object.assign(input, { type: "range", min: String(min), max: String(max), step: String(step), value: String(value) });
    out.textContent = unit(value);
    input.addEventListener("input", () => { out.textContent = unit(Number(input.value)); });
    input.addEventListener("change", () => set(Number(input.value)));
    const row = field(name, input);
    row.append(out);
    return row;
  };
  const meters = (v: number) => `${v} m`;
  function drawPanel(): void {
    // Redrawing must not take the keyboard away.
    const box = $("piece"), controls = () => [...box.querySelectorAll<HTMLElement>("button, select, input")], had = controls().indexOf(document.activeElement as HTMLElement);
    map.draw(cutout, selected);
    $<HTMLButtonElement>("undo").disabled = past.length === 0;
    const which = $<HTMLSelectElement>("which");
    which.replaceChildren(new Option(cutout.pieces.length ? "Pick one" : "Nothing here yet", ""), ...cutout.pieces.map(p => new Option(p.label, p.id)));
    which.value = selected ?? "";
    const piece = cutout.pieces.find(p => p.id === selected);
    if (!piece) { box.replaceChildren(); return; }
    const nudge = (arrow: string, name: string, x: number, z: number) => button(arrow, `Move ${piece.label} ${name}`, () =>
      void changePiece(`Moved ${name}.`, p => { p.at = [Math.round((p.at[0] + x) * 100) / 100, p.at[1], Math.round((p.at[2] + z) * 100) / 100]; }));
    const lies = piece.stands === "lies", stands = document.createElement("select");
    for (const [id, label] of STANDS) stands.add(new Option(label, id));
    stands.value = piece.stands;
    stands.addEventListener("change", () => void changePiece("Changed how it stands.", p => { p.stands = stands.value as Stands; }));
    const resize = (by: number) => void changePiece(by > 1 ? "Bigger." : "Smaller.", p => { p.height = Number(Math.max(0.05, p.height * by).toPrecision(3)); });
    const size = document.createElement("output");
    size.textContent = `${piece.height} m ${lies ? "deep" : "tall"}`;
    box.replaceChildren(
      field("Move it", nudge("←", "to the left", -0.5, 0), nudge("→", "to the right", 0.5, 0), nudge("↑", "to the back", 0, -0.5), nudge("↓", "to the front", 0, 0.5)),
      field("How big", button("－ Smaller", "Smaller", () => resize(1 / 1.15)), button("＋ Bigger", "Bigger", () => resize(1.15)), size),
      slider("How high up", 0, Math.max(15, Math.ceil(piece.at[1])), 0.1, piece.at[1], v => (v === 0 ? "on the ground" : meters(v)), v => void changePiece("Changed how high up it is.", p => { p.at = [p.at[0], v, p.at[2]]; })),
      slider("Turn it", -180, 180, 5, piece.turn, v => (v === 0 ? "faces the front" : `${Math.abs(v)}° ${v > 0 ? "right" : "left"}`), v => void changePiece("Turned.", p => { p.turn = v; })),
      field("How it stands", stands),
      field("", button("Make another one", `Make another ${piece.label}`, () => {
        const twin = { ...newPiece(cutout, piece.drawing, [piece.at[0] + 1, piece.at[1], piece.at[2] + 0.5]), height: piece.height, turn: piece.turn, stands: piece.stands };
        selected = twin.id;
        void change(`Added ${twin.label}, next to the first one.`, w => { w.pieces.push(twin); });
      }), button("✕ Take it out", `Take ${piece.label} out`, () => {
        if (usesPiece(builder.script(), piece.id)) { say("told", `The camera moves use ${piece.label}. Change those steps first, then take it out.`); return; }
        selected = null;
        void change(`${piece.label[0].toUpperCase()}${piece.label.slice(1)} is gone. Undo brings it back.`, w => { w.pieces = w.pieces.filter(p => p.id !== piece.id); });
      })),
    );
    if (had >= 0) controls()[had]?.focus();
  }
  $("which").addEventListener("change", () => { selected = $<HTMLSelectElement>("which").value || null; drawPanel(); });

  // ---- drawings to add ------------------------------------------------------------------------
  for (const [name, drawing] of Object.entries(drawings)) {
    const b = button("", `Add ${name}`, () => {
      const [x, z] = map.middle(), piece = newPiece(cutout, name, [x, 0, z]);
      selected = piece.id;
      void change(`Added ${piece.label} in the middle of the map. Move it where you want it.`, w => { w.pieces.push(piece); });
    });
    const picture = document.createElement("img"), label = document.createElement("span");
    picture.src = address(drawing.views.front!); picture.alt = ""; label.textContent = name.replace(/[-_]+/g, " ");
    b.append(picture, label);
    $("shelf").append(b);
  }
  if (Object.keys(drawings).length === 0) say("told", "There are no drawings yet. Bring in a picture from your computer.");
  $("file").addEventListener("change", async () => {
    const files = [...($<HTMLInputElement>("file").files ?? [])], wrong: string[] = [];
    for (const file of files) {
      const data = await new Promise<string>(done => { const r = new FileReader(); r.onload = () => done(String(r.result).split(",")[1] ?? ""); r.readAsDataURL(file); });
      const result = await post("/api/art", { name: file.name, data });
      if (!result.ok) wrong.push(result.message);
    }
    $<HTMLInputElement>("file").value = "";
    if (wrong.length) { say("told", wrong.join(" ")); return; }
    // The page starts again with the new drawings, so what was made here is saved first.
    if (await save()) location.reload(); else say("told", "The pictures are in the art folder. Your world could not be saved yet, so they show up after you fix the step with a message and save.");
  });

  // ---- the sky and the ground --------------------------------------------------------------------
  const color = (name: string, get: (w: CutoutWorld) => string, set: (w: CutoutWorld, v: string) => void) => {
    const input = document.createElement("input");
    input.type = "color"; input.value = get(cutout);
    input.addEventListener("change", () => void change("Changed a color.", w => set(w, input.value)));
    return field(name, input);
  };
  const shapes = SHAPES.map(([name, width, height]) => {
    const b = button(name, name, () => void change(`Now ${name.toLowerCase()}.`, w => { w.width = width; w.height = height; }).then(drawShapes));
    return Object.assign(b, { shape: width / height });
  });
  const drawShapes = () => shapes.forEach(b => b.setAttribute("aria-pressed", String(Math.abs(b.shape - cutout.width / cutout.height) < 0.01)));
  const choice = document.createElement("div");
  choice.className = "b-choice"; choice.append(...shapes);
  const solid = (w: CutoutWorld) => (w.ground ??= { day: "#8fb573", night: "#26344f" });
  const hasGround = document.createElement("input");
  hasGround.type = "checkbox"; hasGround.checked = cutout.ground !== null;
  hasGround.addEventListener("change", () => void change(hasGround.checked ? "There is ground now." : "Only sky now.", w => { if (hasGround.checked) solid(w); else w.ground = null; }));
  const groundBox = document.createElement("label");
  groundBox.className = "b-together"; groundBox.append(hasGround, " There is ground (or sea) as far as you can see");
  $("look").append(field("Picture shape", choice), groundBox,
    color("Ground by day", w => w.ground?.day ?? "#8fb573", (w, v) => { solid(w).day = v; }), color("Ground by night", w => w.ground?.night ?? "#26344f", (w, v) => { solid(w).night = v; }),
    color("Sky by day", w => w.sky.day[0], (w, v) => { w.sky.day[0] = v; }), color("Low sky by day", w => w.sky.day[1], (w, v) => { w.sky.day[1] = v; }),
    color("Sky by night", w => w.sky.night[0], (w, v) => { w.sky.night[0] = v; }), color("Low sky by night", w => w.sky.night[1], (w, v) => { w.sky.night[1] = v; }));
  drawShapes();

  // ---- the builder -----------------------------------------------------------------------------------
  const builder = mountBuilder($("builder"), { show: useScript }, world, project.saved?.build ?? emptyBuild(world));
  for (const h of $("builder").querySelectorAll("h2")) {
    if (h.textContent?.startsWith("1.")) h.textContent = "1. Where the camera starts in your world";
    if (h.textContent?.startsWith("3.")) h.textContent = "3. Add a move: for the camera, a drawing, or the light";
  }
  useScript(builder.script(), null);
  map.fit(cutout, path);
  drawPanel();
  clock.show(0);
  new ResizeObserver(fit).observe($("viewport"));

  // Pick a spot by clicking on the world: the place that was hit, and a place near it for the camera.
  const picker = $("picker");
  $("pick").addEventListener("click", () => { picker.hidden = false; say("hint", "Now click the part of your world that the camera should go close to."); });
  picker.addEventListener("click", e => {
    const rect = picker.getBoundingClientRect();
    picker.hidden = true;
    const hit = stage.hit((e.clientX - rect.left) / rect.width * 2 - 1, 1 - (e.clientY - rect.top) / rect.height * 2);
    if (!hit) { say("hint", "There is no drawing at that point. Press the button and try again on one."); return; }
    const n = spots.length / 2 + 1, from = stage.camera.position.toArray();
    const gap = Math.hypot(...from.map((v, i) => v - hit.point[i])), keep = Math.min(0.5, 2 / gap);
    const back = hit.point.map((v, i) => Math.round((v + (from[i] - v) * keep) * 1000) / 1000) as Place["at"];
    const made: Place[] = [{ id: `spot${n}`, label: `spot ${n} (on ${hit.piece.label})`, at: hit.point }, { id: `nearspot${n}`, label: `close to spot ${n}`, at: back }];
    spots.push(...made);
    readWorld();
    builder.redraw();
    builder.add("fly to", { place: made[1].id, look: made[0].id });
    say("hint", `Added spot ${n}, on ${hit.piece.label}, and a step that takes the camera close to it.`);
  });

  // ---- save --------------------------------------------------------------------------------------------
  async function save(): Promise<boolean> {
    const result = await post("/api/save", { world: cutout, build: builder.build(), spots, script: builder.script() });
    say("saved", result.ok ? "Saved. Your video is index.html in your folder. To watch it, open it and click the picture. Or render it the way you always do."
      : result.message ? `Not saved. ${result.message}` : "Not saved yet. One of the steps cannot work. Look for the message on that step.");
    return result.ok;
  }
  $("save").addEventListener("click", () => void save());

  Object.assign(window, { studio: { get time() { return clock.now; }, get world() { return cutout; }, show: clock.show, play: clock.play, pause: clock.pause, builder, camera: stage.camera } });
}

start().catch(error => say("hint", `Something went wrong opening your world: ${error instanceof Error ? error.message : error}`));
