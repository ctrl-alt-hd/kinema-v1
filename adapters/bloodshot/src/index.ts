// Kinema → Bloodshot. The film in ../kinema is written in Blood and does the playing. This side
// prepares what it plays: the script, baked with the model's own parts as the objects' places.

export { prepare } from "./motion.js";
export type { Prepared } from "./motion.js";
import { compile } from "@kinema/compiler";
import { bake } from "@kinema/runtime";
import type { Baked } from "@kinema/runtime";
import { readScene, writeScene } from "@kinema/adapter-gltf";

type V3 = [number, number, number];
/** Three columns and an origin. */
type Pose = [V3, V3, V3, V3];

const apply = (m: Pose, [x, y, z]: V3, origin: 0 | 1): V3 =>
  [0, 1, 2].map(i => m[0][i] * x + m[1][i] * y + m[2][i] * z + m[3][i] * origin) as V3;

function localPose(node: any): Pose {
  if (node.matrix) return [0, 4, 8, 12].map(i => node.matrix.slice(i, i + 3)) as Pose;
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1], s = node.scale ?? [1, 1, 1];
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)].map(v => v * s[0]) as V3,
    [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)].map(v => v * s[1]) as V3,
    [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)].map(v => v * s[2]) as V3,
    (node.translation ?? [0, 0, 0]) as V3,
  ];
}

/**
 * Where each named part of a model stands, in Kinema meters. The first part of a name counts, in tree order.
 * A part also has the name the studio gives it: `thing4` is node 4.
 */
export function partPositions(json: Record<string, any>, scale = 1): Record<string, V3> {
  const found: Record<string, V3> = Object.create(null), numbered: Record<string, V3> = {};
  const visit = (index: number, above: Pose) => {
    const node = json.nodes[index], [x, y, z, o] = localPose(node);
    const pose: Pose = [apply(above, x, 0), apply(above, y, 0), apply(above, z, 0), apply(above, o, 1)];
    const name = (node.name ?? "").replace(/[^A-Za-z0-9_-]/g, "_");
    if (name) found[name] ??= pose[3];
    numbered[`thing${index}`] = pose[3];
    for (const child of node.children ?? []) visit(child, pose);
  };
  for (const root of json.scenes?.[json.scene ?? 0]?.nodes ?? []) visit(root, [[scale, 0, 0], [0, scale, 0], [0, 0, scale], [0, 0, 0]]);
  return { ...numbered, ...found };
}

const volume = ([x, y, z]: Pose) =>
  Math.abs(x[0] * (y[1] * z[2] - y[2] * z[1]) + x[1] * (y[2] * z[0] - y[0] * z[2]) + x[2] * (y[0] * z[1] - y[1] * z[0]));

/**
 * Bloodshot refuses a part whose own scale is about 0.0001 or less, which toy-sized models often have.
 * For such a .glb this gives a copy that is `factor` times larger, to be shown at a scale that much smaller.
 * Every node keeps its number. Any other model comes back as it is, with factor 1.
 */
export function enlargeTiny(model: Uint8Array): { model: Uint8Array; factor: number } {
  const scene = readScene(model), { json } = scene, root = json.scenes?.[json.scene ?? 0];
  let least = Infinity;
  const visit = (index: number, above: Pose) => {
    const node = json.nodes[index], [x, y, z, o] = localPose(node);
    const pose: Pose = [apply(above, x, 0), apply(above, y, 0), apply(above, z, 0), apply(above, o, 1)];
    if (volume(pose) > 0) least = Math.min(least, volume(pose));
    for (const child of node.children ?? []) visit(child, pose);
  };
  for (const index of root?.nodes ?? []) visit(index, [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]]);
  if (!scene.glb || least > 1e-11) return { model, factor: 1 };
  const factor = Math.cbrt(1e-9 / least);
  root.nodes = [json.nodes.push({ scale: [factor, factor, factor], children: root.nodes }) - 1];
  // A lamp that is further away has to be that much brighter to light the same.
  for (const light of json.extensions?.KHR_lights_punctual?.lights ?? [])
    if (light.type !== "directional") light.intensity = (light.intensity ?? 1) * factor * factor;
  return { model: writeScene(scene), factor };
}

/**
 * A script baked for a model. An object the script moves without placing starts where the model has it.
 * One it leaves in place keeps no position of its own, so it goes along with whatever it is part of.
 */
export function bakeForModel(source: string, model: Uint8Array, options: { fps?: number; scale?: number } = {}): Baked {
  const { ok, ir, diagnostics } = compile(source);
  if (!ok) throw new Error(diagnostics.filter(d => d.severity === "error").map(d => `line ${d.line}: ${d.message} (${d.code})`).join("\n"));
  const baked = bake(ir!, { fps: options.fps, objectPositions: partPositions(readScene(model).json, options.scale) });
  baked.scenes.forEach((scene, i) => {
    for (const [name, track] of Object.entries(scene.objects)) {
      const still = track.position.every(p => String(p) === String(track.position[0]));
      if (still && !ir!.scenes[i].objects![name].at) track.position = track.position.map(() => null);
    }
  });
  return baked;
}
