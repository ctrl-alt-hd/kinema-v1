// Engine-agnostic sampler for Kinema IR 1.0.0 (draft spec, spec/v1.0).
//
// Like the v0.1 sampler it resolves every lane once and then answers
// sampleAt(t) as a pure function of t. Camera moves use the same advance()
// as v0.1, so a v0.1 script samples identically through either sampler.

import { geometry } from "@kinema/compiler";
import type { IR, IRV1, IRScene, IRMove, IRObjectAction, IRLightAction, IRSoundAction } from "@kinema/compiler";
import type { Vec3, Ease } from "@kinema/parser";
import { EASINGS, FORWARD, advance, toVec3 } from "./sampler.js";
import type { AnchorMap, CameraSample, State } from "./sampler.js";

export interface ObjectSample {
  /** Position in meters, or null when the script never placed the object: leave it where the world has it. */
  position: Vec3 | null;
  /** Degrees turned about the vertical axis since the scene began, counter-clockwise seen from above. */
  rotation: number;
  /** Size in percent of the size the world gave the object. */
  scale: number;
  visible: boolean;
}
export interface LightSample {
  /** Percent of the light's authored intensity. */
  level: number;
}
export interface SoundSample {
  /** Percent. */
  volume: number;
  playing: boolean;
  /** Scene time at which the sound last started, or null when stopped. */
  startedAt: number | null;
}

export interface SampleV1 {
  /** Index and name of the scene that contains this time. */
  sceneIndex: number;
  scene: string;
  /** Seconds since that scene began. */
  sceneTime: number;
  camera: CameraSample;
  objects: Record<string, ObjectSample>;
  lights: Record<string, LightSample>;
  sounds: Record<string, SoundSample>;
  /** Set while a fade is running: `progress` goes 0 → 1 as the previous scene's last frame fades out. */
  transition: { type: "fade"; progress: number } | null;
}

export interface Marker {
  name: string;
  scene: string;
  sceneIndex: number;
  /** File time in seconds. */
  time: number;
  /** Position among all cues and gates of the file, in source order: it orders those that share an instant. */
  order: number;
}

export interface SamplerV1 {
  readonly duration: number;
  readonly scenes: readonly { name: string; start: number; end: number }[];
  /** Cues and gates in file time, in order. */
  readonly cues: readonly Marker[];
  readonly waits: readonly Marker[];
  /** Every object, light and sound name any scene declares. */
  readonly subjects: { objects: string[]; lights: string[]; sounds: string[] };
  sampleAt(t: number): SampleV1;
  /** State of one scene at a time measured from its own start, held to [0, its duration]. */
  sampleScene(index: number, sceneTime: number): SampleV1;
}

export interface SamplerV1Options {
  /** Anchor position overrides, applied in every scene that declares the anchor. */
  anchors?: AnchorMap;
  /** Where the world has each object, for objects a scene declares without "at". */
  objectPositions?: AnchorMap;
}

type Timed = { start: number; end: number; duration: number; ease?: Ease };

/** A lane: actions in start order on one channel, each continuing from the state the previous one left. */
function lane<A extends Timed, St>(actions: A[], initial: St, step: (a: A, from: St, u: number) => St): (t: number) => St {
  const starts: St[] = [initial];
  for (const a of actions) starts.push(step(a, starts[starts.length - 1], 1));
  return (t: number) => {
    // Every action that has ended by t is applied in full, so an instant at time T is in effect at exactly T.
    let i = 0;
    while (i < actions.length && t >= actions[i].end) i++;
    if (i === actions.length) return starts[i];
    const a = actions[i];
    if (t <= a.start) return starts[i];
    return step(a, starts[i], (a.ease ? EASINGS[a.ease] : EASINGS.linear)((t - a.start) / a.duration));
  };
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerp3 = (a: Vec3, b: Vec3, u: number): Vec3 => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];

/** Wraps a v0.1 IR document as a one-scene 1.0.0 document (SPEC v1.0 §11.3). */
export function toV1(ir: IR | IRV1): IRV1 {
  if ((ir as IRV1).scenes) return ir as IRV1;
  const old = ir as IR;
  return {
    language: "kinema", spec: "1.0.0", duration: old.duration,
    scenes: [{
      name: old.scene, ...(old.world ? { world: old.world } : {}), start: 0, end: old.duration, duration: old.duration,
      transition: { type: "cut", duration: 0 }, anchors: old.anchors, camera: old.camera,
      ...(old.constraints ? { constraints: old.constraints } : {}),
    }],
  };
}

function sceneSampler(scene: IRScene, options: SamplerV1Options) {
  const points: Record<string, Vec3> = {};
  for (const [name, v] of Object.entries(scene.anchors)) points[name] = toVec3(v, name);
  for (const [name, v] of Object.entries(options.anchors ?? {})) if (points[name]) points[name] = toVec3(v, name);
  const need = (name: string | undefined) => {
    if (name !== undefined && !points[name]) throw new Error(`Kinema: scene "${scene.name}" references unknown anchor "${name}".`);
  };
  need(scene.camera.start.position);
  need(scene.camera.start.lookAt);
  for (const m of scene.camera.moves) { need((m as any).around); need((m as any).target); need((m as any).lookAt); }

  // Camera: pose and field of view are separate channels (SPEC v1.0 §7.1).
  const initial: State = {
    position: points[scene.camera.start.position],
    lookAt: scene.camera.start.lookAt ? points[scene.camera.start.lookAt] : null,
    fov: scene.camera.fov,
  };
  const step = (m: IRMove, from: State, u: number) => advance(m, from, points, u);
  const pose = lane(scene.camera.moves.filter(m => m.type !== "zoom" && m.type !== "hold" && m.type !== "shake"), initial, step);
  const fov = lane(scene.camera.moves.filter(m => m.type === "zoom"), initial, step);
  const shakes = scene.camera.moves.filter(m => m.type === "shake");
  const shake = (t: number): Vec3 => {
    const m = shakes.find(x => t > x.start && t < x.end);
    return m ? geometry.shakeOffset(m.amplitude, t - m.start, m.duration) : [0, 0, 0];
  };

  const objects = Object.entries(scene.objects ?? {}).map(([name, o]) => {
    if (o.at !== undefined) need(o.at);
    for (const a of o.actions) if (a.type === "move_to" || a.type === "drop_to") need(a.target);
    const world = options.objectPositions?.[name];
    const start: Vec3 | null = o.at !== undefined ? points[o.at] : world ? toVec3(world, name) : null;
    const of = <T extends IRObjectAction["type"]>(...types: T[]) => o.actions.filter(a => (types as string[]).includes(a.type)) as Extract<IRObjectAction, { type: T }>[];
    return {
      name,
      // With no known start, an object jumps to its target when the move ends; it cannot be interpolated.
      position: lane(of("move_to", "drop_to", "bounce"), start, (a, from: Vec3 | null, u) => {
        if (a.type === "bounce") return from && u < 1 ? [from[0], from[1] + geometry.bounceHeight(a.height, a.hops, u), from[2]] as Vec3 : from;
        // A drop starts from rest: distance grows with the square of time.
        const along = a.type === "drop_to" ? u * u : u;
        return from ? lerp3(from, points[a.target], along) : u >= 1 ? points[a.target] : null;
      }),
      rotation: lane(of("spin", "wobble"), 0, (a, from: number, u) =>
        a.type === "wobble" ? from + (u < 1 ? geometry.wobbleAngle(a.angle, a.swings, u) : 0) : from + a.rate * a.duration * u),
      scale: lane(of("scale"), 100, (a, _from: number, u) => lerp(a.from, a.to, u)),
      visible: lane(of("show", "hide"), o.visible, (a, from: boolean, u) => (u >= 1 ? a.type === "show" : from)),
    };
  });
  const lights = Object.entries(scene.lights ?? {}).map(([name, l]) => ({
    name,
    level: lane(l.actions as IRLightAction[], l.level, (a, _from: number, u) => lerp(a.from, a.to, u)),
  }));
  const sounds = Object.entries(scene.sounds ?? {}).map(([name, s]) => {
    const of = <T extends IRSoundAction["type"]>(...types: T[]) => s.actions.filter(a => (types as string[]).includes(a.type)) as Extract<IRSoundAction, { type: T }>[];
    return {
      name,
      volume: lane(of("volume"), s.volume, (a, _from: number, u) => lerp(a.from, a.to, u)),
      startedAt: lane(of("play", "stop"), null as number | null, (a, from, u) => (u >= 1 ? (a.type === "play" ? a.start : null) : from)),
    };
  });

  return (t: number): Omit<SampleV1, "sceneIndex" | "scene" | "sceneTime" | "transition"> => {
    const p = pose(t);
    const j = shake(t);
    return {
      camera: {
        position: [p.position[0] + j[0], p.position[1] + j[1], p.position[2] + j[2]],
        target: p.lookAt ? [p.lookAt[0], p.lookAt[1], p.lookAt[2]] : [p.position[0] + FORWARD[0], p.position[1] + FORWARD[1], p.position[2] + FORWARD[2]],
        fov: fov(t).fov,
      },
      objects: Object.fromEntries(objects.map(o => {
        const at = o.position(t);
        return [o.name, { position: at ? [at[0], at[1], at[2]] as Vec3 : null, rotation: o.rotation(t), scale: o.scale(t), visible: o.visible(t) }];
      })),
      lights: Object.fromEntries(lights.map(l => [l.name, { level: l.level(t) }])),
      sounds: Object.fromEntries(sounds.map(s => {
        const startedAt = s.startedAt(t);
        return [s.name, { volume: s.volume(t), playing: startedAt !== null, startedAt }];
      })),
    };
  };
}

/** Builds a sampler for Kinema IR 1.0.0. A v0.1 IR document is accepted and treated as one scene. */
export function createSamplerV1(input: IR | IRV1, options: SamplerV1Options = {}): SamplerV1 {
  if (input?.language !== "kinema") throw new Error("Kinema: createSamplerV1 expects compiled Kinema IR.");
  const ir = toV1(input);
  const samplers = ir.scenes.map(s => sceneSampler(s, options));
  const duration = ir.duration;
  const all = ir.scenes.flatMap((s, sceneIndex) =>
    (s.events ?? []).map(e => ({ type: e.type, name: e.name, scene: s.name, sceneIndex, time: s.start + e.time })))
    .map((e, order) => ({ ...e, order }));
  const markers = (type: "cue" | "wait"): Marker[] => all.filter(e => e.type === type).map(({ type: _type, ...m }) => m);
  const names = (key: "objects" | "lights" | "sounds") => [...new Set(ir.scenes.flatMap(s => Object.keys(s[key] ?? {})))];

  return {
    duration,
    scenes: ir.scenes.map(s => ({ name: s.name, start: s.start, end: s.end })),
    cues: markers("cue"),
    waits: markers("wait"),
    subjects: { objects: names("objects"), lights: names("lights"), sounds: names("sounds") },
    sampleAt(time: number): SampleV1 {
      const t = Number.isFinite(time) ? Math.min(Math.max(time, 0), duration) : 0;
      // A scene owns [start, end); the last scene also owns the final instant.
      let i = 0;
      while (i < ir.scenes.length - 1 && t >= ir.scenes[i].end) i++;
      return sampleScene(i, t - ir.scenes[i].start);
    },
    sampleScene,
  };

  function sampleScene(i: number, time: number): SampleV1 {
    const scene = ir.scenes[i];
    if (!scene) throw new Error(`Kinema: there is no scene ${i}.`);
    const sceneTime = Number.isFinite(time) ? Math.min(Math.max(time, 0), scene.duration) : 0;
    const fade = scene.transition.type === "fade" && sceneTime < scene.transition.duration;
    return {
      sceneIndex: i, scene: scene.name, sceneTime,
      ...samplers[i](sceneTime),
      transition: fade ? { type: "fade", progress: sceneTime / scene.transition.duration } : null,
    };
  }
}
