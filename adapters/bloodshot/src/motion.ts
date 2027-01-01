// The movement a model already has: walking characters, turning fans. Bloodshot's reader takes no
// skeletons and plays no animations. So this side works out, moment by moment, where every moving
// part is and what shape every character has, and the film in ../kinema plays that back.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { hold, movables, ownAnimation, writeScene } from "@kinema/adapter-gltf";
import type { OwnMotion, ReadFile, SceneFile } from "@kinema/adapter-gltf";

/** Moments worked out for each second. Between two of them the film goes in a straight line. */
const RATE = 60;

// Three.js reports loading progress with a browser class that Node does not have.
(globalThis as any).ProgressEvent ??= class extends Event {};

const scriptName = (name = "") => name.replace(/[^A-Za-z0-9_-]/g, "_");
const base64 = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");

/** Adds numbers to the file and returns their accessor. */
function addNumbers(scene: SceneFile, values: Float32Array, more: object): number {
  const { json } = scene, bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  let buffer = 0, byteOffset = 0;
  if (scene.bin) {
    byteOffset = scene.bin.length + ((4 - (scene.bin.length % 4)) % 4);
    const longer = new Uint8Array(byteOffset + bytes.length);
    longer.set(scene.bin); longer.set(bytes, byteOffset);
    scene.bin = longer;
    json.buffers[0].byteLength = longer.length;
  } else buffer = json.buffers.push({ byteLength: bytes.length, uri: `data:application/octet-stream;base64,${base64(bytes)}` }) - 1;
  const bufferView = json.bufferViews.push({ buffer, byteOffset, byteLength: bytes.length }) - 1;
  return json.accessors.push({ bufferView, componentType: 5126, count: values.length / 3, type: "VEC3", ...more }) - 1;
}

/** Puts files that stand beside a .gltf into it, so that it can be used from anywhere. */
function pack(json: Record<string, any>, read?: ReadFile): void {
  for (const item of [...(json.buffers ?? []), ...(json.images ?? [])]) {
    if (!item.uri || item.uri.startsWith("data:")) continue;
    if (!read) throw new Error(`Kinema: cannot read ${item.uri}, which this model needs.`);
    const type = /\.png$/i.test(item.uri) ? "image/png" : /\.jpe?g$/i.test(item.uri) ? "image/jpeg" : "application/octet-stream";
    item.uri = `data:${type};base64,${base64(read(item.uri))}`;
  }
}

const normal = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
/** A direction of length 1. A point that faces nowhere faces up, because Bloodshot refuses one without a direction. */
const facing = (v: THREE.Vector3) => v.lengthSq() > 1e-24 ? v.normalize() : v.set(0, 1, 0);

/** The points of a character at this moment, and which way each faces, as `frame` sees them. */
function shapeNow(mesh: THREE.SkinnedMesh, frame: THREE.Matrix4): { points: Float32Array; normals?: Float32Array } {
  const { position, normal: given, skinIndex, skinWeight } = mesh.geometry.attributes, points = new Float32Array(position.count * 3);
  const place = new THREE.Matrix4().multiplyMatrices(frame, mesh.matrixWorld), v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) mesh.getVertexPosition(i, v).applyMatrix4(place).toArray(points, i * 3);
  if (!given) return { points };
  const normals = new Float32Array(points.length), bones = mesh.skeleton.bones.map((bone, j) =>
    new THREE.Matrix4().multiplyMatrices(place, mesh.bindMatrixInverse).multiply(bone.matrixWorld).multiply(mesh.skeleton.boneInverses[j]).multiply(mesh.bindMatrix).elements);
  for (let i = 0; i < position.count; i++) {
    const x = given.getX(i), y = given.getY(i), z = given.getZ(i);
    normal.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k), m = bones[skinIndex.getComponent(i, k)];
      if (w === 0 || !m) continue;
      normal.x += w * (m[0] * x + m[4] * y + m[8] * z);
      normal.y += w * (m[1] * x + m[5] * y + m[9] * z);
      normal.z += w * (m[2] * x + m[6] * y + m[10] * z);
    }
    facing(normal).toArray(normals, i * 3);
  }
  return { points, normals };
}

/** One row of six numbers for each point of Bloodshot's mesh: its place, and which way it faces. */
function rows({ points, normals }: { points: Float32Array; normals?: Float32Array }, index: ArrayLike<number> | null, out: Float32Array, at: number): void {
  if (normals) {
    for (let i = 0; i < points.length / 3; i++) { out.set(points.subarray(i * 3, i * 3 + 3), at + i * 6); out.set(normals.subarray(i * 3, i * 3 + 3), at + i * 6 + 3); }
    return;
  }
  // Without directions of its own a shape has flat faces, and Bloodshot gives each triangle its own three points.
  const count = index?.length ?? points.length / 3;
  for (let i = 0; i < count; i += 3) {
    const corners = [a, b, c].map((v, k) => v.fromArray(points, (index ? index[i + k] : i + k) * 3));
    facing(normal.subVectors(b, a).cross(c.clone().sub(a)));
    corners.forEach((v, k) => { v.toArray(out, at + (i + k) * 6); normal.toArray(out, at + (i + k) * 6 + 3); });
  }
}

export interface Prepared {
  /** The model for Bloodshot: no skeletons, and a node of its own for each thing the script moves from above. */
  model: Uint8Array;
  /** What moves by itself in it, for the film's `motion` setting. Not set when nothing does. */
  motion?: Uint8Array;
}

/**
 * Makes a model ready for Bloodshot. `objects` are the names the script directs, and `duration` is how
 * long it runs. A model in which nothing moves by itself comes back as it was.
 */
export async function prepare(original: SceneFile, options: { objects: Iterable<string>; duration: number; motion: OwnMotion; read?: ReadFile }): Promise<Prepared> {
  const json: Record<string, any> = structuredClone(original.json), scene: SceneFile = { json, bin: original.bin, glb: original.glb };
  const own = ownAnimation(json, options.motion), inScene = new Map<number, number | undefined>();
  const walk = (node: number, parent?: number) => { inScene.set(node, parent); for (const child of json.nodes[node].children ?? []) walk(child, node); };
  for (const root of json.scenes?.[json.scene ?? 0]?.nodes ?? []) walk(root);
  const skinned = [...inScene.keys()].filter(n => json.nodes[n].skin !== undefined && json.nodes[n].mesh !== undefined);
  if (skinned.length === 0 && own.channels.length === 0) return { model: writeScene(original) };
  pack(json, options.read);

  // Three.js works out the movement. It needs the shapes and the skeletons, not the looks.
  const plain = structuredClone(json);
  for (const key of ["materials", "textures", "images", "samplers", "cameras"]) delete plain[key];
  for (const node of plain.nodes) { delete node.camera; delete node.extensions; }
  for (const mesh of plain.meshes ?? []) for (const p of mesh.primitives) delete p.material;
  plain.animations = own.channels.length ? [{ samplers: own.samplers, channels: own.channels.filter(ch => ch.target.node !== undefined) }] : [];
  delete plain.extensions;
  const gltf = await new GLTFLoader().parseAsync(new Uint8Array(writeScene({ json: plain, bin: original.bin, glb: original.glb })).buffer, "");
  const objects = new Map<number, THREE.Object3D>();
  for (const node of inScene.keys()) objects.set(node, await gltf.parser.getDependency("node", node));

  // What is moved from above gets a node of its own, with the name the script uses for it.
  const wanted = new Set(options.objects), frames = new Map<number, number | undefined>();
  const rootOf = (node: number): number => { const up = inScene.get(node); return up === undefined ? node : rootOf(up); };
  const top: number[] = [...json.scenes[json.scene ?? 0].nodes];
  for (const thing of movables(original.json)) {
    const members = thing.held ?? [thing.node], bodies = skinned.filter(n => members.includes(rootOf(n)));
    const name = [`thing${thing.node}`, ...[thing.name, ...[...members, ...bodies].map(n => json.nodes[n].name)].map(scriptName)].find(n => n && wanted.has(n));
    // A character that is not held stands under its own top node, and goes where that goes.
    let frame: number | undefined = thing.held ? undefined : thing.node;
    if (thing.held && name) frame = json.nodes[hold(json, thing, name)].children[0];
    for (const body of bodies) frames.set(body, frame);
  }

  const shapes: { mesh: THREE.SkinnedMesh; frame: number | undefined; node: number; primitive: number; count: number; index: ArrayLike<number> | null; toFrame: THREE.Matrix4; offset: number }[] = [];
  gltf.scene.updateMatrixWorld(true);
  for (const body of skinned) {
    const frame = frames.get(body), { mesh: meshIndex, name } = json.nodes[body];
    // A held thing's frame is where the scene itself is; any other top node has a place of its own.
    const toFrame = frame !== undefined && top.includes(frame) ? objects.get(frame)!.matrixWorld.clone().invert() : new THREE.Matrix4();
    const copy = structuredClone(json.meshes[meshIndex]);
    delete json.nodes[body].mesh; delete json.nodes[body].skin;
    const node = json.nodes.push({ name, mesh: json.meshes.push(copy) - 1 }) - 1;
    if (frame === undefined) json.scenes[json.scene ?? 0].nodes.push(node); else (json.nodes[frame].children ??= []).push(node);
    objects.get(body)!.traverse(o => {
      const mesh = o as THREE.SkinnedMesh, from: any = gltf.parser.associations.get(mesh);
      if (!mesh.isSkinnedMesh || from?.meshes !== meshIndex || shapes.some(s => s.mesh === mesh)) return;
      const primitive = from.primitives ?? 0, index = mesh.geometry.index?.array ?? null, count = mesh.geometry.attributes.normal ? mesh.geometry.attributes.position.count : index?.length ?? mesh.geometry.attributes.position.count;
      shapes.push({ mesh, frame, node, primitive, count, index, toFrame, offset: 0 });
    });
  }
  for (const node of json.nodes) delete node.skin;
  delete json.skins; delete json.animations;

  // Parts that move by themselves and carry something to see: a fan, a lamp, a sword in a hand.
  const carries = (node: number): boolean => json.nodes[node].mesh !== undefined || json.nodes[node].extensions?.KHR_lights_punctual !== undefined || (json.nodes[node].children ?? []).some(carries);
  const moving = [...new Set(own.channels.map(ch => ch.target.node as number))].filter(n => inScene.has(n) && carries(n)).map(node => ({ node, offset: 0 }));

  const cover = Math.min(own.length, options.duration), steps = Math.ceil(cover * RATE), samples = steps + 1;
  let size = 0;
  for (const part of moving) { part.offset = size; size += samples * 12; }
  for (const shape of shapes) { shape.offset = size; size += samples * shape.count * 6; }
  const numbers = new Float32Array(size), mixer = new THREE.AnimationMixer(gltf.scene);
  const actions = gltf.animations.map(clip => { const action = mixer.clipAction(clip); action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; return action.play(); });
  for (let k = 0; k < samples; k++) {
    for (const action of actions) action.paused = false;
    mixer.setTime(steps ? (k / steps) * cover : 0);
    gltf.scene.updateMatrixWorld(true);
    for (const { node, offset } of moving) {
      const e = objects.get(node)!.matrix.elements;
      numbers.set([e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12], e[13], e[14]], offset + k * 12);
    }
    for (const shape of shapes) {
      const now = shapeNow(shape.mesh, shape.toFrame);
      rows(now, shape.index, numbers, shape.offset + k * shape.count * 6);
      if (k > 0) continue;
      // The model itself shows the first moment.
      const p = json.meshes[json.nodes[shape.node].mesh].primitives[shape.primitive], min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      now.points.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
      p.attributes = { ...p.attributes, POSITION: addNumbers(scene, now.points, { min, max }), ...(now.normals ? { NORMAL: addNumbers(scene, now.normals, {}) } : {}) };
      for (const key of Object.keys(p.attributes)) if (/^(JOINTS|WEIGHTS|COLOR|TANGENT)_?\d*$/.test(key)) delete p.attributes[key];
      delete p.targets;
    }
  }
  const head = Buffer.from(JSON.stringify({
    cover, samples, length: own.length, repeat: options.motion.repeat, parts: moving,
    shapes: shapes.map(({ node, primitive, count, offset }) => ({ node, primitive, count, offset })),
  }));
  const padded = Math.ceil(head.length / 4) * 4, motion = Buffer.alloc(4 + padded + numbers.byteLength, 0x20);
  motion.writeUInt32LE(padded, 0);
  head.copy(motion, 4);
  motion.set(new Uint8Array(numbers.buffer), 4 + padded);
  return { model: writeScene(scene), motion };
}
