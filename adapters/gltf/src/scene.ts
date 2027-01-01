// Kinema inside somebody's own 3D scene: reads a .glb or .gltf file, and writes a copy with a
// Kinema camera (and the scene's own things, moved) added as one more animation. The original
// meshes, materials and animations are carried over untouched.
//
// A scene can be any size, and Kinema's speeds are in meters, so a scene is measured in "Kinema
// meters": scene units times `scale`. The studio picks a scale that makes the scene about room-sized.

import type { Baked } from "@kinema/runtime";
import { toGltf } from "./index.js";

type V3 = [number, number, number];
type Quat = [number, number, number, number];

export interface SceneFile {
  json: Record<string, any>;
  /** The binary part of a .glb. Absent for a .gltf, and for a .glb without one. */
  bin?: Uint8Array;
  glb: boolean;
}

const GLB = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;

export function readScene(bytes: Uint8Array): SceneFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || view.getUint32(0, true) !== GLB) {
    return { json: JSON.parse(new TextDecoder().decode(bytes)), glb: false };
  }
  if (view.getUint32(4, true) !== 2) throw new Error("Kinema: only version 2 .glb files can be read.");
  let json: Record<string, any> | undefined, bin: Uint8Array | undefined;
  for (let at = 12; at + 8 <= bytes.length;) {
    const length = view.getUint32(at, true), type = view.getUint32(at + 4, true);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === JSON_CHUNK) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === BIN_CHUNK && !bin) bin = body;
    at += 8 + length;
  }
  if (!json) throw new Error("Kinema: this .glb file has no scene description in it.");
  return { json, bin, glb: true };
}

export function writeScene(scene: SceneFile): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(scene.json));
  if (!scene.glb) return text;
  const pad = (n: number) => (4 - (n % 4)) % 4;
  const jsonLength = text.length + pad(text.length);
  const binLength = scene.bin ? scene.bin.length + pad(scene.bin.length) : 0;
  const out = new Uint8Array(12 + 8 + jsonLength + (scene.bin ? 8 + binLength : 0));
  const view = new DataView(out.buffer);
  view.setUint32(0, GLB, true); view.setUint32(4, 2, true); view.setUint32(8, out.length, true);
  view.setUint32(12, jsonLength, true); view.setUint32(16, JSON_CHUNK, true);
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(text, 20);
  if (scene.bin) {
    const at = 20 + jsonLength;
    view.setUint32(at, binLength, true); view.setUint32(at + 4, BIN_CHUNK, true);
    out.set(scene.bin, at + 8);
  }
  return out;
}

/** How a thing stands in the scene before Kinema touches it, in the scene's own units. */
export interface Pose { translation: V3; rotation: Quat; scale: V3 }
export const poseOf = (node: { translation?: number[]; rotation?: number[]; scale?: number[] }): Pose => ({
  translation: (node.translation ?? [0, 0, 0]) as V3, rotation: (node.rotation ?? [0, 0, 0, 1]) as Quat, scale: (node.scale ?? [1, 1, 1]) as V3,
});

/**
 * Where a thing is at one moment: its rest pose with Kinema's sample on top. `position` is in Kinema
 * meters (null: not placed, stay put), `rotation` in degrees about the vertical axis, `size` in percent.
 * The studio's preview and the saved file both come from this one function.
 */
export function thingPose(rest: Pose, sample: { position: readonly number[] | null; rotation: number; scale: number }, scale: number): Pose {
  const half = (sample.rotation * Math.PI) / 360, s = Math.sin(half), c = Math.cos(half);
  const [x, y, z, w] = rest.rotation;
  // A turn about the world's vertical axis, applied after the rest rotation: (0, s, 0, c) * rest.
  const rotation: Quat = [c * x + s * z, c * y + s * w, c * z - s * x, c * w - s * y];
  const k = sample.scale / 100;
  return {
    translation: sample.position ? [sample.position[0] / scale, sample.position[1] / scale, sample.position[2] / scale] : rest.translation,
    rotation, scale: [rest.scale[0] * k, rest.scale[1] * k, rest.scale[2] * k],
  };
}

/** Something in a scene that Kinema can move. */
export interface Movable {
  /** The node it is known by. */
  node: number;
  name?: string;
  /** Where it stands before Kinema moves it. */
  rest: Pose;
  /**
   * The top-level nodes that move together, when they are moved by a new node above them. A character
   * needs that (its skeleton carries its shape, and may stand beside it in the file), and so does
   * anything that is animated already or is placed with a matrix. Not set: the node itself is moved.
   */
  held?: number[];
}

/** What Kinema can move: the top-level nodes of the scene, with each character and its skeleton as one. */
export function movables(json: Record<string, any>): Movable[] {
  const roots: number[] = json.scenes?.[json.scene ?? 0]?.nodes ?? [], group = new Map<number, number[]>(), rootOf = new Map<number, number>();
  const skinned: number[] = [];
  const visit = (node: number, root: number) => {
    rootOf.set(node, root);
    if (json.nodes[node].skin !== undefined) skinned.push(node);
    for (const child of json.nodes[node].children ?? []) visit(child, root);
  };
  for (const root of roots) { group.set(root, [root]); visit(root, root); }
  for (const node of skinned) for (const joint of json.skins[json.nodes[node].skin].joints) {
    const a = group.get(rootOf.get(node)!)!, b = group.get(rootOf.get(joint) ?? rootOf.get(node)!)!;
    if (a === b) continue;
    a.push(...b);
    for (const root of b) group.set(root, a);
  }
  const animated = new Set((json.animations ?? []).flatMap((a: any) => a.channels.map((c: any) => c.target.node)));
  return [...new Set(group.values())].map(held => {
    held.sort((a, b) => roots.indexOf(a) - roots.indexOf(b));
    const body = skinned.find(n => held.includes(rootOf.get(n)!)), node = held.find(r => json.nodes[r].skin !== undefined) ?? held[0];
    const name = json.nodes[body ?? node].name?.trim() || undefined;
    if (held.length === 1 && !json.nodes[node].matrix && !animated.has(node)) return { node, name, rest: poseOf(json.nodes[node]) };
    // A skinned node's own place means nothing in glTF: the character stands where its skeleton does.
    const stands = json.nodes[held.find(r => json.nodes[r].skin === undefined) ?? node];
    return { node, name, held, rest: poseOf({ translation: stands.matrix?.slice(12, 15) ?? stands.translation }) };
  });
}

export interface AddOptions {
  /** Kinema meters per scene unit. */
  scale: number;
  /** Which node of the scene each Kinema object is. */
  things?: Record<string, number>;
  aspectRatio?: number;
}

export const CAMERA_NAME = "KinemaCamera";

/** A copy of `scene` with the baked camera, and the moves of its things, added as the animation "Kinema", which also carries the scene's own motion. */
export function addKinema(scene: SceneFile, baked: Baked, options: AddOptions): SceneFile {
  const { scale } = options, things = options.things ?? {};
  const json: Record<string, any> = JSON.parse(JSON.stringify(scene.json));
  if (!json.scenes?.length) throw new Error("Kinema: this file has no scene in it.");
  if ((json.nodes ?? []).some((n: any) => n.name === CAMERA_NAME)) throw new Error("Kinema: this file already has a Kinema camera. Open the original file instead.");
  const targets = new Map<string, { node: number; rest: Pose }>();
  for (const [name, node] of Object.entries(things)) {
    const found = movables(scene.json).find(m => m.node === node);
    if (!found) throw new Error(`Kinema: "${name}" cannot be moved in this file.`);
    const { rest, held } = found;
    if (!held) { targets.set(name, { node, rest }); continue; }
    if (!baked.scenes.some(s => name in s.objects)) continue;
    // The new node stands where the thing stands. A second one under it takes that place away again, so nothing shifts.
    const back = json.nodes.push({ name: `${name} held`, translation: rest.translation.map(v => 0 - v), children: held }) - 1;
    const holder = json.nodes.push({ name: `${name} moved`, translation: rest.translation, children: [back] }) - 1;
    const top: number[] = json.scenes[json.scene ?? 0].nodes;
    json.scenes[json.scene ?? 0].nodes = top.flatMap(n => n === held[0] ? [holder] : held.includes(n) ? [] : [n]);
    targets.set(name, { node: holder, rest });
  }

  // The camera's path in the scene's own units; things are handled below, from Kinema meters.
  const inScene = (v: readonly number[]): V3 => [v[0] / scale, v[1] / scale, v[2] / scale];
  const shrunk: Baked = { ...baked, scenes: baked.scenes.map(s => ({ ...s, camera: { ...s.camera, position: s.camera.position.map(inScene), target: s.camera.target.map(inScene) } })) };
  // Near and far limits that suit the scene's size: Kinema's own are for meters.
  const extra = toGltf(shrunk, { aspectRatio: options.aspectRatio, znear: 0.05 / scale, zfar: 100000 / scale });
  const data = Uint8Array.from(atob(extra.buffers[0].uri.split(",")[1]), ch => ch.charCodeAt(0));
  const floats = (accessor: number, width: number) => {
    const a = extra.accessors[accessor], v = extra.bufferViews[a.bufferView];
    return new Float32Array(data.buffer, v.byteOffset, a.count * width);
  };

  // Things: the adapter wrote each as a fresh node at the origin of its own. Put the rest pose under every key.
  const nodeOf = new Map<number, number>();
  const cameraNode = json.nodes?.length ?? 0;
  nodeOf.set(0, cameraNode);
  const channels: any[] = [];
  for (const channel of extra.animations[0].channels) {
    const from = channel.target.node as number | undefined;
    if (from === undefined || from === 0) { channels.push(channel); continue; }
    const name = extra.nodes[from].name as string;
    const target = targets.get(name);
    if (!target) continue;
    nodeOf.set(from, target.node);
    const { rest } = target;
    const out = extra.animations[0].samplers[channel.sampler].output;
    if (channel.target.path === "translation") {
      const v = floats(out, 3);
      for (let i = 0; i < v.length; i++) v[i] /= scale;
    } else if (channel.target.path === "rotation") {
      const v = floats(out, 4);
      for (let i = 0; i < v.length; i += 4) {
        // The adapter wrote a pure turn about +Y, (0, s, 0, c): read the angle back and compose.
        const degrees = (2 * Math.atan2(v[i + 1], v[i + 3]) * 180) / Math.PI;
        v.set(thingPose(rest, { position: null, rotation: degrees, scale: 100 }, scale).rotation, i);
      }
    } else {
      const v = floats(out, 3);
      for (let i = 0; i < v.length; i += 3) { v[i] *= rest.scale[0]; v[i + 1] *= rest.scale[1]; v[i + 2] *= rest.scale[2]; }
    }
    channels.push(channel);
  }

  // The new numbers go at the end of the file's own binary part (.glb) or in a buffer of their own (.gltf).
  json.buffers ??= []; json.bufferViews ??= []; json.accessors ??= []; json.nodes ??= []; json.cameras ??= []; json.animations ??= [];
  let buffer: number, base = 0, bin = scene.bin;
  if (scene.glb && scene.bin && json.buffers[0] && json.buffers[0].uri === undefined) {
    base = scene.bin.length + ((4 - (scene.bin.length % 4)) % 4);
    bin = new Uint8Array(base + data.length);
    bin.set(scene.bin);
    bin.set(data, base);
    json.buffers[0].byteLength = bin.length;
    buffer = 0;
  } else if (scene.glb && json.buffers.length === 0) {
    bin = data;
    json.buffers.push({ byteLength: data.length });
    buffer = 0;
  } else {
    let binary = "";
    for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
    json.buffers.push({ byteLength: data.length, uri: `data:application/octet-stream;base64,${btoa(binary)}` });
    buffer = json.buffers.length - 1;
  }
  const viewBase = json.bufferViews.length, accessorBase = json.accessors.length;
  for (const v of extra.bufferViews) json.bufferViews.push({ ...v, buffer, byteOffset: v.byteOffset + base });
  for (const a of extra.accessors) json.accessors.push({ ...a, bufferView: a.bufferView + viewBase });

  const camera = json.cameras.length;
  json.cameras.push({ ...extra.cameras[0], name: CAMERA_NAME });
  json.nodes.push({ ...extra.nodes[0], camera });
  json.scenes[json.scene ?? 0].nodes = [...(json.scenes[json.scene ?? 0].nodes ?? []), cameraNode];
  // The scene's own animations run along in the Kinema animation, as they do in the studio: a player
  // that shows one animation at a time (Blender does) then shows the whole thing. Where two of them
  // move the same part, the first one counts. The animations themselves stay in the file as they were.
  const own: { samplers: any[]; channels: any[] } = { samplers: [], channels: [] };
  const taken = new Set<string>();
  for (const animation of json.animations) for (const channel of animation.channels) {
    const key = JSON.stringify(channel.target);
    if (taken.has(key)) continue;
    taken.add(key);
    own.samplers.push(animation.samplers[channel.sampler]);
    own.channels.push({ ...channel, sampler: extra.animations[0].samplers.length + own.samplers.length - 1 });
  }
  // First in the list, because that is the animation most programs show when a file is opened.
  json.animations.unshift({
    name: "Kinema",
    samplers: [...extra.animations[0].samplers.map((s: any) => ({ ...s, input: s.input + accessorBase, output: s.output + accessorBase })), ...own.samplers],
    channels: [...channels.map(c => c.target.path === "pointer"
      ? { ...c, target: { path: "pointer", extensions: { KHR_animation_pointer: { pointer: `/cameras/${camera}/perspective/yfov` } } } }
      : { ...c, target: { ...c.target, node: nodeOf.get(c.target.node)! } }), ...own.channels],
    extras: { kinema: { ...extra.animations[0].extras.kinema, scale } },
  });
  if (extra.extensionsUsed) json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), ...extra.extensionsUsed])];
  return { json, bin, glb: scene.glb };
}
