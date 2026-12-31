// A flat picture as a Kinema world.
//
// The picture (a video frame W x H pixels) lies on the plane z = 0 and is 2 meters tall, whatever its
// size in pixels, so "fast" and "slow" feel the same on a small video and a large one, and a move
// across the picture takes about a second. x runs right; y runs up, so with k pixels per meter,
// pixel (px, py) is the point (px / k, -py / k, 0). The camera
// stands in front of the picture and looks straight at it. Layers may sit in front of the plane
// (z > 0) or behind it (z < 0); when the camera moves, near layers slide more than far ones.
//
// Pure maths, no DOM: the studio, the page runtime and the tests all use it.

import { cssCamera } from "@kinema/runtime";
import type { CameraSample } from "@kinema/runtime";

/** Pixels in one Kinema meter: the picture is 2 meters tall. */
export const pixelsPerMeter = (size: Size) => size.height / 2;
export const FOV = 50;
/** The camera looks at a point this far behind the picture, so moving it never turns it. */
export const FAR = 1_000_000;

export interface Size { width: number; height: number }
export type Vec3 = [number, number, number];

const round = (v: number) => Number(v.toFixed(5));

/** Distance at which the whole picture exactly fills the view. */
export function homeDistance(size: Size, fov = FOV): number {
  return size.height / 2 / pixelsPerMeter(size) / Math.tan((fov * Math.PI) / 360);
}

/** Where the camera stands to show a rectangle of the picture `zoom` times larger, centred on a pixel. */
export function viewpoint(size: Size, pixel: { x: number; y: number }, zoom = 1): Vec3 {
  // Keep the view inside the picture: at 2x the centre may not come closer than a quarter to an edge.
  const clamp = (v: number, full: number) => Math.min(full - full / (2 * zoom), Math.max(full / (2 * zoom), v));
  const x = clamp(pixel.x, size.width), y = clamp(pixel.y, size.height);
  const k = pixelsPerMeter(size);
  return [round(x / k), round(-y / k), round(homeDistance(size) / zoom)];
}

/** The anchor the camera looks at: far behind the middle of the picture. */
export function farPoint(size: Size): Vec3 {
  const k = pixelsPerMeter(size);
  return [round(size.width / 2 / k), round(-size.height / 2 / k), -FAR];
}

export interface Spot { id: string; label: string; at: Vec3 }

/** The whole picture and nine close-ups: places every flat video has. */
export function standardSpots(size: Size): Spot[] {
  const { width: w, height: h } = size;
  const close = (id: string, label: string, fx: number, fy: number): Spot => ({ id, label, at: viewpoint(size, { x: w * fx, y: h * fy }, 2) });
  return [
    { id: "whole", label: "the whole picture", at: viewpoint(size, { x: w / 2, y: h / 2 }, 1) },
    close("middle", "the middle, close up", 0.5, 0.5),
    close("top", "the top", 0.5, 0), close("bottom", "the bottom", 0.5, 1),
    close("leftside", "the left side", 0, 0.5), close("rightside", "the right side", 1, 0.5),
    close("topleft", "the top left corner", 0, 0), close("topright", "the top right corner", 1, 0),
    close("bottomleft", "the bottom left corner", 0, 1), close("bottomright", "the bottom right corner", 1, 1),
  ];
}

/**
 * CSS `transform` for the picture's root element (with `transform-origin: 0 0`) that shows it through
 * the camera. With the camera at the whole-picture viewpoint this is the identity: nothing moves.
 */
export function stageTransform(camera: CameraSample, size: Size): string {
  const css = cssCamera(camera, size, pixelsPerMeter(size));
  // The perspective goes inside the transform, so the page around the root needs no changes.
  return css.transform.replace(") translateZ(", `) perspective(${Number(css.perspective.toFixed(6))}px) translateZ(`);
}

/** How deep a layer sits. 0 is the picture plane; positive is toward the camera. In meters. */
export const DEPTHS = { "far back": -1.2, "back": -0.6, "normal": 0, "front": 0.3, "close": 0.6 } as const;
export type DepthName = keyof typeof DEPTHS;

/** What a script does to one part of the picture, in the picture's own measures. */
export interface PartMotion {
  /** How far it has moved from where the video drew it, in pixels: x right, y down. */
  x: number; y: number;
  /** Degrees turned in the picture, counter-clockwise. */
  turn: number;
  /** 1 is the size the video drew it. */
  size: number;
  visible: boolean;
}
export const REST: PartMotion = { x: 0, y: 0, turn: 0, size: 1, visible: true };

/**
 * A scripted object on a flat picture. The picture has no depth to move through and no side to turn
 * to, so: a position counts only across and up the picture; "spin" and "wobble" turn the part in the
 * picture, like a wheel seen from the front; a hidden part is drawn at size 0. `home` is where the
 * script says the object starts (its `at` anchor), in meters.
 */
export function partMotion(size: Size, home: Vec3, state: { position: Vec3 | null; rotation: number; scale: number; visible: boolean }): PartMotion {
  const k = pixelsPerMeter(size), at = state.position ?? home;
  return { x: (at[0] - home[0]) * k, y: (home[1] - at[1]) * k, turn: state.rotation, size: state.scale / 100, visible: state.visible };
}

/**
 * CSS `translate`, `scale` and `rotate` for one part of the picture: its depth as a layer (z, 0 for
 * the picture plane; positive is toward the camera) seen by a camera that looks straight at the
 * picture, and what the script does to it. The part stays a flat picture in the same stacking order
 * (nothing is sorted by depth, so a far layer is never hidden behind a nearer background); it only
 * shifts and grows the way a thing at that depth would. From the whole-picture viewpoint with REST
 * it is exactly where the video drew it. `origin` is the part's own transform-origin in picture
 * pixels. `own` is how far the part's own `transform` has shifted it, in pixels. These are the
 * separate CSS properties, so they do not touch a `transform` the video's own animation writes.
 */
export function partPlacement(size: Size, origin: { x: number; y: number }, z: number, camera: CameraSample, motion: PartMotion, own = { x: 0, y: 0 }): { translate: string; scale: string; rotate: string } {
  const home = homeDistance(size);
  const distance = Math.max(camera.position[2], z + 0.1);
  // Seen from home, the layer is drawn at its own size: undo the perspective it would have there...
  const fit = (home - z) / home;
  // ...then, relative to the picture plane, a thing at depth z grows by this much about the camera's axis.
  const grow = distance / (distance - z);
  const s = fit * grow;
  const place = (o: number, middle: number, axis: number) => axis * (1 - grow) + grow * middle * (1 - fit) - o * (1 - s);
  const n = (v: number) => Number(v.toFixed(4)) + 0;
  const k = pixelsPerMeter(size);
  // The video's own animation may have shifted the part (`own`, from its `transform`). CSS turns and
  // sizes that shift too, which would swing the part around instead of turning it on the spot, so
  // the swing is taken out again: the part turns and grows about where it is now.
  const size1 = motion.visible ? motion.size : 0, r = (-motion.turn * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
  const keepX = own.x - size1 * (own.x * cos - own.y * sin), keepY = own.y - size1 * (own.x * sin + own.y * cos);
  // A part that sits nearer or farther is drawn larger or smaller, and so is the way it travels.
  return {
    translate: `${n(place(origin.x, size.width / 2, camera.position[0] * k) + (motion.x + keepX) * s)}px ${n(place(origin.y, size.height / 2, -camera.position[1] * k) + (motion.y + keepY) * s)}px`,
    scale: String(Number((s * size1).toFixed(6))),
    rotate: `${n(-motion.turn)}deg`,
  };
}
