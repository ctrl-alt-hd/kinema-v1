// The part that runs in the saved video's page: it draws the world through the Kinema camera at any
// moment it is asked for. The studio bundles it, with the drawings and the script, into the one file
// kinema/cutout.js, so the page works wherever it is opened.
//
// The page follows the HyperFrames convention: an element with data-composition-id, data-width,
// data-height and data-duration, and a paused timeline in window.__timelines.

import type { IR } from "@kinema/compiler";
import { createShow } from "./show.js";
import { createStage } from "./stage.js";
import type { CutoutWorld } from "./world.js";

export async function play(world: CutoutWorld, ir: IR, art: Record<string, string>): Promise<void> {
  const root = document.querySelector<HTMLElement>("[data-composition-id]");
  if (!root) throw new Error("Kinema: this page has no element with data-composition-id.");
  const canvas = document.createElement("canvas");
  canvas.width = world.width; canvas.height = world.height;
  canvas.style.cssText = `position:absolute;left:0;top:0;width:${world.width}px;height:${world.height}px`;
  root.prepend(canvas);
  const stage = await createStage(canvas, world, art);
  stage.setSize(world.width, world.height);
  const show = createShow(stage, world, ir), length = show.duration;
  let now = 0;
  const go = (t?: number) => { if (t === undefined) return now; now = Math.max(0, Math.min(length, t)); show.at(now); return timeline; };
  // What a renderer needs of a timeline: to be paused, to have a length, and to be put at a time.
  const timeline = { time: go, totalTime: go, seek: go, duration: () => length, totalDuration: () => length, progress: (p?: number) => (p === undefined ? now / length : go(p * length)),
    paused: () => true, pause: (t?: number) => { if (typeof t === "number") go(t); return timeline; }, play: () => timeline, kill: () => timeline, eventCallback: () => timeline, getChildren: () => [] };
  go(0);
  // Only now, so that a renderer waits until the drawings are there.
  const w = window as unknown as { __timelines?: Record<string, unknown> };
  (w.__timelines ??= {})[root.dataset.compositionId!] = timeline;

  // Opened by hand in a browser, nothing else moves the video's clock: a click plays it, in the size of the window.
  let playing = false;
  const start = () => {
    if (playing) return;
    playing = true;
    const fit = () => { root.style.zoom = String(Math.min(innerWidth / world.width, innerHeight / world.height)); };
    fit();
    addEventListener("resize", fit);
    const from = performance.now();
    const tick = () => { go(((performance.now() - from) / 1000) % length); requestAnimationFrame(tick); };
    tick();
  };
  root.addEventListener("click", start);
  if (new URLSearchParams(location.search).has("play")) start();
}
