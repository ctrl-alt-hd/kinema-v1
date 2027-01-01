// A cutout world: flat drawings that stand in real space, like a pop-up book. This file says what such
// a world is, which drawing is seen from where, and how a drawing stands. Pure maths, no DOM and no
// Three.js: the studio, the video page and the tests all use it.
//
// 1 unit = 1 Kinema meter, x right, y up, z towards the viewer. Every drawing's `at` is the point it
// stands on.

import type { IR } from "@kinema/compiler";

export type Vec3 = [number, number, number];

/** The sides a drawing can have, by the degrees walked to the right around it, from the front. */
export const SIDES = { front: 0, frontright: 45, right: 90, backright: 135, back: 180, backleft: 225, left: 270, frontleft: 315 } as const;
export type Side = keyof typeof SIDES;
/** And from straight above and below. */
export type View = Side | "top" | "below";
export const VIEWS: View[] = [...(Object.keys(SIDES) as Side[]), "top", "below"];

/** How a drawing stands in the world. */
export type Stands =
  /** It turns to face the camera, and shows the side the camera sees. */
  | "turns"
  /** It stays as it is, like a wall or a fence. */
  | "wall"
  /** Its front, sides, back and top are folded into a box, such as a house. */
  | "box"
  /** It lies on the ground. */
  | "lies";

export interface Piece {
  /** Its name in a script. */
  id: string;
  label: string;
  /** Which drawing: "boat" is boat.svg, with boat-right.svg, boat-top.svg and so on where they exist. */
  drawing: string;
  at: Vec3;
  /** Meters the front drawing is tall; for one that lies down, meters from its near to its far edge. The other sides are drawn at the same scale. */
  height: number;
  /** Degrees its front is turned away from the viewer, counter-clockwise seen from above. */
  turn: number;
  stands: Stands;
}

export interface CutoutWorld {
  version: 1;
  /** The picture, in pixels. */
  width: number;
  height: number;
  /** Colors from the top of the sky down to the horizon, by day and by night. */
  sky: { day: [string, string]; night: [string, string] };
  /** The color of the ground all the way to the horizon, or null for none. */
  ground: { day: string; night: string } | null;
  /** Meters at which things are well on their way to fading into the horizon. 0: clear air. */
  haze: number;
  pieces: Piece[];
}

export const emptyWorld = (width = 1920, height = 1080): CutoutWorld => ({
  version: 1, width, height, sky: { day: ["#4f8fd6", "#f6dcc0"], night: ["#07071a", "#3a2a63"] }, ground: { day: "#8fb573", night: "#26344f" }, haze: 120, pieces: [],
});

/** The lights every cutout world has. */
export const LIGHTS = [{ id: "sun", label: "the daylight" }, { id: "lamps", label: "the lamps (the -night drawings)" }];

// ---- files -------------------------------------------------------------------------------------

/** The files of one drawing. */
export interface Drawing { views: Partial<Record<View, string>>; /** What glows in the dark, over the same views. */ night: Partial<Record<View, string>> }

/** Groups picture files by drawing: boat.svg, boat-back.svg, boat-night.svg and boat-back-night.svg are one boat. A drawing needs at least its front. */
export function drawingsOf(files: string[]): Record<string, Drawing> {
  const out: Record<string, Drawing> = {};
  for (const file of [...files].sort()) {
    const name = /^([^/\\]+)\.(svg|png|jpe?g|webp)$/i.exec(file)?.[1];
    if (!name) continue;
    const m = /^(.+?)(?:-(frontright|right|backright|back|backleft|left|frontleft|top|below))?(-night)?$/.exec(name)!;
    const drawing = (out[m[1]] ??= { views: {}, night: {} });
    drawing[m[3] ? "night" : "views"][(m[2] as View) ?? "front"] ??= file;
  }
  for (const [name, d] of Object.entries(out)) if (!d.views.front) delete out[name];
  return out;
}

// ---- which drawing is seen ---------------------------------------------------------------------

export interface Shown { view: View; /** Left and right swapped: the other side of a drawing stands in for a side that was not drawn. */ mirrored: boolean }
/** Two drawings and how far one has changed into the other: 0 is all `from`, 1 is all `to`. */
export interface Seen { from: Shown; to: Shown; mix: number }

const wrap = (degrees: number) => ((degrees % 360) + 360) % 360;
const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
/** Degrees over which one side changes into the next. */
const BLEND = 14;
/** Seen from higher than this, a drawing's top is shown; from lower than that, its underside. */
const TOP = 54, BELOW = -32;

/** The sides that can be shown, in order: those drawn, and mirror images for those whose opposite was drawn. */
export function sidesOf(has: (view: View) => boolean): { angle: number; shown: Shown }[] {
  const names = Object.keys(SIDES) as Side[];
  return names.flatMap((view): { angle: number; shown: Shown }[] => {
    const angle = SIDES[view];
    if (has(view)) return [{ angle, shown: { view, mirrored: false } }];
    const other = names.find(n => SIDES[n] === wrap(-angle))!;
    return other !== view && has(other) ? [{ angle, shown: { view: other, mirrored: true } }] : [];
  });
}

/** What is seen of a drawing from `heading` degrees to the right of its front and `elevation` degrees above it. */
export function seenFrom(has: (view: View) => boolean, heading: number, elevation: number): Seen {
  const sides = sidesOf(has), h = wrap(heading);
  let side: Seen = { from: sides[0].shown, to: sides[0].shown, mix: 0 };
  sides.forEach((a, i) => {
    const b = sides[(i + 1) % sides.length];
    const gap = wrap(b.angle - a.angle) || 360, past = wrap(h - a.angle);
    if (past < gap && sides.length > 1) side = { from: a.shown, to: b.shown, mix: smooth((past - gap / 2) / BLEND + 0.5) };
  });
  const over = (view: "top" | "below", mix: number): Seen | null =>
    mix > 0 && has(view) ? { from: side.mix < 0.5 ? side.from : side.to, to: { view, mirrored: false }, mix } : null;
  return over("top", smooth((elevation - TOP) / BLEND + 0.5)) ?? over("below", smooth((BELOW - elevation) / BLEND + 0.5)) ?? side;
}

/** Degrees to the right of a piece's front, and above it, at which the camera stands. */
export function lookAngles(camera: Vec3, at: Vec3, turn: number): { heading: number; elevation: number } {
  const [x, y, z] = [camera[0] - at[0], camera[1] - at[1], camera[2] - at[2]], flat = Math.hypot(x, z);
  return { heading: wrap((flat < 1e-9 ? 0 : Math.atan2(x, z) * 180 / Math.PI) - turn), elevation: Math.atan2(y, flat) * 180 / Math.PI };
}

// ---- which way things go ----------------------------------------------------------------------

export interface Turning { start: number; /** Degrees, as a piece's `turn`. */ to: number }
/** When a thing sets off somewhere, and the way it then goes. `where` gives its place at a time. */
export function travelTurns(ir: IR, id: string, where: (t: number) => readonly number[]): Turning[] {
  return ir.scenes.flatMap(scene => (scene.objects?.[id]?.actions ?? []).flatMap(a => {
    if (a.type !== "move_to") return [];
    const start = scene.start + a.start, from = where(start), to = scene.anchors[a.target];
    const [dx, dz] = [to[0] - from[0], to[2] - from[2]];
    return Math.hypot(dx, dz) < 0.01 ? [] : [{ start, to: (Math.atan2(dx, dz) * 180) / Math.PI }];
  })).sort((a, b) => a.start - b.start);
}
/** Seconds it takes to turn round. */
const TURNING = 0.5;
/** The degrees a thing is turned at a time: it turns the short way round as it sets off, and stays so. */
export function turnAt(rest: number, turnings: Turning[], t: number): number {
  let now = rest;
  for (const { start, to } of turnings) {
    if (t <= start) break;
    now += (wrap(to - now + 180) - 180) * smooth((t - start) / TURNING);
  }
  return now;
}

// ---- the places a script can use ------------------------------------------------------------------

/** The corners of the part of the world worth looking at. Scenery far beyond the rest, such as hills and a sun, does not count. */
export function boundsOf(pieces: Piece[]): { min: Vec3; max: Vec3 } {
  const standing = pieces.filter(p => p.stands !== "lies"), all = standing.length ? standing : pieces;
  if (all.length === 0) return { min: [-2, 0, -2], max: [2, 2, 2] };
  const mid = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];
  const cx = mid(all.map(p => p.at[0])), cz = mid(all.map(p => p.at[2]));
  const far = (p: Piece) => Math.hypot(p.at[0] - cx, p.at[2] - cz);
  const limit = Math.max(3, 3 * mid(all.map(far)));
  const near = all.filter(p => far(p) <= limit);
  const pick = (f: (...v: number[]) => number, v: (p: Piece) => number) => f(...near.map(v));
  return {
    min: [pick(Math.min, p => p.at[0] - p.height / 4), pick(Math.min, p => p.at[1]), pick(Math.min, p => p.at[2] - p.height / 4)],
    max: [pick(Math.max, p => p.at[0] + p.height / 4), pick(Math.max, p => p.at[1] + p.height), pick(Math.max, p => p.at[2] + p.height / 4)],
  };
}

const IDENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
/** What is wrong with a world.json, in plain words. Empty when it can be shown. */
export function problemsOf(world: CutoutWorld, drawings: Record<string, Drawing>): string[] {
  const out: string[] = [], seen = new Set<string>();
  const number = (...v: unknown[]) => v.every(n => typeof n === "number" && Number.isFinite(n));
  if (world?.version !== 1 || !Array.isArray(world.pieces) || !number(world.width, world.height, world.haze)) return ["world.json is not a Kinema cutout world."];
  for (const p of world.pieces) {
    if (!IDENT.test(p.id) || seen.has(p.id)) out.push(`"${p.id}" cannot be a name here: a name is letters and digits, and is used once.`);
    seen.add(p.id);
    if (!drawings[p.drawing]) out.push(`There is no drawing called ${p.drawing} in the art folder (for ${p.label}).`);
    if (!Array.isArray(p.at) || p.at.length !== 3 || !number(...p.at, p.height, p.turn) || p.height <= 0) out.push(`${p.label} has no proper place or size.`);
    if (!["turns", "wall", "box", "lies"].includes(p.stands)) out.push(`${p.label} does not say how it stands.`);
  }
  return out;
}
