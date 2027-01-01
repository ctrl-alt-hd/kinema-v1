// Baked tracks: a Kinema script sampled at a fixed frame rate, as plain JSON.
//
// This is the simplest way into an engine that has no Kinema sampler of its
// own: read the file and apply one row per frame. The format is specified in
// spec/ADAPTERS.md. Baking is deterministic: the same IR and frame rate
// always give the same file.

import type { IR } from "@kinema/compiler";
import type { Vec3 } from "@kinema/parser";
import { createSampler } from "./sampler.js";
import type { SamplerOptions } from "./sampler.js";

export interface BakedScene {
  name: string;
  /** File time at which the scene starts and ends, in seconds. */
  start: number;
  end: number;
  transition: { type: "cut"; duration: 0 } | { type: "fade"; duration: number };
  /**
   * Time of each row in seconds from the start of the scene: the scene's first instant, every frame of
   * the file's grid (multiples of 1/fps in file time) inside the scene, and the scene's last instant.
   */
  times: number[];
  /** One entry per frame in every track below. */
  camera: { position: Vec3[]; target: Vec3[]; /** What is up in the picture. Only in a scene with a loop: everywhere else it is +y. */ up?: Vec3[]; fov: number[] };
  objects: Record<string, { position: (Vec3 | null)[]; rotation: number[]; scale: number[]; visible: boolean[] }>;
  lights: Record<string, { level: number[] }>;
  sounds: Record<string, { volume: number[]; plays: { start: number; end: number | null }[] }>;
}

export interface Baked {
  format: "kinema-baked";
  version: "1.0.0";
  /** Right-handed, y up, meters; angles in degrees; levels and volumes in percent. */
  units: { length: "m"; angle: "deg"; up: "+y"; handedness: "right"; level: "%" };
  fps: number;
  duration: number;
  scenes: BakedScene[];
  /** Cues and gates in source order, in file time. */
  events: { type: "cue" | "wait"; name: string; scene: string; time: number }[];
}

export interface BakeOptions extends SamplerOptions {
  /** Frames per second. Default 30. */
  fps?: number;
}

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r3 = (v: Vec3): Vec3 => [r6(v[0]), r6(v[1]), r6(v[2])];

export function bake(ir: IR, options: BakeOptions = {}): Baked {
  const fps = options.fps ?? 30;
  if (!Number.isFinite(fps) || fps <= 0 || fps > 1000) throw new Error("Kinema: fps must be a number from just above 0 to 1000.");
  const sampler = createSampler(ir, options);

  const scenes = ir.scenes.map((scene, index): BakedScene => {
    // The frame grid belongs to the file, not the scene, so frames stay evenly spaced across scene
    // changes. Each scene also gets its own first and last instant, which may fall between frames.
    const times: number[] = [0];
    for (let k = Math.floor(scene.start * fps + 1e-9) + 1; k / fps < scene.end - 1e-9; k++) {
      const local = r6(k / fps - scene.start);
      if (local > 1e-9) times.push(local);
    }
    if (scene.duration > 1e-9) times.push(scene.duration);
    const samples = times.map(t => sampler.sampleScene(index, t));

    const sounds: BakedScene["sounds"] = {};
    for (const [name, s] of Object.entries(scene.sounds ?? {})) {
      const plays: { start: number; end: number | null }[] = [];
      for (const a of s.actions) {
        const open = plays[plays.length - 1];
        if (a.type === "play") { if (open && open.end === null) open.end = a.start; plays.push({ start: a.start, end: null }); }
        if (a.type === "stop" && open && open.end === null) open.end = a.start;
      }
      sounds[name] = { volume: samples.map(x => r6(x.sounds[name].volume)), plays };
    }
    return {
      name: scene.name, start: scene.start, end: scene.end, transition: scene.transition, times,
      camera: {
        position: samples.map(x => r3(x.camera.position)),
        target: samples.map(x => r3(x.camera.target)),
        ...(scene.camera.moves.some(m => m.type === "loop") ? { up: samples.map(x => r3(x.camera.up)) } : {}),
        fov: samples.map(x => r6(x.camera.fov)),
      },
      objects: Object.fromEntries(Object.keys(scene.objects ?? {}).map(name => [name, {
        position: samples.map(x => (x.objects[name].position ? r3(x.objects[name].position!) : null)),
        rotation: samples.map(x => r6(x.objects[name].rotation)),
        scale: samples.map(x => r6(x.objects[name].scale)),
        visible: samples.map(x => x.objects[name].visible),
      }])),
      lights: Object.fromEntries(Object.keys(scene.lights ?? {}).map(name => [name, { level: samples.map(x => r6(x.lights[name].level)) }])),
      sounds,
    };
  });

  const events = [...sampler.cues.map(c => ({ type: "cue" as const, ...c })), ...sampler.waits.map(w => ({ type: "wait" as const, ...w }))]
    .sort((a, b) => a.order - b.order)
    .map(e => ({ type: e.type, name: e.name, scene: e.scene, time: r6(e.time) }));

  return {
    format: "kinema-baked", version: "1.0.0",
    units: { length: "m", angle: "deg", up: "+y", handedness: "right", level: "%" },
    fps, duration: ir.duration, scenes, events,
  };
}
