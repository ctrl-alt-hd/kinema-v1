// Turns a model's answer into a sampled performance, for either condition: the camera, and in set 1.0
// every object, light and sound of the world, plus cues and gates. Both conditions are sampled at the
// same times and scored the same way.

import vm from "node:vm";
import * as THREE from "three";
import { compile, compileV1 } from "@kinema/compiler";
import { createSamplerV1, toV1 } from "@kinema/runtime";
import type { Condition } from "./conditions.js";
import type { BenchPrompt, PromptSet } from "./prompts.js";

type Vec3 = [number, number, number];

/** What a prompt's world holds. Set 0.1 has anchors only. */
export interface World {
  anchors: Record<string, Vec3>;
  /** Object name -> where it starts. */
  objects: Record<string, Vec3>;
  lights: string[];
  sounds: string[];
}

export interface Pose {
  position: Vec3;
  /** Unit view direction. */
  forward: Vec3;
  fov: number;
  /** Every object of the world: position in meters, degrees turned about the vertical axis, visibility. */
  objects: Record<string, { position: Vec3; rotation: number; visible: boolean }>;
  /** Every light of the world: level in percent. */
  lights: Record<string, number>;
  /** Every sound of the world: whether it is playing, and its volume in percent. */
  sounds: Record<string, { playing: boolean; volume: number }>;
}
export interface StageEvent { type: "cue" | "wait"; name: string; time: number }
export interface Trajectory {
  duration: number;
  /** State at time t, clamped to [0, duration]. */
  poseAt(t: number): Pose;
  /** Cues and gates, in order. */
  events: StageEvent[];
}
export type Execution = { ok: true; trajectory: Trajectory } | { ok: false; stage: "parse" | "execute"; error: string };

const unit = (v: number[]): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export function worldOf(prompt: BenchPrompt): World {
  const anchors: Record<string, Vec3> = {};
  for (const line of prompt.anchorLines) {
    const [, name, , x, y, z] = line.split(/\s+/);
    anchors[name] = [Number(x), Number(y), Number(z)];
  }
  const world: World = { anchors, objects: {}, lights: [], sounds: [] };
  for (const line of prompt.subjectLines) {
    const [kind, name, , at] = line.split(/\s+/);
    if (kind === "object") world.objects[name] = anchors[at];
    else if (kind === "light") world.lights.push(name);
    else if (kind === "sound") world.sounds.push(name);
  }
  return world;
}

export function executeKinema(script: string, set: PromptSet, world: World): Execution {
  const result = set === "1.0" ? compileV1(script) : compile(script);
  if (!result.ok) {
    const errors = result.diagnostics.filter(d => d.severity === "error");
    return { ok: false, stage: "parse", error: errors.map(d => `${d.line}:${d.column} ${d.code} ${d.message} Fix: ${d.suggestedFix ?? ""}`).join("\n") };
  }
  const sampler = createSamplerV1(toV1(result.ir!), { objectPositions: world.objects });
  return {
    ok: true,
    trajectory: {
      duration: sampler.duration,
      poseAt(t) {
        const s = sampler.sampleAt(t);
        // A subject the current scene does not declare is as the world has it.
        return {
          position: s.camera.position, forward: unit(s.camera.target.map((v, i) => v - s.camera.position[i])), fov: s.camera.fov,
          objects: Object.fromEntries(Object.entries(world.objects).map(([name, home]) => {
            const o = s.objects[name];
            return [name, o ? { position: o.position ?? home, rotation: o.rotation, visible: o.visible } : { position: home, rotation: 0, visible: true }];
          })),
          lights: Object.fromEntries(world.lights.map(name => [name, s.lights[name]?.level ?? 100])),
          sounds: Object.fromEntries(world.sounds.map(name => [name, { playing: s.sounds[name]?.playing ?? false, volume: s.sounds[name]?.volume ?? 100 }])),
        };
      },
      events: [...sampler.cues.map(c => ({ type: "cue" as const, ...c })), ...sampler.waits.map(w => ({ type: "wait" as const, ...w }))]
        .sort((a, b) => a.order - b.order).map(e => ({ type: e.type, name: e.name, time: e.time })),
    },
  };
}

/**
 * Runs model-written Three.js code. The code is evaluated with node:vm, which limits what it can
 * reach and how long it runs, but is not a security boundary: only run the benchmark on models you trust.
 */
export function executeThree(code: string, set: PromptSet, world: World, timeoutMs = 2000): Execution {
  const context = vm.createContext({ Math, Number, Array, Object, JSON, console: { log() {}, warn() {}, error() {} } });
  let create: unknown;
  try {
    create = new vm.Script(`${code}\n;typeof createShot === "function" ? createShot : undefined`).runInContext(context, { timeout: timeoutMs });
  } catch (e) {
    return { ok: false, stage: "parse", error: String(e instanceof Error ? e.message : e) };
  }
  if (typeof create !== "function") return { ok: false, stage: "parse", error: "createShot is not defined." };

  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 1000);
  const direction = new THREE.Vector3();
  const anchors = Object.fromEntries(Object.entries(world.anchors).map(([k, v]) => [k, new THREE.Vector3(...v)]));
  const objects = Object.fromEntries(Object.keys(world.objects).map(name => [name, new THREE.Object3D()]));
  const lights = Object.fromEntries(world.lights.map(name => [name, new THREE.PointLight(0xffffff, 1)]));
  const sounds: Record<string, { playing: unknown; volume: unknown }> = Object.fromEntries(world.sounds.map(name => [name, { playing: false, volume: 1 }]));
  const reset = () => {
    for (const [name, o] of Object.entries(objects)) { o.position.set(...world.objects[name]); o.rotation.set(0, 0, 0); o.visible = true; }
    for (const l of Object.values(lights)) l.intensity = 1;
    for (const s of Object.values(sounds)) { s.playing = false; s.volume = 1; }
  };
  const guarded = <T>(fn: () => T): T => {
    context.__call = fn;
    return vm.runInContext("__call()", context, { timeout: timeoutMs }) as T;
  };
  try {
    reset();
    const shot = guarded(() => (create as Function)(THREE, set === "1.0" ? { camera, anchors, objects, lights, sounds } : anchors)) as { duration?: unknown; update?: unknown; events?: unknown };
    if (!shot || typeof shot.update !== "function" || typeof shot.duration !== "number" || !(shot.duration > 0) || !Number.isFinite(shot.duration)) {
      return { ok: false, stage: "execute", error: "createShot must return { duration: positive number, update: function }." };
    }
    const duration = shot.duration;
    const poseAt = (t: number): Pose => {
      const time = Math.min(Math.max(t, 0), duration);
      reset();
      guarded(() => (set === "1.0" ? (shot.update as Function)(time) : (shot.update as Function)(camera, time)));
      camera.updateMatrixWorld(true);
      camera.getWorldDirection(direction);
      return {
        position: camera.position.toArray() as Vec3, forward: unit(direction.toArray()), fov: camera.fov,
        objects: Object.fromEntries(Object.entries(objects).map(([name, o]) => [name, { position: o.position.toArray() as Vec3, rotation: THREE.MathUtils.radToDeg(o.rotation.y), visible: o.visible === true }])),
        lights: Object.fromEntries(Object.entries(lights).map(([name, l]) => [name, l.intensity * 100])),
        sounds: Object.fromEntries(Object.entries(sounds).map(([name, s]) => [name, { playing: s.playing === true, volume: Number(s.volume) * 100 }])),
      };
    };
    poseAt(0); // surface runtime errors now rather than during scoring
    poseAt(duration);
    const listed = Array.isArray(shot.events) ? shot.events : [];
    const events: StageEvent[] = listed
      .filter((e: any) => e && (e.type === "cue" || e.type === "wait") && typeof e.name === "string" && Number.isFinite(e.time))
      .map((e: any) => ({ type: e.type, name: e.name, time: e.time }))
      .sort((a, b) => a.time - b.time);
    if (events.length !== listed.length) return { ok: false, stage: "execute", error: "events must be a list of { type: \"cue\" | \"wait\", name: string, time: number }." };
    return { ok: true, trajectory: { duration, poseAt, events } };
  } catch (e) {
    return { ok: false, stage: "execute", error: String(e instanceof Error ? e.message : e) };
  }
}

export function execute(condition: Condition, code: string, prompt: BenchPrompt): Execution {
  return condition === "kinema" ? executeKinema(code, prompt.set, worldOf(prompt)) : executeThree(code, prompt.set, worldOf(prompt));
}
