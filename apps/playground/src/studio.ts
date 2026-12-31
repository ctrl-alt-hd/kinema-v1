// Kinema studio: your own coded video on the right, the builder on the left. It adds camera moves,
// optional depth for layers, and moves of the layers themselves to a flat video, and saves them into
// the video's folder.
// Served by `kinema studio <folder>` (adapters/html/src/studio.ts).

import { compileV1 } from "@kinema/compiler";
import type { IRV1 } from "@kinema/compiler";
import { DEPTHS, farPoint, pixelsPerMeter, standardSpots, viewpoint } from "@kinema/adapter-html";
import type { Attached, DepthName, Layer, Spot, Thing } from "@kinema/adapter-html";
import { emptyBuild } from "./builder.js";
import type { Build, Place, World } from "./builder.js";
import { mountBuilder } from "./builder-ui.js";
import { createTransport } from "./transport.js";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const frame = $<HTMLIFrameElement>("video");
const say = (id: string, text: string) => { $(id).textContent = text; };

interface Saved { build: Build; spots: Spot[]; layers: Layer[]; composition?: string }
/** What a video's page may tell the studio about itself (a Remotion page does). */
interface VideoInfo { host: Element; compositions: string[]; composition: string; /** Switches the page's own sound on while the video plays. */ sound(on: boolean): void }
interface TimelineLike { time(t?: number): number; duration(): number; pause(): unknown }
type VideoWindow = Window & {
  __timelines?: Record<string, TimelineLike>; __kinema?: VideoInfo; __kinemaError?: string;
  KinemaHtml?: { attach(ir: IRV1, o: { layers: Layer[]; things: Thing[]; time: () => number; host?: Element }): Attached };
};

/** Moves that make sense for a flat picture. Turning the camera needs a 3D scene. */
const FLAT_MOVES = ["fly to", "cut", "zoom", "slide", "shake", "fall to", "rise to", "descend to", "hold"];
/** What a part of the picture can do. Offered when the video has parts to move. */
const PART_MOVES = ["move", "drop", "bounce", "wobble", "spin", "grow", "shrink", "show", "hide"];
const DEPTH_LABELS: Record<DepthName, string> = { "far back": "Far back", back: "Back", normal: "Where it is", front: "Forward", close: "Very close" };

async function start(): Promise<void> {
  const project: { name: string; kind: "html" | "remotion"; saved: Saved | null; inVideo: boolean } = await (await fetch("/api/project")).json();
  say("project", `Your video: ${project.name}`);
  // A project with several videos in it: open the one the camera was saved for.
  const wanted = new URLSearchParams(location.search).get("composition") ?? project.saved?.composition;
  const loaded = () => new Promise(done => frame.addEventListener("load", done, { once: true }));
  if (wanted) { const done = loaded(); frame.src = `/video/index.html?composition=${encodeURIComponent(wanted)}`; await done; }
  else if (frame.contentDocument?.readyState !== "complete") await loaded();
  const win = frame.contentWindow as VideoWindow;
  const doc = frame.contentDocument!;
  // An HTML video has its root at once; a Remotion video marks it when it has started.
  let root = doc.querySelector<HTMLElement>("[data-composition-id]");
  for (let i = 0; i < 600 && !root && !win.__kinemaError && project.kind === "remotion"; i++) { await new Promise(r => setTimeout(r, 50)); root = doc.querySelector<HTMLElement>("[data-composition-id]"); }
  if (win.__kinemaError) { say("hint", win.__kinemaError); return; }
  if (!root) { say("hint", "This page has no video Kinema can read. It needs an element with data-composition-id."); return; }
  const info = win.__kinema;
  const host = (info?.host ?? root) as HTMLElement;
  if (info && info.compositions.length > 1) {
    const pick = document.createElement("select");
    pick.setAttribute("aria-label", "Which video in this project");
    for (const id of info.compositions) pick.add(new Option(id, id));
    pick.value = info.composition;
    pick.addEventListener("change", () => { location.search = `?composition=${encodeURIComponent(pick.value)}`; });
    $("project").append(" · ", pick);
  }
  const size = { width: Number(root.dataset.width) || 1920, height: Number(root.dataset.height) || 1080 };
  const timelineOf = () => win.__timelines?.[root.dataset.compositionId!];
  for (let i = 0; i < 100 && !timelineOf(); i++) await new Promise(r => setTimeout(r, 50));
  const timeline = timelineOf();
  const length = Number(root.dataset.duration) || timeline?.duration() || 10;
  await new Promise<void>((done, fail) => { const s = doc.createElement("script"); s.src = "/kinema-html.js"; s.onload = () => done(); s.onerror = () => fail(new Error("runtime")); doc.head.append(s); });

  // Fit the video's frame into the preview box.
  frame.style.width = `${size.width}px`;
  frame.style.height = `${size.height}px`;
  const fit = () => { frame.style.transform = `scale(${$("viewport").clientWidth / size.width})`; };
  $("viewport").style.aspectRatio = `${size.width} / ${size.height}`;
  new ResizeObserver(fit).observe($("viewport"));
  fit();

  // ---- the video's world, as the builder sees it ----------------------------
  // The parts of the video: each is a layer that can be given a depth, and a thing that can be moved.
  const parts = [...host.children].filter((el): el is HTMLElement => !/^(SCRIPT|STYLE|AUDIO|LINK|TEMPLATE)$/i.test(el.tagName) && el.getBoundingClientRect().width > 0);
  const selectorOf = (el: HTMLElement) => (el.id ? `#${CSS.escape(el.id)}` : `:scope > :nth-child(${[...host.children].indexOf(el) + 1})`);
  const partName = (el: HTMLElement, i: number) => `layer ${i + 1}${el.id ? ` (${el.id})` : ""}`;
  const k = pixelsPerMeter(size), meters = (v: number) => Number(v.toFixed(5));
  // Where each part is in the picture now, before any camera is on: the middle of its box.
  const view = host.getBoundingClientRect(), shown = view.width / size.width || 1;
  const homes: Place[] = parts.map((el, i) => {
    const box = el.getBoundingClientRect();
    return { id: `part${i + 1}home`, label: "", at: [meters((box.left + box.width / 2 - view.left) / shown / k), meters(-(box.top + box.height / 2 - view.top) / shown / k), 0] };
  });
  const things: Thing[] = parts.map((el, i) => ({ name: `part${i + 1}`, selector: selectorOf(el) }));
  const spots: Spot[] = project.saved?.spots ?? [];
  const far = { id: "faraway", label: "", at: farPoint(size) };
  const world: World = {
    places: [...standardSpots(size), ...spots],
    things: parts.map((el, i) => ({ id: things[i].name, label: partName(el, i), home: homes[i].id })), lights: [], sounds: [],
    moves: parts.length > 0 ? [...FLAT_MOVES, ...PART_MOVES] : FLAT_MOVES, fixedLookAt: far, start: { cameraAt: "whole", lookAt: far.id },
    hidden: homes,
    // The camera's places are viewpoints in front of the picture. A thing sent to one goes to the point of the picture it shows.
    thingPlace: place => ({ id: `${place.id}flat`, label: place.label, at: [place.at[0], place.at[1], 0] }),
    defaults: { "fly to": { place: "middle" }, cut: { place: "middle" }, "fall to": { place: "bottom" }, "descend to": { place: "bottom" }, "rise to": { place: "top" },
      move: { place: "middle" }, drop: { place: "bottom" }, grow: { percent: 150 }, shrink: { percent: 50 } },
  };
  let layers: Layer[] = project.saved?.layers ?? [];

  // ---- time: the studio drives the video's own timeline ----------------------
  let attached: Attached | null = null;
  const isMedia = (el: HTMLElement): el is HTMLMediaElement => el.tagName === "VIDEO" || el.tagName === "AUDIO";
  const timed = [...doc.querySelectorAll<HTMLElement>("[data-start]")].filter(el => el !== root);
  const clock = createTransport(length, (now, playing) => {
    timeline?.pause();
    timeline?.time(now);
    for (const el of timed) {
      const from = Number(el.dataset.start), to = from + (Number(el.dataset.duration) || length);
      const on = now >= from && now < to;
      if (el.tagName !== "AUDIO") el.style.visibility = on ? "" : "hidden";
      if (isMedia(el)) {
        const want = now - from + (Number(el.dataset.mediaStart) || 0);
        el.muted = el.defaultMuted || !$<HTMLInputElement>("sound").checked;
        if (!on || !playing) { if (!el.paused) el.pause(); if (on && Math.abs(el.currentTime - want) > 0.04) el.currentTime = want; }
        else { if (Math.abs(el.currentTime - want) > 0.3) el.currentTime = want; if (el.paused) void el.play().catch(() => {}); }
      }
    }
    info?.sound(playing && $<HTMLInputElement>("sound").checked);
    attached?.apply(now);
  });
  $("sound").addEventListener("change", () => clock.show(clock.now));

  // ---- the builder -----------------------------------------------------------
  let cameraLength = 0;
  function useScript(script: string, playFrom: number | null): void {
    $<HTMLTextAreaElement>("source").value = script;
    const result = compileV1(script);
    if (!result.ok) return;
    cameraLength = result.ir!.duration;
    attached?.detach();
    attached = win.KinemaHtml!.attach(result.ir!, { layers, things, time: () => clock.now, host });
    if (playFrom !== null) clock.play(playFrom); else clock.show(clock.now);
    say("saved", "");
  }
  const builder = mountBuilder($("builder"), { show: useScript }, world, project.saved?.build ?? emptyBuild(world));
  useScript(builder.script(), null);
  for (const h of $("builder").querySelectorAll("h2")) {
    if (h.textContent?.startsWith("1.")) h.textContent = "1. Where the camera starts on your video";
    if (h.textContent?.startsWith("2.")) h.textContent = "2. What happens, in order";
    if (h.textContent?.startsWith("3.")) h.textContent = "3. Add a move: for the camera, or for a part of your video";
  }

  // Pick a spot by clicking on the video.
  const picker = $("picker");
  $("pick").addEventListener("click", () => { picker.hidden = false; say("hint", "Now click the place on your video that the camera should go to."); });
  picker.addEventListener("click", e => {
    const box = picker.getBoundingClientRect();
    const n = spots.length + 1;
    const spot: Spot = { id: `spot${n}`, label: `spot ${n} (you picked it)`, at: viewpoint(size, { x: (e.clientX - box.left) / box.width * size.width, y: (e.clientY - box.top) / box.height * size.height }, 2) };
    spots.push(spot); world.places.push(spot);
    picker.hidden = true;
    builder.redraw();
    builder.add("fly to", { place: spot.id });
    say("hint", `Added spot ${n}, and a step that takes the camera there.`);
  });
  $("until").addEventListener("click", () => {
    const gap = Math.round((clock.now - cameraLength) * 10) / 10;
    if (gap < 0.1) { say("hint", "The camera is already busy at this moment. Move the video's slider further along first."); return; }
    builder.add("hold", { seconds: gap });
    say("hint", `Added a wait of ${gap} seconds, so the next move starts at this moment of your video.`);
  });

  // ---- layers ------------------------------------------------------------------
  const list = $("layers");
  if (parts.length < 2) list.innerHTML = '<li class="b-empty">This video has one layer. Depth needs at least two separate parts.</li>';
  parts.forEach((el, i) => {
    const selector = selectorOf(el);
    const select = document.createElement("select");
    for (const name of Object.keys(DEPTHS) as DepthName[]) select.add(new Option(DEPTH_LABELS[name], name));
    select.value = layers.find(l => l.selector === selector)?.depth ?? "normal";
    select.addEventListener("change", () => {
      layers = [...layers.filter(l => l.selector !== selector), { selector, depth: select.value as DepthName }].filter(l => l.depth !== "normal");
      useScript(builder.script(), null);
      say("hint", `Layer ${i + 1} is now: ${DEPTH_LABELS[select.value as DepthName].toLowerCase()}.`);
    });
    const label = document.createElement("label");
    label.className = "b-field";
    const name = document.createElement("span");
    name.textContent = partName(el, i).replace(/^l/, "L");
    label.append(name, select);
    // Show which part of the video this is while its control is in use.
    const mark = (on: boolean) => { el.style.outline = on ? "6px solid #ff6a3d" : ""; el.style.outlineOffset = on ? "-6px" : ""; };
    for (const type of ["focus", "mouseenter"]) select.addEventListener(type, () => mark(true));
    for (const type of ["blur", "mouseleave"]) select.addEventListener(type, () => mark(false));
    const li = document.createElement("li");
    li.append(label);
    list.append(li);
  });

  // ---- save ----------------------------------------------------------------------
  const post = async (path: string, body?: unknown) => (await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) })).json();
  $("remove").hidden = !project.inVideo;
  $("save").addEventListener("click", async () => {
    const result = await post("/api/save", { build: builder.build(), spots, layers, things, script: builder.script(), composition: info?.composition });
    $("remove").hidden = !(result.ok && result.switchedOn);
    say("saved", !result.ok ? "Not saved yet. One of the steps cannot work. Look for the message on that step."
      : result.switchedOn ? "Saved into your video's folder. Render your video the way you always do: the moves are in it."
      : "Saved into your video's folder, but Kinema could not switch the camera on by itself. One thing is left, once: where your video's <Composition> is, change component={YourVideo} to component={withKinemaCamera(YourVideo)}, and import withKinemaCamera from the kinema/KinemaCamera file.");
  });
  $("remove").addEventListener("click", async () => {
    await post("/api/remove");
    $("remove").hidden = true;
    say("saved", "The moves are out of your video. Your steps are still here; Save puts them back.");
  });

  Object.assign(window, { studio: { get time() { return clock.now; }, show: clock.show, play: clock.play, pause: clock.pause, builder, root } });
}

start().catch(error => say("hint", `Something went wrong opening the video: ${error instanceof Error ? error.message : error}`));
