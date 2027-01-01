import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
// @ts-expect-error no type declarations
import validator from "gltf-validator";
import { compile } from "@kinema/compiler";
import { createTimeline } from "@kinema/runtime";
import { bake, createSampler } from "@kinema/runtime";
import { toGltf, lookAtQuaternion } from "../src/index.js";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const bakedOf = (path: string, fps = 30) => {
  const r = compile(read(path));
  assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  return { ir: r.ir!, baked: bake(r.ir!, { fps }) };
};
/** Reads an accessor back out of the embedded buffer. */
function floats(gltf: any, index: number): number[] {
  const a = gltf.accessors[index];
  const view = gltf.bufferViews[a.bufferView];
  const bytes = Buffer.from(gltf.buffers[0].uri.split(",")[1], "base64");
  const width = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type as "SCALAR" | "VEC3" | "VEC4"];
  return Array.from(new Float32Array(bytes.buffer, bytes.byteOffset + view.byteOffset, a.count * width));
}
const channel = (gltf: any, node: number, path: string) => {
  const c = gltf.animations[0].channels.find((x: any) => x.target.node === node && x.target.path === path);
  const s = gltf.animations[0].samplers[c.sampler];
  return { times: floats(gltf, s.input), values: floats(gltf, s.output) };
};

test("lookAtQuaternion matches Three.js, including straight up and down", () => {
  const camera = new THREE.PerspectiveCamera();
  const cases: [number[], number[]][] = [
    [[0, 2, 8], [0, 1, 0]], [[5, 1, -3], [0, 1, 0]], [[-2, 6, 2], [1, 0, 1]], [[0, 5, 0], [0, 1, 0]], [[0, 0, 0], [0, 4, 0]],
    [[3, 3, 3], [3, 3, 3]], [[1, 2, 3], [1, 2, -9]], [[1, 2, 3], [9, 2, 3]],
  ];
  for (const [eye, target] of cases) {
    camera.position.set(eye[0], eye[1], eye[2]);
    camera.lookAt(target[0], target[1], target[2]);
    const q = lookAtQuaternion(eye as any, target as any);
    const dot = Math.abs(q[0] * camera.quaternion.x + q[1] * camera.quaternion.y + q[2] * camera.quaternion.z + q[3] * camera.quaternion.w);
    assert.ok(dot > 1 - 1e-9, `${eye} -> ${target}: ${q} vs ${camera.quaternion.toArray()}`);
  }
  // Through a loop the file says what is up; the camera turns with it.
  const loop = createTimeline('scene "l"\nanchor c at 0 1 0\nanchor a at 3 2 8\ncamera at a\ncamera look at c\nloop up around c for 4s\n');
  for (let t = 0; t <= 4; t += 0.25) {
    const { position, target, up } = loop.sampleAt(t).camera;
    camera.up.set(...up); camera.position.set(...position); camera.lookAt(...target);
    const q = lookAtQuaternion(position, target, up);
    assert.ok(Math.abs(q[0] * camera.quaternion.x + q[1] * camera.quaternion.y + q[2] * camera.quaternion.z + q[3] * camera.quaternion.w) > 1 - 1e-9, `loop at ${t}`);
  }
});

test("every exported file passes the Khronos glTF validator with no errors or warnings", async () => {
  for (const path of ["conformance/showroom.kinema", "conformance/timeline.kinema", "conformance/intro.kinema", "examples/gallery.kinema", "conformance/all-statements.kinema", "conformance/loops.kinema"]) {
    const gltf = toGltf(bakedOf(path).baked, { aspectRatio: 16 / 9 });
    const report = await validator.validateString(JSON.stringify(gltf), { maxIssues: 50 });
    const issues = report.issues.messages.filter((m: any) => m.severity <= 1);
    assert.deepEqual(issues, [], path);
    assert.equal(report.issues.numErrors, 0, path);
    assert.equal(report.issues.numWarnings, 0, path);
    assert.equal(report.info.animationCount, 1);
  }
});

test("the camera track is the sampler's track, over the file's whole timeline", () => {
  const { ir, baked } = bakedOf("conformance/showroom.kinema", 24);
  const gltf = toGltf(baked);
  const sampler = createSampler(ir);
  const t = channel(gltf, 0, "translation");
  const r = channel(gltf, 0, "rotation");
  assert.equal(gltf.nodes[0].name, "KinemaCamera");
  assert.equal(t.times.length, 21 * 24 + 1);
  assert.deepEqual([t.times[0], t.times.at(-1)], [0, 21]);
  for (let i = 1; i < t.times.length; i++) assert.ok(t.times[i] > t.times[i - 1]);
  const camera = new THREE.PerspectiveCamera();
  for (const i of [0, 37, 144, 312, 313, 400, t.times.length - 1]) {
    const s = sampler.sampleAt(t.times[i]).camera;
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(t.values[i * 3 + k] - s.position[k]) < 1e-5, `position at ${t.times[i]}`);
    camera.position.set(s.position[0], s.position[1], s.position[2]);
    camera.lookAt(s.target[0], s.target[1], s.target[2]);
    const q = r.values.slice(i * 4, i * 4 + 4);
    assert.ok(Math.abs(q[0] * camera.quaternion.x + q[1] * camera.quaternion.y + q[2] * camera.quaternion.z + q[3] * camera.quaternion.w) > 1 - 1e-6, `rotation at ${t.times[i]}`);
    assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-6);
  }
  // Consecutive rotations stay on the same side, so players interpolate the short way.
  for (let i = 1; i < r.times.length; i++) {
    const a = r.values.slice((i - 1) * 4, i * 4), b = r.values.slice(i * 4, i * 4 + 4);
    assert.ok(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] >= 0);
  }
  // The camera's starting state is also the node's rest pose.
  assert.deepEqual(gltf.nodes[0].translation, [0, 1.7, 10]);
  assert.ok(Math.abs(gltf.cameras[0].perspective.yfov - (45 * Math.PI) / 180) < 1e-12);
});

test("objects, zoom, and what core glTF cannot carry", () => {
  const { baked } = bakedOf("conformance/showroom.kinema", 24);
  const gltf = toGltf(baked);
  assert.deepEqual(gltf.nodes.map((n: any) => n.name), ["KinemaCamera", "door", "cover", "car_body"]);
  // door: placed at "closed", moves to "open" over the first six seconds, and only exists in scene one.
  const door = channel(gltf, 1, "translation");
  assert.deepEqual(door.values.slice(0, 3), [0, 1.5, 6]);
  assert.deepEqual(door.values.slice(144 * 3, 144 * 3 + 3), [3, 1.5, 6]);
  assert.ok(door.times.at(-1)! < 13);
  // cover is never placed by the script: no translation track, so it stays where the application has it.
  assert.equal(gltf.animations[0].channels.some((c: any) => c.target.node === 2 && c.target.path === "translation"), false);
  // car_body spins 180 degrees about +Y in scene two.
  const spin = channel(gltf, 3, "rotation");
  assert.deepEqual(spin.values.slice(0, 4), [0, 0, 0, 1]);
  const end = spin.values.slice(-4);
  assert.ok(Math.abs(end[1] - 1) < 1e-6 && Math.abs(end[3]) < 1e-6);
  // The zoom needs KHR_animation_pointer, and says so.
  assert.deepEqual(gltf.extensionsUsed, ["KHR_animation_pointer"]);
  const pointer = gltf.animations[0].channels.find((c: any) => c.target.path === "pointer");
  assert.equal(pointer.target.extensions.KHR_animation_pointer.pointer, "/cameras/0/perspective/yfov");
  assert.equal(toGltf(bakedOf("conformance/intro.kinema").baked).extensionsUsed, undefined);

  const extra = gltf.animations[0].extras.kinema;
  assert.deepEqual(extra.scenes.map((s: any) => [s.name, s.start, s.end, s.transition.type]), [["arrival", 0, 13, "cut"], ["detail", 13, 21, "fade"]]);
  assert.deepEqual(extra.events, [{ type: "wait", name: "start", scene: "arrival", time: 0 }, { type: "cue", name: "lights_up", scene: "arrival", time: 6 }]);
  assert.deepEqual(extra.visibility.cover, [{ time: 0, value: true }, { time: 6, value: false }]);
  assert.deepEqual([extra.lights.key.level[0], extra.lights.key.level[96]], [20, 100]);
  assert.deepEqual(extra.sounds.theme.plays, [{ start: 6, end: 13 }]);
  assert.deepEqual(extra.sounds.ambience.plays, [{ start: 0, end: 13 }]);
  assert.throws(() => toGltf({} as any), /expects baked tracks/);
});
