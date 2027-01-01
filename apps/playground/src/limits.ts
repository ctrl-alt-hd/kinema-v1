// Read-outs for the diagnostics panel: camera roll, the move in progress, and
// notices for the known limits of the language. Pure functions, no DOM and no Three.js.
// Nothing here changes behaviour; it only describes what the player is doing.

import type { IRMove, IRScene } from "@kinema/compiler";
import type { CameraSample } from "@kinema/runtime-three";
import { EASINGS } from "@kinema/runtime-three";

type V3 = readonly [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const deg = (rad: number) => rad * 180 / Math.PI;

/** One scene's camera lane, and where the camera is at a time in that scene. */
export type Shot = Pick<IRScene, "camera" | "duration">;
export type CameraAt = (t: number) => CameraSample;

/** The view is treated as vertical within about 0.03 degrees of straight up or down. */
const VERTICAL = 1 - 1e-7;

export function viewDirection(sample: CameraSample): V3 {
  return norm(sub(sample.target, sample.position));
}

/** Pitch of the view in degrees: 0 is level, +90 straight up, -90 straight down. */
export function pitchOf(sample: CameraSample): number {
  return deg(Math.asin(Math.max(-1, Math.min(1, viewDirection(sample)[1]))));
}

export function isVertical(sample: CameraSample): boolean {
  return Math.abs(viewDirection(sample)[1]) > VERTICAL;
}

/**
 * Roll in degrees: the angle between the camera's actual up vector and the
 * level up vector for this view direction. Returns null when the view is
 * vertical, because no level reference exists there.
 */
export function rollOf(sample: CameraSample, cameraUp: V3): number | null {
  if (isVertical(sample)) return null;
  const forward = viewDirection(sample);
  const worldUp: V3 = [0, 1, 0];
  const k = dot(worldUp, forward);
  const levelUp = norm([worldUp[0] - forward[0] * k, worldUp[1] - forward[1] * k, worldUp[2] - forward[2] * k]);
  const roll = deg(Math.atan2(dot(cross(levelUp, cameraUp), forward), dot(levelUp, cameraUp)));
  return Math.abs(roll) < 1e-9 ? 0 : roll;
}

/** The move in effect at time t, or null before the first / after the last. */
export function moveAt(shot: Shot, t: number): IRMove | null {
  const moves = shot.camera.moves;
  for (const m of moves) if (t >= m.start && t < m.end) return m;
  return t >= shot.duration && moves.length > 0 ? moves[moves.length - 1] : null;
}

export interface Notice {
  level: "info" | "warn";
  text: string;
}

/** Notices for the known limits that apply at time t. */
export function describeLimits(shot: Shot, cameraAt: CameraAt, t: number, overrides: string[]): Notice[] {
  const notices: Notice[] = [];
  const sample = cameraAt(t);

  // In a loop the script does say what is up.
  if (isVertical(sample) && sample.up[1] === 1) {
    notices.push({
      level: "warn",
      text: `Looking straight ${viewDirection(sample)[1] < 0 ? "down" : "up"}. Position, target and FOV are exact, ` +
        "but the spec does not define roll here: what you see is the roll Three.js picks, and another engine could differ.",
    });
  }

  // Tilt is not clamped: find a tilt, not yet superseded by a cut that re-aims,
  // that has carried the view past vertical by time t.
  let flipped: IRMove | null = null;
  for (const m of shot.camera.moves) {
    if (m.start > t) break;
    if (m.type === "cut" && m.lookAt) flipped = null;
    if (m.type !== "tilt" || m.duration <= 0) continue;
    const progress = EASINGS[m.ease](Math.min(1, (t - m.start) / m.duration));
    const signed = (m.direction === "up" ? 1 : -1) * m.rate * m.duration * progress;
    if (Math.abs(pitchOf(cameraAt(m.start)) + signed) > 90) flipped = m;
  }
  if (flipped) {
    notices.push({
      level: "warn",
      text: `Tilt ${flipped.id} has passed vertical. Tilt is not clamped: the look-at point goes over the top, ` +
        "and a look-at camera then snaps upright facing the other way instead of going upside-down.",
    });
  }

  if (overrides.length > 0) {
    notices.push({
      level: "info",
      text: `Anchor overrides active for ${overrides.join(", ")}. Positions follow the overrides; ` +
        `timing stays as compiled (${shot.duration}s), so speed-based moves no longer travel at their preset speed.`,
    });
  }
  return notices;
}
