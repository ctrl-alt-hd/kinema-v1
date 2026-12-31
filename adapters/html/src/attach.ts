// The part that runs inside the video's page: at every moment it shows the picture through the
// Kinema camera, and moves the parts of the picture that the script moves. It is bundled into the one file the studio saves next to the video.
//
// It needs three things from a page: the element that is the picture (the root), the element whose
// children are the layers (the host, usually the root itself), and the video's time. For an HTML
// video that follows the HyperFrames convention all three are found for you: the root has
// data-composition-id, data-width and data-height, and the time is the paused GSAP timeline in
// window.__timelines[<id>]. Nothing here needs a 3D engine.

import { createSamplerV1 } from "@kinema/runtime";
import type { CameraSample } from "@kinema/runtime";
import type { IRV1 } from "@kinema/compiler";
import { DEPTHS, REST, partMotion, partPlacement, stageTransform } from "./stage.js";
import type { DepthName, PartMotion, Size, Vec3 } from "./stage.js";

export interface Layer { selector: string; depth: DepthName }
/** A part of the picture that the script moves as an object: `name` is the object's name in the script. */
export interface Thing { name: string; selector: string }
/** What the script does to each named object at one moment. */
export type Motions = Record<string, PartMotion>;
type El = HTMLElement | SVGElement;

/** A compiled script at a time in seconds: the camera, and what it does to each object, for a picture of this size. */
export function createShot(ir: IRV1): { duration: number; at(seconds: number, size: Size): { camera: CameraSample; motions: Motions } } {
  const sampler = createSamplerV1(ir);
  return {
    duration: sampler.duration,
    at(seconds, size) {
      const sample = sampler.sampleAt(Math.max(0, Math.min(sampler.duration, seconds)));
      const scene = ir.scenes[sample.sceneIndex];
      const motions: Motions = {};
      for (const [name, state] of Object.entries(sample.objects)) {
        const at = scene.objects?.[name]?.at;
        // An object the script does not place has no known start, so it cannot be moved, only turned and sized.
        const home = (at ? scene.anchors[at] : state.position ?? [0, 0, 0]) as Vec3;
        motions[name] = partMotion(size, home, state);
      }
      return { camera: sample.camera, motions };
    },
  };
}

/** How far an element's own `transform` shifts it, in pixels. */
function shiftOf(el: El): { x: number; y: number } {
  const m = /^matrix(3d)?\(([^)]+)\)$/.exec(getComputedStyle(el).transform);
  if (!m) return { x: 0, y: 0 };
  const v = m[2].split(",").map(Number);
  return m[1] ? { x: v[12], y: v[13] } : { x: v[4], y: v[5] };
}

export interface Stage {
  /** Shows the picture and its layers through the camera, with each object where the script has it. */
  show(camera: CameraSample, motions: Motions): void;
  /** Puts everything back exactly as it was. */
  restore(): void;
}

/**
 * Gets a picture ready for the camera. `root` is the element that is the picture; the layers are
 * children of `host`. With `ownsRoot` false the caller writes the root's transform itself (a React
 * component does), and this only moves the layers.
 */
export function prepare(root: El, host: Element, size: Size, layers: Layer[], things: Thing[], ownsRoot = true): Stage {
  const saved: [El, string, string][] = [];
  const keep = (el: El, ...props: string[]) => { for (const prop of props) saved.push([el, prop, el.style.getPropertyValue(prop)]); };
  if (ownsRoot) {
    keep(root, "transform-origin", "will-change", "transform");
    root.style.setProperty("transform-origin", "0 0");
    root.style.setProperty("will-change", "transform");
  }
  // Where each layer's own turning point is in the picture, measured once. The camera only ever
  // scales and shifts the picture, so this can be measured while it is already on.
  const frame = host.getBoundingClientRect();
  const zoom = frame.width / size.width || 1;
  // Every part that has a depth or that the script moves. One element is handled once, with both.
  const parts = new Map<El, { z: number; name?: string }>();
  const find = (selector: string) => [...host.querySelectorAll<El>(selector)].filter(el => el.parentElement === host);
  for (const l of layers) if (DEPTHS[l.depth] !== 0) for (const el of find(l.selector)) parts.set(el, { z: DEPTHS[l.depth] });
  for (const t of things) for (const el of find(t.selector)) parts.set(el, { z: parts.get(el)?.z ?? 0, name: t.name });
  const placed = [...parts].map(([el, part]) => {
    keep(el, "translate", "scale", "rotate");
    for (const prop of ["translate", "scale", "rotate"]) el.style.removeProperty(prop);
    const o = getComputedStyle(el).transformOrigin.split(" ").map(parseFloat);
    // Drawn (SVG) layers have no offsetLeft; measure them.
    const box = el.getBoundingClientRect();
    const html = el as El & { offsetLeft?: number; offsetTop?: number };
    const left = typeof html.offsetLeft === "number" ? html.offsetLeft : (box.left - frame.left) / zoom;
    const top = typeof html.offsetTop === "number" ? html.offsetTop : (box.top - frame.top) / zoom;
    return { el, ...part, origin: { x: left + (o[0] || 0), y: top + (o[1] || 0) } };
  });
  return {
    show(camera, motions) {
      if (ownsRoot) root.style.setProperty("transform", stageTransform(camera, size));
      for (const { el, z, name, origin } of placed) {
        const motion = (name && motions[name]) || REST;
        // Only a part that is turned or sized needs to know how far its own animation has shifted it.
        const own = motion.turn !== 0 || motion.size !== 1 || !motion.visible ? shiftOf(el) : undefined;
        const place = partPlacement(size, origin, z, camera, motion, own);
        el.style.setProperty("translate", place.translate);
        el.style.setProperty("scale", place.scale);
        el.style.setProperty("rotate", place.rotate);
      }
    },
    restore() { for (const [el, prop, value] of saved.reverse()) { if (value) el.style.setProperty(prop, value); else el.style.removeProperty(prop); } },
  };
}

export interface AttachOptions {
  layers?: Layer[];
  things?: Thing[];
  /** Read the time from here instead of the video's timeline (the studio's preview does). */
  time?: () => number;
  /** The element whose children are the layers. Default: the root. */
  host?: Element;
}
export interface Attached {
  /** Draws the camera for a time in seconds. Called for you whenever the video's time changes. */
  apply(seconds: number): void;
  /** Puts the page back exactly as it was. */
  detach(): void;
}

interface TimelineLike { time(): number; eventCallback(type: "onUpdate", fn?: (() => void) | null): unknown }

export function attach(ir: IRV1, options: AttachOptions = {}): Attached {
  const root = document.querySelector<HTMLElement>("[data-composition-id]");
  if (!root) throw new Error("Kinema: this page has no element with data-composition-id.");
  const size = { width: Number(root.dataset.width) || root.offsetWidth, height: Number(root.dataset.height) || root.offsetHeight };
  const shot = createShot(ir);
  const stage = prepare(root, options.host ?? root, size, options.layers ?? [], options.things ?? []);
  const apply = (seconds: number) => { const now = shot.at(seconds, size); stage.show(now.camera, now.motions); };

  // Follow the video's own clock.
  let timeline: TimelineLike | null = null;
  let previous: unknown = null;
  let stopped = false;
  let last = NaN;
  const read = options.time ?? (() => timeline?.time() ?? 0);
  const tick = () => { const t = read(); if (t !== last) { last = t; apply(t); } };
  const hook = () => {
    if (stopped || timeline || options.time) return;
    const found = (window as unknown as { __timelines?: Record<string, TimelineLike> }).__timelines?.[root.dataset.compositionId!];
    if (!found) return;
    timeline = found;
    previous = found.eventCallback("onUpdate");
    found.eventCallback("onUpdate", () => { if (typeof previous === "function") (previous as () => void)(); tick(); });
    tick();
  };
  hook();
  const poll = window.setInterval(() => { hook(); tick(); }, 50);
  apply(read());

  return {
    apply,
    detach() {
      stopped = true;
      window.clearInterval(poll);
      if (timeline) timeline.eventCallback("onUpdate", typeof previous === "function" ? (previous as () => void) : null);
      stage.restore();
    },
  };
}
