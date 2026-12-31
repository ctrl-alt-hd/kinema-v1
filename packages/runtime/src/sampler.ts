// Engine-agnostic camera sampler for Kinema IR.
//
// createSampler() walks the IR once to resolve the camera state at every move
// boundary, using the same geometry functions as the compiler. sampleAt(t) is
// then a pure function of t: no clock, no accumulated state, no dependence on
// frame rate or on the order in which times are sampled.

import { geometry } from "@kinema/compiler";
import type { IR, IRMove } from "@kinema/compiler";
import type { Vec3, Ease } from "@kinema/parser";

const { sub, add, scale, normalize, dist, orbitPosition, panLookAt, tiltLookAt, pushPullDistances, zoomFov, rightOf } = geometry;

export interface CameraSample {
  /** Camera position in meters. */
  position: Vec3;
  /** The point the camera looks at. */
  target: Vec3;
  /** Vertical field of view in degrees. */
  fov: number;
}

export interface Sampler {
  /** Total duration in seconds. */
  readonly duration: number;
  /** Camera state at time t (seconds). t is held to [0, duration]. */
  sampleAt(t: number): CameraSample;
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

export interface State {
  position: Vec3;
  /** Look-at point, or null for a camera with no look-at target. */
  lookAt: Vec3 | null;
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
        position: anchors[move.target],
        lookAt: move.lookAt ? anchors[move.lookAt] : from.lookAt,
        fov: from.fov,
      };

    case "orbit":
      // Counter-clockwise seen from above, about the vertical axis through the anchor.
      return { ...from, position: orbitPosition(from.position, anchors[move.around], move.rate * move.duration * u) };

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
      const to = anchors[move.target];
      return { ...from, position: add(from.position, scale(sub(to, from.position), u)) };
    }

    // Kinema 1.0. A 0.1.0 document never contains these.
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
      // A shake is added on top of the pose (see sampler-v1) and leaves no trace when it ends.
      return from;
  }
}

/**
 * Builds a sampler for compiled Kinema IR.
 * @param anchors Optional overrides for anchor positions, e.g. taken from
 *   objects in the world. Timing stays as compiled: an override moves where a
 *   shot goes, not how long it takes.
 */
export function createSampler(ir: IR, anchors: AnchorMap = {}): Sampler {
  if (ir?.language !== "kinema" || !ir.camera) {
    throw new Error("Kinema: createSampler expects compiled Kinema IR.");
  }
  const points: Record<string, Vec3> = {};
  for (const [name, v] of Object.entries(ir.anchors)) points[name] = toVec3(v, name);
  for (const [name, v] of Object.entries(anchors)) points[name] = toVec3(v, name);

  const need = (name: string | undefined) => {
    if (name !== undefined && !points[name]) throw new Error(`Kinema: IR references unknown anchor "${name}".`);
  };
  need(ir.camera.start.position);
  need(ir.camera.start.lookAt);

  const moves = ir.camera.moves;
  // starts[i] is the state when moves[i] begins; starts[moves.length] is the final state.
  const starts: State[] = [{
    position: points[ir.camera.start.position],
    lookAt: ir.camera.start.lookAt ? points[ir.camera.start.lookAt] : null,
    fov: ir.camera.fov,
  }];
  for (const move of moves) {
    need((move as any).around);
    need((move as any).target);
    need((move as any).lookAt);
    starts.push(advance(move, starts[starts.length - 1], points, 1));
  }
  const duration = ir.duration;

  function stateAt(time: number): State {
    const t = Number.isFinite(time) ? Math.min(Math.max(time, 0), duration) : 0;
    // Every move that has ended by t is applied in full, so a cut at time T is
    // already in effect when sampling exactly T.
    let i = 0;
    while (i < moves.length && t >= moves[i].end) i++;
    if (i === moves.length) return starts[i];
    const move = moves[i];
    if (t <= move.start) return starts[i];
    const ease = "ease" in move ? EASINGS[move.ease] : EASINGS.linear;
    return advance(move, starts[i], points, ease((t - move.start) / move.duration));
  }

  return {
    duration,
    sampleAt(time: number): CameraSample {
      const s = stateAt(time);
      return {
        position: [s.position[0], s.position[1], s.position[2]],
        target: s.lookAt ? [s.lookAt[0], s.lookAt[1], s.lookAt[2]] : add(s.position, FORWARD),
        fov: s.fov,
      };
    },
  };
}
