// Kinema -> glTF 2.0. Turns baked tracks into a self-contained .gltf file with
// one animation: a camera node, and one node per declared object, animated
// over the file's timeline. glTF is right-handed with y up and meters, as
// Kinema is, so no axis conversion happens here.
//
// What core glTF cannot carry is kept, not dropped: see `extras.kinema` below
// and adapters/gltf/README.md.

import type { Baked } from "@kinema/runtime";

type V3 = readonly [number, number, number];
type Quat = [number, number, number, number];

/**
 * Orientation of a camera at `eye` looking at `target`, as a unit
 * quaternion [x, y, z, w]. Follows Three.js Matrix4.lookAt step for step,
 * including what it does when the view is vertical, so a glTF viewer shows
 * what the Three.js runtime shows.
 */
export function lookAtQuaternion(eye: V3, target: V3, up: V3 = [0, 1, 0]): Quat {
  let z = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
  const len = (v: number[]) => Math.hypot(v[0], v[1], v[2]);
  const unit = (v: number[]) => { const l = len(v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a: readonly number[], b: readonly number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  if (len(z) === 0) z = [0, 0, 1];
  z = unit(z);
  let x = cross(up, z);
  if (len(x) === 0) {
    // Looking straight up or down: nudge the view, as Three.js does.
    z[2] += 0.0001;
    z = unit(z);
    x = cross(up, z);
  }
  x = unit(x);
  const y = cross(z, x);
  // Rotation matrix with columns x, y, z -> quaternion.
  const [m11, m12, m13, m21, m22, m23, m31, m32, m33] = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  const trace = m11 + m22 + m33;
  let q: Quat;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    q = [(m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s];
  } else if (m11 > m22 && m11 > m33) {
    const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
    q = [0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s];
  } else if (m22 > m33) {
    const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
    q = [(m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
    q = [(m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s];
  }
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

/** Keeps consecutive quaternions on the same side, so interpolation takes the short way. */
function continuous(quats: Quat[]): Quat[] {
  for (let i = 1; i < quats.length; i++) {
    const a = quats[i - 1], b = quats[i];
    if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0) quats[i] = [-b[0], -b[1], -b[2], -b[3]];
  }
  return quats;
}

export interface GltfOptions {
  /** Aspect ratio written to the camera. Omit to let the viewer use its own. */
  aspectRatio?: number;
  znear?: number;
  zfar?: number;
}

/** A glTF 2.0 document (JSON) with its buffer embedded as a data URI. */
export function toGltf(baked: Baked, options: GltfOptions = {}): Record<string, any> {
  if (baked?.format !== "kinema-baked") throw new Error("Kinema: toGltf expects baked tracks (kinema bake).");

  // One timeline for the whole file. A scene owns [start, end), so each scene's last row gives way
  // to the next scene's first, except at the very end.
  type Row = { time: number; scene: number; index: number };
  const rows: Row[] = [];
  baked.scenes.forEach((s, scene) => s.times.forEach((t, index) => {
    const last = index === s.times.length - 1;
    if (last && scene < baked.scenes.length - 1 && s.times.length > 1) return;
    rows.push({ time: s.start + t, scene, index });
  }));
  // glTF needs strictly increasing times; a zero-length scene would repeat one.
  const frames = rows.filter((r, i) => i === 0 || r.time > rows[i - 1].time + 1e-9);

  const chunks: Float32Array[] = [];
  const accessors: any[] = [];
  const bufferViews: any[] = [];
  let offset = 0;
  function accessor(values: number[], type: "SCALAR" | "VEC3" | "VEC4", minMax: boolean): number {
    const data = new Float32Array(values);
    const width = type === "SCALAR" ? 1 : type === "VEC3" ? 3 : 4;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.byteLength });
    const a: any = { bufferView: bufferViews.length - 1, componentType: 5126, count: data.length / width, type };
    if (minMax) {
      a.min = Array.from({ length: width }, (_, k) => Math.min(...Array.from(data).filter((_, i) => i % width === k)));
      a.max = Array.from({ length: width }, (_, k) => Math.max(...Array.from(data).filter((_, i) => i % width === k)));
    }
    accessors.push(a);
    chunks.push(data);
    offset += data.byteLength;
    return accessors.length - 1;
  }

  const first = baked.scenes[0];
  const nodes: any[] = [{ name: "KinemaCamera", camera: 0, translation: [...first.camera.position[0]], rotation: lookAtQuaternion(first.camera.position[0], first.camera.target[0], first.camera.up?.[0]) }];
  const samplers: any[] = [];
  const channels: any[] = [];
  const track = (node: number, path: "translation" | "rotation" | "scale", times: number[], values: number[]) => {
    if (times.length === 0) return;
    samplers.push({ input: accessor(times, "SCALAR", true), output: accessor(values, path === "rotation" ? "VEC4" : "VEC3", false), interpolation: "LINEAR" });
    channels.push({ sampler: samplers.length - 1, target: { node, path } });
  };

  const times = frames.map(f => f.time);
  track(0, "translation", times, frames.flatMap(f => [...baked.scenes[f.scene].camera.position[f.index]]));
  track(0, "rotation", times, continuous(frames.map(f => {
    const s = baked.scenes[f.scene];
    return lookAtQuaternion(s.camera.position[f.index], s.camera.target[f.index], s.camera.up?.[f.index]);
  })).flat());

  // Field of view: core glTF cannot animate it, so it goes through KHR_animation_pointer when it changes.
  const fov = frames.map(f => baked.scenes[f.scene].camera.fov[f.index]);
  const fovAnimated = fov.some(v => Math.abs(v - fov[0]) > 1e-9);
  const rad = (deg: number) => (deg * Math.PI) / 180;
  if (fovAnimated) {
    samplers.push({ input: accessor(times, "SCALAR", true), output: accessor(fov.map(rad), "SCALAR", false), interpolation: "LINEAR" });
    channels.push({ sampler: samplers.length - 1, target: { path: "pointer", extensions: { KHR_animation_pointer: { pointer: "/cameras/0/perspective/yfov" } } } });
  }

  // Objects: one empty node per name, so an application can retarget the animation onto its own object.
  const objectNames = [...new Set(baked.scenes.flatMap(s => Object.keys(s.objects)))];
  objectNames.forEach(name => {
    const mine = frames.filter(f => baked.scenes[f.scene].objects[name]);
    const placed = mine.filter(f => baked.scenes[f.scene].objects[name].position[f.index] !== null);
    const node: any = { name };
    if (placed.length) node.translation = [...baked.scenes[placed[0].scene].objects[name].position[placed[0].index]!];
    nodes.push(node);
    const n = nodes.length - 1;
    track(n, "translation", placed.map(f => f.time), placed.flatMap(f => [...baked.scenes[f.scene].objects[name].position[f.index]!]));
    track(n, "rotation", mine.map(f => f.time), mine.flatMap(f => {
      const half = rad(baked.scenes[f.scene].objects[name].rotation[f.index]) / 2;
      // About +Y: counter-clockwise seen from above, as in Kinema. A turn of 360 degrees or more wraps.
      return [0, Math.sin(half), 0, Math.cos(half)];
    }));
    // Size, only for an object whose size changes: a fraction of the size the application's object has.
    const sizes = mine.map(f => baked.scenes[f.scene].objects[name].scale[f.index] / 100);
    if (sizes.some(v => Math.abs(v - 1) > 1e-9)) track(n, "scale", mine.map(f => f.time), sizes.flatMap(v => [v, v, v]));
  });

  const bytes = new Uint8Array(offset);
  let at = 0;
  for (const c of chunks) { bytes.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), at); at += c.byteLength; }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const base64 = typeof btoa === "function" ? btoa(binary) : (globalThis as any).Buffer.from(bytes).toString("base64");

  const perspective: any = { yfov: rad(first.camera.fov[0]), znear: options.znear ?? 0.05 };
  if (options.zfar !== undefined) perspective.zfar = options.zfar;
  if (options.aspectRatio !== undefined) perspective.aspectRatio = options.aspectRatio;

  return {
    asset: { version: "2.0", generator: "Kinema glTF adapter" },
    ...(fovAnimated ? { extensionsUsed: ["KHR_animation_pointer"] } : {}),
    scene: 0,
    scenes: [{ name: "Kinema", nodes: nodes.map((_, i) => i) }],
    nodes,
    cameras: [{ type: "perspective", perspective }],
    animations: [{
      name: baked.scenes.map(s => s.name).join(" / "),
      channels,
      samplers,
      // Everything core glTF has no place for, in Kinema's own terms: times in seconds from the start
      // of the file, levels and volumes in percent.
      extras: {
        kinema: {
          version: baked.version,
          fps: baked.fps,
          duration: baked.duration,
          scenes: baked.scenes.map(s => ({ name: s.name, start: s.start, end: s.end, transition: s.transition })),
          events: baked.events,
          visibility: Object.fromEntries(objectNames.map(name => [name, changes(frames, baked, f => baked.scenes[f.scene].objects[name]?.visible[f.index])])),
          lights: Object.fromEntries([...new Set(baked.scenes.flatMap(s => Object.keys(s.lights)))].map(name => [name, {
            times: frames.filter(f => baked.scenes[f.scene].lights[name]).map(f => f.time),
            level: frames.filter(f => baked.scenes[f.scene].lights[name]).map(f => baked.scenes[f.scene].lights[name].level[f.index]),
          }])),
          sounds: Object.fromEntries([...new Set(baked.scenes.flatMap(s => Object.keys(s.sounds)))].map(name => [name, {
            plays: baked.scenes.flatMap(s => (s.sounds[name]?.plays ?? []).map(p => ({ start: s.start + p.start, end: p.end === null ? s.end : s.start + p.end }))),
            times: frames.filter(f => baked.scenes[f.scene].sounds[name]).map(f => f.time),
            volume: frames.filter(f => baked.scenes[f.scene].sounds[name]).map(f => baked.scenes[f.scene].sounds[name].volume[f.index]),
          }])),
        },
      },
    }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset, uri: `data:application/octet-stream;base64,${base64}` }],
  };
}

/** The times at which a per-frame value changes, with the new value. */
function changes<T>(frames: { time: number; scene: number; index: number }[], _baked: Baked, read: (f: { time: number; scene: number; index: number }) => T | undefined): { time: number; value: T }[] {
  const out: { time: number; value: T }[] = [];
  for (const f of frames) {
    const value = read(f);
    if (value === undefined) continue;
    if (out.length === 0 || out[out.length - 1].value !== value) out.push({ time: f.time, value });
  }
  return out;
}

export { faceTravel } from "./facing.js";
export type { Facing } from "./facing.js";
export type { Movable, OwnMotion, ReadFile } from "./scene.js";
export { addKinema, hold, movables, ownAnimation, poseOf, readScene, thingPose, writeScene, CAMERA_NAME } from "./scene.js";
export type { AddOptions, Pose, SceneFile } from "./scene.js";
