// Camera geometry shared by the compiler (to resolve end states and computed
// durations) and by runtimes (to sample the camera between them). Keeping one
// implementation is what makes a runtime agree with the compiler exactly.
import type { Vec3 } from "@kinema/parser";
import { DEFAULTS } from "./presets.js";

// --- Vector math ---
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0]*s, a[1]*s, a[2]*s];
export const dot = (a: Vec3, b: Vec3) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1]*b[2] - a[2]*b[1],
  a[2]*b[0] - a[0]*b[2],
  a[0]*b[1] - a[1]*b[0],
];
export const length = (a: Vec3) => Math.sqrt(dot(a, a));
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l < 1e-9 ? [0, 0, 0] : scale(a, 1 / l);
};
export const dist = (a: Vec3, b: Vec3) => length(sub(a, b));

// Rotate v around the Y axis through origin, by angle in degrees (right-handed).
export function rotateY(v: Vec3, angleDeg: number): Vec3 {
  const r = angleDeg * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return [v[0]*c + v[2]*s, v[1], -v[0]*s + v[2]*c];
}

export interface OrbitAngles {
  /** Degrees around the vertical axis: positive is counter-clockwise seen from above, the camera's right. */
  turn: number;
  /** Degrees over the top: positive is up. */
  climb: number;
}

/** The angles an orbit covers, from its IR move or from the same fields of a statement. */
export function orbitAngles(m: { direction?: string; angle?: number; climb?: number; rate?: number; duration: number }): OrbitAngles {
  const angle = m.angle ?? (m.rate ?? 0) * m.duration;
  if (m.direction === "up") return { turn: 0, climb: angle };
  if (m.direction === "down") return { turn: 0, climb: -angle };
  return { turn: m.direction === "left" ? -angle : angle, climb: m.climb ?? 0 };
}

/** Degrees above (or below, when negative) the level of `center` at which `p` stands. */
export const elevationOf = (p: Vec3, center: Vec3) => {
  const v = sub(p, center);
  return (Math.atan2(v[1], Math.hypot(v[0], v[2])) * 180) / Math.PI;
};

/** `u` of the way through an orbit that began at `p`. The distance to `center` never changes. */
export function orbitPosition(p: Vec3, center: Vec3, { turn, climb }: OrbitAngles, u = 1): Vec3 {
  const v = sub(p, center);
  if (climb === 0) return add(center, rotateY(v, turn * u));
  const from = elevationOf(p, center);
  const limit = DEFAULTS.ORBIT_MAX_ELEVATION;
  const to = Math.max(-limit, Math.min(limit, from + climb));
  const elevation = ((from + (to - from) * u) * Math.PI) / 180;
  const heading = Math.atan2(v[0], v[2]) + (turn * u * Math.PI) / 180;
  const r = length(v), level = r * Math.cos(elevation);
  return add(center, [level * Math.sin(heading), r * Math.sin(elevation), level * Math.cos(heading)]);
}

/** Turns `v` about the unit vector `axis`, by an angle in degrees (right-handed). */
export function rotateAbout(v: Vec3, axis: Vec3, angleDeg: number): Vec3 {
  const r = (angleDeg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return add(add(scale(v, c), scale(cross(axis, v), s)), scale(axis, dot(axis, v) * (1 - c)));
}

/** What is up in the picture of an upright camera that looks from `p` to `l`. Straight down that is -z, straight up +z. */
export function uprightUp(p: Vec3, l: Vec3): Vec3 {
  const back = normalize(sub(p, l)), across = normalize(cross([0, 1, 0], back));
  return length(back) < 1e-9 ? [0, 1, 0] : normalize(cross(back, length(across) < 1e-9 ? [1, 0, 0] : across));
}

/** `u` of the way through a loop: the whole camera turns around `center` as one piece, along the circle that passes straight above it. */
export function loopPose(p: Vec3, l: Vec3, center: Vec3, direction: "up" | "down", u: number): { position: Vec3; lookAt: Vec3; up: Vec3 } {
  const v = sub(p, center), heading = Math.atan2(v[0], v[2]), angle = (direction === "up" ? 360 : -360) * u;
  const axis: Vec3 = [-Math.cos(heading), 0, Math.sin(heading)];
  const turn = (w: Vec3) => rotateAbout(w, axis, angle);
  return { position: add(center, turn(v)), lookAt: add(center, turn(sub(l, center))), up: turn(uprightUp(p, l)) };
}

export function panLookAt(p: Vec3, l: Vec3, angleDeg: number): Vec3 {
  const v = sub(l, p);
  return add(p, rotateY(v, angleDeg));
}

export function tiltLookAt(p: Vec3, l: Vec3, angleDeg: number): Vec3 {
  const distance = length(sub(l, p));
  const dir = normalize(sub(l, p));
  if (length(dir) < 1e-9) return l;
  const up: Vec3 = [0, 1, 0];
  const right = normalize(cross(dir, up));
  const r = angleDeg * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  // Rodrigues: v' = v cos + (k × v) sin + k (k·v)(1 - cos)
  const kxv = cross(right, dir);
  const kdv = dot(right, dir);
  const newDir: Vec3 = add(
    add(scale(dir, c), scale(kxv, s)),
    scale(right, kdv * (1 - c)),
  );
  // Keep the distance to the look-at point, as pan does.
  return add(p, scale(normalize(newDir), distance));
}


/**
 * Start and end distance to the look-at point for a push in / pull out that
 * covers `fraction` of the starting distance. Both are held at the minimum
 * distance, so the camera never reaches or passes its target.
 */
export function pushPullDistances(d: number, kind: "push_in" | "pull_out", fraction: number): { start: number; end: number } {
  const start = Math.max(d, DEFAULTS.MIN_DISTANCE);
  const end = kind === "push_in" ? start * (1 - fraction) : start * (1 + fraction);
  return { start, end: Math.max(end, DEFAULTS.MIN_DISTANCE) };
}

/** FOV after a zoom of `degrees` (positive = zoom out), held to the valid range. */
export function zoomFov(fov: number, degrees: number): number {
  return Math.max(DEFAULTS.FOV_MIN, Math.min(DEFAULTS.FOV_MAX, fov + degrees));
}

// --- Kinema 1.0 additions ---

/** Gravity in m/s², used to time "fall" and "drop". */
export const GRAVITY = 9.81;

/** Seconds a fall of `height` meters takes from rest. */
export const fallDuration = (height: number) => Math.sqrt((2 * height) / GRAVITY);

/**
 * The camera's right-hand direction: horizontal, at a right angle to where it looks.
 * A camera that looks straight up or down has no such direction; +x stands in.
 */
export function rightOf(position: Vec3, lookAt: Vec3 | null): Vec3 {
  const forward: Vec3 = lookAt ? sub(lookAt, position) : [0, 0, -1];
  const right = normalize(cross(forward, [0, 1, 0]));
  return length(right) < 1e-9 ? [1, 0, 0] : right;
}

/** Offset of a camera shake of `amplitude` meters, `seconds` into a shake that lasts `duration` seconds. */
export function shakeOffset(amplitude: number, seconds: number, duration: number): Vec3 {
  if (seconds <= 0 || seconds >= duration) return [0, 0, 0];
  // Rises from nothing and settles back to nothing, so a shake never makes the camera jump.
  const envelope = Math.sin((Math.PI * seconds) / duration);
  const wave = (hz: number, phase: number) => amplitude * envelope * Math.sin(2 * Math.PI * hz * seconds + phase);
  return [wave(7, 0), wave(9, 1), wave(5, 2)];
}

/** Height above the resting position `u` of the way through a bounce of `hops` hops, each lower than the last. */
export const bounceHeight = (height: number, hops: number, u: number) => height * (1 - u) * Math.abs(Math.sin(Math.PI * hops * u));

/** Degrees away from the resting direction `u` of the way through a wobble of `swings` swings, each smaller than the last. */
export const wobbleAngle = (angle: number, swings: number, u: number) => angle * (1 - u) * Math.sin(2 * Math.PI * swings * u);
