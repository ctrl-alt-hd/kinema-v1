// Camera state and how each camera move changes it, using the same geometry functions as the
// compiler. Pure functions: no clock and no accumulated state.

import { geometry } from "@kinema/compiler";
import type { IRMove } from "@kinema/compiler";
import type { Vec3, Ease } from "@kinema/parser";

const { sub, add, scale, normalize, dist, orbitPosition, orbitAngles, loopPose, panLookAt, tiltLookAt, pushPullDistances, zoomFov, rightOf } = geometry;

export interface CameraSample {
  /** Camera position in meters. */
  position: Vec3;
  /** The point the camera looks at. */
  target: Vec3;
  /** What is up in the picture: [0, 1, 0], except during a loop. */
  up: Vec3;
  /** Vertical field of view in degrees. */
  fov: number;
}

export type AnchorMap = Record<string, readonly [number, number, number] | { x: number; y: number; z: number }>;

/** Easing curves from spec/presets.md, keyed by IR ease name. */
export const EASINGS: Record<Ease, (t: number) => number> = {
  smoothstep: t => t * t * (3 - 2 * t),
  linear: t => t,
  "ease-in": t => t * t * t,
  "ease-out": t => 1 - (1 - t) ** 3,
  snap: t => (t > 0 ? 1 : 0),
};

// With no look-at target the camera faces -Z, the Three.js default.
export const FORWARD: Vec3 = [0, 0, -1];

export const UP: Vec3 = [0, 1, 0];

export interface State {
  position: Vec3;
  /** Look-at point, or null for a camera with no look-at target. */
  lookAt: Vec3 | null;
  up: Vec3;
  fov: number;
}

export function toVec3(v: AnchorMap[string], name: string): Vec3 {
  const out: Vec3 = Array.isArray(v) ? [v[0], v[1], v[2]] : [(v as any).x, (v as any).y, (v as any).z];
  if (!out.every(n => typeof n === "number" && Number.isFinite(n))) {
    throw new Error(`Kinema: anchor "${name}" is not a finite [x, y, z] point.`);
  }
  return out;
}

/** State of `move` at eased progress u in [0, 1], starting from `from`. */
export function advance(move: IRMove, from: State, anchors: Record<string, Vec3>, u: number): State {
  switch (move.type) {
    case "hold":
      return from;

    case "cut":
      return u <= 0 ? from : {
        ...from,
        position: anchors[move.target],
        lookAt: move.lookAt ? anchors[move.lookAt] : from.lookAt,
      };

    case "orbit":
      return { ...from, position: orbitPosition(from.position, anchors[move.around], orbitAngles(move), u) };

    case "loop":
      // It ends exactly where it began.
      if (!from.lookAt || u <= 0 || u >= 1) return from;
      return { ...from, ...loopPose(from.position, from.lookAt, anchors[move.around], move.direction, u) };

    case "push_in":
    case "pull_out": {
      if (!from.lookAt) return from;
      const d = dist(from.position, from.lookAt);
      if (d < 1e-9) return from;
      const { start, end } = pushPullDistances(d, move.type, move.rate * move.duration);
      const away = normalize(sub(from.position, from.lookAt));
      return { ...from, position: add(from.lookAt, scale(away, start + (end - start) * u)) };
    }

    case "pan": {
      if (!from.lookAt) return from;
      const angle = (move.direction === "left" ? 1 : -1) * move.rate * move.duration * u;
      return { ...from, lookAt: panLookAt(from.position, from.lookAt, angle) };
    }

    case "tilt": {
      if (!from.lookAt) return from;
      const angle = (move.direction === "up" ? 1 : -1) * move.rate * move.duration * u;
      return { ...from, lookAt: tiltLookAt(from.position, from.lookAt, angle) };
    }

    case "zoom": {
      const end = zoomFov(from.fov, (move.direction === "in" ? -1 : 1) * move.rate * move.duration);
      return { ...from, fov: from.fov + (end - from.fov) * u };
    }

    case "fly_to":
    case "rise_to":
    case "descend_to": {
      const to = anchors[move.target], seen = from.lookAt ?? add(from.position, FORWARD);
      return { ...from, position: add(from.position, scale(sub(to, from.position), u)),
        // The point it looks at travels in a straight line too.
        lookAt: move.lookAt ? add(seen, scale(sub(anchors[move.lookAt], seen), u)) : from.lookAt };
    }

    case "fall_to": {
      // From rest under gravity: distance grows with the square of time.
      const to = anchors[move.target];
      return { ...from, position: add(from.position, scale(sub(to, from.position), u * u)) };
    }

    case "slide": {
      const offset = scale(rightOf(from.position, from.lookAt), (move.direction === "right" ? 1 : -1) * move.rate * move.duration * u);
      return { ...from, position: add(from.position, offset), lookAt: from.lookAt ? add(from.lookAt, offset) : null };
    }

    case "shake":
      // A shake is added on top of the pose (see sampler.ts) and leaves no trace when it ends.
      return from;
  }
}
