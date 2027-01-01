// Resolution of camera statements: hold, cut and moves.

import type { Statement, Vec3, Speed, Diagnostic } from "@kinema/parser";
import type { IRMove, IRAbsolute } from "./types.js";
import { PRESETS, DEFAULTS } from "./presets.js";
import {
  sub, add, scale, normalize, dist, orbitPosition, orbitAngles, elevationOf, panLookAt, tiltLookAt, pushPullDistances,
  rightOf, fallDuration, GRAVITY,
} from "./geometry.js";

// Round to 6 decimals for stable, deterministic IR.
export const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function err(code: string, line: number, column: number, message: string, suggestedFix?: string): Diagnostic {
  return { code, severity: "error", line, column, message, suggestedFix };
}

export interface CameraState {
  anchors: Record<string, Vec3>;
  noCuts: boolean;
  position: Vec3;
  lookAt: Vec3 | null;
}

export type CameraStatement =
  Extract<Statement, { kind: "hold" | "cut" | "push_in" | "pull_out" | "orbit" | "loop" | "pan" | "tilt" | "zoom" | "fly_to" | "rise_to" | "descend_to" | "fall_to" | "slide" | "shake" }>;

const CAMERA_KINDS = ["hold", "cut", "push_in", "pull_out", "orbit", "loop", "pan", "tilt", "zoom", "fly_to", "rise_to", "descend_to", "fall_to", "slide", "shake"];

export function isCameraStatement(s: { kind: string }): s is CameraStatement {
  return CAMERA_KINDS.includes(s.kind);
}

/** The channel a camera statement occupies (SPEC §7.1). */
export const cameraChannel = (kind: string) => (kind === "zoom" ? "fov" : kind === "shake" ? "shake" : "pose");

const unknownAnchor = (name: string, s: { line: number; column: number }) => err("K001", s.line, s.column,
  `Unknown anchor "${name}".`,
  `Declare "anchor ${name} at <x> <y> <z>" or use a declared anchor.`);

export const notBelow = (verb: string, what: string, target: string, s: { line: number; column: number }) => err("K022", s.line, s.column,
  `${what} cannot ${verb} to "${target}": it is not lower than where ${what === "The camera" ? "the camera" : "the object"} is.`,
  `Pick an anchor that is lower, or use "${verb === "fall" ? "fly" : "move"} ... to ${target}" for a move that is not a fall.`);

/**
 * Resolves one camera statement starting at `start`. On success it updates the
 * camera state and returns the IR move with its unrounded end time. On failure
 * it reports a diagnostic and returns null; no id is consumed.
 */
export function resolveCamera(
  s: Statement, st: CameraState, start: number, nextId: () => string, diagnostics: Diagnostic[],
): { move: IRMove; end: number } | null {
  if (!isCameraStatement(s)) return null;
  const { anchors } = st;

  if ("duration" in s && s.duration !== undefined && s.duration <= 0) {
    diagnostics.push(err("K006", s.line, s.column,
      `Duration must be greater than zero.`,
      `Use a positive duration such as "for 1s".`));
    return null;
  }

  if (s.kind === "hold") {
    return { move: { id: nextId(), type: "hold", duration: s.duration, start, end: start + s.duration }, end: start + s.duration };
  }

  if (s.kind === "cut") {
    if (st.noCuts) {
      diagnostics.push(err("K002", s.line, s.column,
        `Cut is not allowed because "no cuts" is declared.`,
        `Remove the cut, or remove "no cuts" from the file.`));
      return null;
    }
    if (anchors[s.target] === undefined) { diagnostics.push(unknownAnchor(s.target, s)); return null; }
    if (s.lookAt !== undefined && anchors[s.lookAt] === undefined) { diagnostics.push(unknownAnchor(s.lookAt, s)); return null; }
    st.position = [...anchors[s.target]] as Vec3;
    if (s.lookAt) st.lookAt = [...anchors[s.lookAt]] as Vec3;
    return {
      move: { id: nextId(), type: "cut", target: s.target, ...(s.lookAt ? { lookAt: s.lookAt } : {}), duration: 0, start, end: start },
      end: start,
    };
  }

  // Each call site spells out one variant of IRMove; the emitted IR is schema-checked by the caller.
  const timed = (move: Record<string, unknown>, duration: number) =>
    ({ move: { id: nextId(), ...move, start, end: start + duration } as unknown as IRMove, end: start + duration });

  if (s.kind === "push_in" || s.kind === "pull_out") {
    if (!st.lookAt) {
      diagnostics.push(err("K004", s.line, s.column,
        `Relative push/pull requires a look-at target.`,
        `Add "camera look at <anchor>" or "keep <anchor> centered" before the move.`));
      return null;
    }
    const d = dist(st.position, st.lookAt);
    if (d < 1e-9) {
      // No direction to move along: the camera sits exactly on its target.
      diagnostics.push(err("K005", s.line, s.column,
        `Camera position is within ${DEFAULTS.MIN_DISTANCE} m of the look-at target.`,
        `Move the camera away from the target, or choose a different target.`));
      return null;
    }
    const w002 = (value: number) => diagnostics.push({
      code: "W002", severity: "warning",
      line: s.line, column: s.column,
      message: `Camera distance to target is ${r6(value)} m; clamped to ${DEFAULTS.MIN_DISTANCE} m.`,
      suggestedFix: `Keep the camera at least ${DEFAULTS.MIN_DISTANCE} m from the look-at target.`,
    });
    const away = normalize(sub(st.position, st.lookAt));
    const rate = PRESETS.push_pull[s.speed];
    const fraction = rate * s.duration;
    const distances = pushPullDistances(d, s.kind, fraction);
    // Start state is adjusted before computation (errors.md W002).
    if (d < distances.start) w002(d);
    // The push would reach or pass the target: stop at the minimum distance.
    const unclamped = s.kind === "push_in" ? distances.start * (1 - fraction) : distances.start * (1 + fraction);
    if (unclamped < distances.end) w002(unclamped);
    st.position = add(st.lookAt, scale(away, distances.end));
    return timed({ type: s.kind, speed: s.speed, rate, unit: "fraction/s", duration: s.duration, ease: s.ease }, s.duration);
  }

  if (s.kind === "orbit") {
    if (anchors[s.around] === undefined) { diagnostics.push(unknownAnchor(s.around, s)); return null; }
    if (!st.lookAt) {
      diagnostics.push(err("K004", s.line, s.column,
        `Orbit requires a look-at target.`,
        `Add "camera look at <anchor>" or "keep <anchor> centered" before the orbit.`));
      return null;
    }
    if ((s.angle ?? 1) <= 0 || (s.climb?.degrees ?? 1) <= 0) {
      diagnostics.push(err("K023", s.line, s.column,
        `An angle must be greater than zero.`,
        `Use a positive number, and "left", "right", "up", "down", "rising" or "lowering" to say which way.`));
      return null;
    }
    if (s.angle !== undefined && s.speed !== undefined && s.duration !== undefined) {
      diagnostics.push(err("K007", s.line, s.column,
        `An orbit "by <N> degrees" takes either a speed or "for <duration>", not both.`,
        `Remove one of the speed or duration.`));
      return null;
    }
    const center = anchors[s.around];
    const rate = s.speed && PRESETS.orbit[s.speed];
    const duration = s.duration ?? s.angle! / rate!;
    const climb = s.climb && (s.climb.way === "rising" ? 1 : -1) * s.climb.degrees;
    const angles = orbitAngles({ direction: s.direction, angle: s.angle, climb, rate, duration });
    const climbed = elevationOf(st.position, center) + angles.climb;
    if (angles.climb !== 0 && Math.abs(climbed) > DEFAULTS.ORBIT_MAX_ELEVATION) diagnostics.push({
      code: "W005", severity: "warning", line: s.line, column: s.column,
      message: `The orbit would pass straight ${climbed > 0 ? "above" : "below"} "${s.around}"; it stops there.`,
      suggestedFix: `Use fewer degrees or less time, or go around with "orbit left" or "orbit right".`,
    });
    st.position = orbitPosition(st.position, center, angles);
    return timed({
      type: "orbit", around: s.around,
      ...(s.direction ? { direction: s.direction } : {}), ...(s.angle !== undefined ? { angle: s.angle } : {}), ...(climb !== undefined ? { climb } : {}),
      ...(s.speed ? { speed: s.speed, rate } : {}), unit: "deg/s", duration, ease: s.ease,
    }, duration);
  }

  if (s.kind === "loop") {
    if (anchors[s.around] === undefined) { diagnostics.push(unknownAnchor(s.around, s)); return null; }
    if (!st.lookAt) {
      diagnostics.push(err("K004", s.line, s.column,
        `Loop requires a look-at target.`,
        `Add "camera look at <anchor>" or "keep <anchor> centered" before the loop.`));
      return null;
    }
    if (s.speed !== undefined && s.duration !== undefined) {
      diagnostics.push(err("K007", s.line, s.column,
        `A loop takes either a speed or "for <duration>", not both.`,
        `Remove one of the speed or duration.`));
      return null;
    }
    const rate = s.speed && PRESETS.orbit[s.speed];
    const duration = s.duration ?? 360 / rate!;
    // It ends exactly where it began, the right way up, so the state stays as it is.
    return timed({ type: "loop", around: s.around, direction: s.direction, ...(s.speed ? { speed: s.speed, rate } : {}), unit: "deg/s", duration, ease: s.ease }, duration);
  }

  if (s.kind === "pan" || s.kind === "tilt") {
    if (!st.lookAt) {
      diagnostics.push(err("K004", s.line, s.column,
        `${s.kind === "pan" ? "Pan" : "Tilt"} requires a look-at target.`,
        `Add "camera look at <anchor>" or "keep <anchor> centered" before the move.`));
      return null;
    }
    const rate = PRESETS[s.kind][s.speed];
    const positive = s.direction === "left" || s.direction === "up";
    const angle = (positive ? 1 : -1) * rate * s.duration;
    st.lookAt = s.kind === "pan" ? panLookAt(st.position, st.lookAt, angle) : tiltLookAt(st.position, st.lookAt, angle);
    return timed({ type: s.kind, direction: s.direction, speed: s.speed, rate, unit: "deg/s", duration: s.duration, ease: s.ease }, s.duration);
  }

  if (s.kind === "zoom") {
    const rate = PRESETS.zoom[s.speed];
    return timed({ type: "zoom", direction: s.direction, speed: s.speed, rate, unit: "deg/s", duration: s.duration, ease: s.ease }, s.duration);
  }

  if (s.kind === "slide") {
    const rate = PRESETS.slide[s.speed];
    const offset = scale(rightOf(st.position, st.lookAt), (s.direction === "right" ? 1 : -1) * rate * s.duration);
    st.position = add(st.position, offset);
    if (st.lookAt) st.lookAt = add(st.lookAt, offset);
    return timed({ type: "slide", direction: s.direction, speed: s.speed, rate, unit: "m/s", duration: s.duration, ease: s.ease }, s.duration);
  }

  if (s.kind === "shake") {
    return timed({ type: "shake", speed: s.speed, amplitude: PRESETS.shake[s.speed], unit: "m", duration: s.duration }, s.duration);
  }

  if (s.kind === "fall_to") {
    if (anchors[s.target] === undefined) { diagnostics.push(unknownAnchor(s.target, s)); return null; }
    const height = st.position[1] - anchors[s.target][1];
    if (height < 1e-9) { diagnostics.push(notBelow("fall", "The camera", s.target, s)); return null; }
    const duration = s.duration ?? fallDuration(height);
    st.position = [...anchors[s.target]] as Vec3;
    return timed({ type: "fall_to", target: s.target, ...(s.duration === undefined ? { rate: GRAVITY } : {}), unit: "m/s2", duration }, duration);
  }

  // Absolute moves: fly / rise / descend
  if (anchors[s.target] === undefined) { diagnostics.push(unknownAnchor(s.target, s)); return null; }
  if (s.lookAt !== undefined && anchors[s.lookAt] === undefined) { diagnostics.push(unknownAnchor(s.lookAt, s)); return null; }
  if (s.speed !== undefined && s.duration !== undefined) {
    diagnostics.push(err("K007", s.line, s.column,
      `An absolute move takes either a speed or "for <duration>", not both.`,
      `Remove one of the speed or duration.`));
    return null;
  }
  const target = anchors[s.target];
  let duration: number;
  let rate: number | undefined;
  let speed: Speed | undefined;
  if (s.duration !== undefined) {
    duration = s.duration;
  } else if (s.speed !== undefined) {
    rate = PRESETS.fly[s.speed];
    speed = s.speed;
    duration = dist(st.position, target) / rate;
    if (duration < 1e-9) {
      diagnostics.push(err("K006", s.line, s.column,
        `Duration must be greater than zero.`,
        `The camera is already at "${s.target}"; remove this move or use "hold for <duration>".`));
      return null;
    }
  } else {
    // Parser should have caught this via K012, but defend.
    diagnostics.push(err("K012", s.line, s.column,
      `Absolute move must specify either a speed or "for <duration>".`,
      `Add a speed or a duration.`));
    return null;
  }
  st.position = [...target] as Vec3;
  if (s.lookAt) st.lookAt = [...anchors[s.lookAt]] as Vec3;
  const move: IRAbsolute = {
    id: nextId(),
    type: s.kind,
    target: s.target,
    ...(s.lookAt ? { lookAt: s.lookAt } : {}),
    ...(speed ? { speed } : {}),
    ...(rate !== undefined ? { rate } : {}),
    unit: "m/s",
    duration: r6(duration),
    ease: s.ease,
    start: r6(start),
    end: r6(start + duration),
  };
  return { move, end: start + duration };
}

export function roundMove<M extends { duration: number; start: number; end: number }>(m: M): M {
  const base: any = { ...m };
  base.duration = r6(base.duration);
  base.start = r6(base.start);
  base.end = r6(base.end);
  if ("rate" in base && typeof base.rate === "number") base.rate = r6(base.rate);
  return base as M;
}

export function roundAnchors(a: Record<string, Vec3>): Record<string, Vec3> {
  const out: Record<string, Vec3> = {};
  for (const [k, v] of Object.entries(a)) out[k] = [r6(v[0]), r6(v[1]), r6(v[2])];
  return out;
}
