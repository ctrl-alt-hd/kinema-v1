// A small 3D scene, written by hand as glTF: a floor, a table, a tilted lamp, a robot with an arm,
// and a fan that already has an animation of its own. Used by the tests and to try the studio.

import { writeScene } from "../src/scene.js";
import type { SceneFile } from "../src/scene.js";

export function demoScene(glb = true): SceneFile {
  // One cube, one unit wide, centred on the origin.
  const p = [-0.5, 0.5];
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  for (const [n, u, v] of faces) {
    const base = positions.length / 3;
    for (const a of p) for (const b of p) { positions.push(...n.map((c, i) => c * 0.5 + u[i] * a + v[i] * b)); normals.push(...n); }
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const fanTimes = [0, 1, 2, 3, 4];
  const fanTurns = fanTimes.flatMap(t => { const h = (t * Math.PI) / 4; return [0, 0, Math.sin(h), Math.cos(h)]; });
  const parts = [new Float32Array(positions), new Float32Array(normals), new Uint16Array(indices), new Float32Array(fanTimes), new Float32Array(fanTurns)];
  const bufferViews: any[] = [];
  let length = 0;
  for (const part of parts) { length += (4 - (length % 4)) % 4; bufferViews.push({ buffer: 0, byteOffset: length, byteLength: part.byteLength }); length += part.byteLength; }
  const bin = new Uint8Array(length);
  parts.forEach((part, i) => bin.set(new Uint8Array(part.buffer), bufferViews[i].byteOffset));
  bufferViews[0].target = bufferViews[1].target = 34962; bufferViews[2].target = 34963;

  const colours: [string, number[]][] = [["floor", [0.35, 0.36, 0.4]], ["wood", [0.72, 0.45, 0.2]], ["lamp", [1, 0.6, 0.27]], ["robot", [0.48, 0.36, 1]], ["fan", [0.21, 0.91, 1]]];
  const mesh = (material: number) => ({ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material }] });
  const tilt = Math.sin(0.15);
  const json = {
    asset: { version: "2.0", generator: "Kinema test scene" },
    scene: 0,
    scenes: [{ name: "Room", nodes: [0, 1, 2, 3, 5] }],
    nodes: [
      { name: "Floor", mesh: 0, translation: [0, -0.05, 0], scale: [8, 0.1, 8] },
      { name: "Table", mesh: 1, translation: [0, 0.4, 0], scale: [2, 0.8, 1.2] },
      { name: "Lamp", mesh: 2, translation: [0.6, 1.1, 0.2], rotation: [0, 0, tilt, Math.cos(0.15)], scale: [0.2, 0.6, 0.2] },
      { name: "Robot", mesh: 3, translation: [-2.2, 0.6, 1], scale: [0.6, 1.2, 0.6], children: [4] },
      { name: "Arm", mesh: 3, translation: [0.9, 0.2, 0], scale: [0.8, 0.15, 0.3] },
      { name: "Fan", mesh: 4, translation: [2.4, 1.6, -1.5], scale: [1.4, 0.1, 0.2] },
    ],
    meshes: colours.map((_, i) => mesh(i)),
    materials: colours.map(([name, c]) => ({ name, pbrMetallicRoughness: { baseColorFactor: [...c, 1], metallicFactor: 0, roughnessFactor: 0.8 } })),
    animations: [{ name: "FanSpin", channels: [{ sampler: 0, target: { node: 5, path: "rotation" } }], samplers: [{ input: 3, output: 4, interpolation: "LINEAR" }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: "VEC3", min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5126, count: 24, type: "VEC3" },
      { bufferView: 2, componentType: 5123, count: 36, type: "SCALAR" },
      { bufferView: 3, componentType: 5126, count: 5, type: "SCALAR", min: [0], max: [4] },
      { bufferView: 4, componentType: 5126, count: 5, type: "VEC4" },
    ],
    bufferViews,
    buffers: [glb ? { byteLength: length } : { byteLength: length, uri: `data:application/octet-stream;base64,${Buffer.from(bin).toString("base64")}` }],
  };
  return glb ? { json, bin, glb: true } : { json, glb: false };
}

// `tsx adapters/gltf/test/fixture.ts out.glb` writes the scene to a file.
if (process.argv[1]?.endsWith("fixture.ts") && process.argv[2]) {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(process.argv[2], writeScene(demoScene(!process.argv[2].endsWith(".gltf"))));
}

/** A small character: a shape on a skeleton of two joints that swings by itself for one second. `beside`: the skeleton stands beside the shape in the file, not above it. */
export function character(beside: boolean): SceneFile {
  const points = [-0.2, 0, 0, 0.2, 0, 0, 0, 1, 0, -0.2, 1, 0, 0.2, 1, 0, 0, 2, 0];
  const floats = new Float32Array([...points, ...Array.from({ length: 6 }, () => [1, 0, 0, 0]).flat(),
    ...[0, 1].flatMap(j => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -j, 0, 1]), 0, 1, 0, 0, 0, 1, 0, 0, Math.SQRT1_2, Math.SQRT1_2]);
  const joints = new Uint8Array([0, 0, 0, 1, 1, 1].flatMap(j => [j, 0, 0, 0]));
  const bin = new Uint8Array(floats.byteLength + joints.length);
  bin.set(new Uint8Array(floats.buffer)); bin.set(joints, floats.byteLength);
  const sizes = [72, 96, 128, 8, 32, 24];
  return { glb: true, bin, json: {
    asset: { version: "2.0" }, scene: 0,
    scenes: [{ nodes: beside ? [0, 2] : [3] }],
    nodes: [{ name: "hip", children: [1] }, { name: "chest", translation: [0, 1, 0] }, { name: "body", mesh: 0, skin: 0 },
      ...(beside ? [] : [{ name: "Z_UP", matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0, 0, 1], children: [0, 2] }])],
    skins: [{ joints: [0, 1], inverseBindMatrices: 2 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, WEIGHTS_0: 1, JOINTS_0: 5 } }] }],
    animations: [{ name: "swing", channels: [{ sampler: 0, target: { node: 1, path: "rotation" } }], samplers: [{ input: 3, output: 4 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: sizes.map((byteLength, i) => ({ buffer: 0, byteOffset: sizes.slice(0, i).reduce((a, b) => a + b, 0), byteLength })),
    accessors: [
      { bufferView: 0, componentType: 5126, count: 6, type: "VEC3", min: [-0.2, 0, 0], max: [0.2, 2, 0] },
      { bufferView: 1, componentType: 5126, count: 6, type: "VEC4" }, { bufferView: 2, componentType: 5126, count: 2, type: "MAT4" },
      { bufferView: 3, componentType: 5126, count: 2, type: "SCALAR", min: [0], max: [1] },
      { bufferView: 4, componentType: 5126, count: 2, type: "VEC4" }, { bufferView: 5, componentType: 5121, count: 6, type: "VEC4" },
    ],
  } };
}
