import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { compile } from "@kinema/compiler";
import { KinemaPlayer, createSampler } from "@kinema/runtime-three";
import { PRESETS } from "../src/presets.js";
import { describeLimits, isVertical, moveAt, pitchOf, rollOf } from "../src/limits.js";

const byId = (id: string) => PRESETS.find(p => p.id === id)!;
const build = (id: string) => {
  const preset = byId(id);
  const result = compile(preset.source);
  assert.equal(result.ok, true, `${id}: ${JSON.stringify(result.diagnostics)}`);
  // The read-outs are per scene; these presets have one scene unless a test says otherwise.
  const sampler = createSampler(result.ir!, { anchors: preset.anchors });
  return { preset, shot: result.ir!.scenes[0], cameraAt: (t: number) => sampler.sampleScene(0, t).camera, diagnostics: result.diagnostics };
};
const texts = (id: string, t: number) => {
  const { preset, shot, cameraAt } = build(id);
  return describeLimits(shot, cameraAt, t, Object.keys(preset.anchors ?? {})).map(n => n.text).join("\n");
};

test("every preset compiles; the required presets exist", () => {
  assert.deepEqual(PRESETS.map(p => p.id),
    ["gallery", "pan", "tilt", "push", "straight-down", "tilt-past-vertical", "anchor-override", "reveal", "wait", "scenes"]);
  for (const p of PRESETS) {
    const { diagnostics } = build(p.id);
    assert.deepEqual(diagnostics.map(d => d.code), p.id === "push" ? ["W002"] : [], p.id);
  }
  assert.equal(byId("gallery").source, readFileSync(new URL("../../../examples/gallery.kinema", import.meta.url), "utf8"));
});

test("roll is zero for a level look-at camera and undefined when the view is vertical", () => {
  const camera = new THREE.PerspectiveCamera();
  const up = (sample: { position: number[]; target: number[] }) => {
    camera.position.set(sample.position[0], sample.position[1], sample.position[2]);
    camera.lookAt(sample.target[0], sample.target[1], sample.target[2]);
    return new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).toArray() as [number, number, number];
  };
  const { shot, cameraAt } = build("gallery");
  for (const t of [0, 2, 5, 7, 10]) assert.ok(Math.abs(rollOf(cameraAt(t), up(cameraAt(t)))!) < 1e-6);
  const end = cameraAt(shot.duration);
  assert.equal(isVertical(end), true);
  assert.equal(rollOf(end, up(end)), null);
  // A camera rolled 30° about its view axis reads as 30°.
  const s = { position: [0, 2, 8] as [number, number, number], target: [0, 2, 0] as [number, number, number], up: [0, 1, 0] as [number, number, number], fov: 50 };
  const rad = Math.PI / 6;
  assert.ok(Math.abs(Math.abs(rollOf(s, [Math.sin(rad), Math.cos(rad), 0])!) - 30) < 1e-9);
  assert.ok(Math.abs(pitchOf({ ...s, target: [0, 10, 0] }) - 45) < 1e-9);
});

test("known limits are surfaced when, and only when, they apply", () => {
  // Straight down: only while the camera is directly above its target.
  assert.equal(texts("straight-down", 1), "");
  assert.match(texts("straight-down", 4), /Looking straight down/);
  assert.match(texts("straight-down", 5.5), /Looking straight down/);
  assert.equal(texts("straight-down", 8), "");
  assert.match(texts("gallery", 14.5), /Looking straight down/);
  // Tilt past vertical: 20°/s from level crosses 90° at 4.5 s.
  assert.equal(texts("tilt-past-vertical", 4.4), "");
  assert.match(texts("tilt-past-vertical", 4.6), /Tilt m1 has passed vertical/);
  assert.match(texts("tilt-past-vertical", 7.5), /passed vertical/);
  assert.equal(texts("tilt", 3), "");
  // Anchor overrides: always noted, with the names.
  assert.match(texts("anchor-override", 0), /overrides active for statue, perch/);
  assert.equal(texts("pan", 2), "");
});

test("anchor override preset: positions follow the overrides, timing does not", () => {
  const { preset, shot, cameraAt } = build("anchor-override");
  const plain = createSampler(compile(preset.source).ir!);
  assert.equal(shot.duration, plain.duration);
  assert.deepEqual(cameraAt(0).target, [3, 1.6, -2]);
  assert.deepEqual(plain.sampleAt(0).camera.target, [0, 1.6, 0]);
  cameraAt(shot.duration).position.forEach((v, i) => assert.ok(Math.abs(v - preset.anchors!.perch[i]) < 1e-9));
});

test("moveAt reports the move in progress", () => {
  const { shot } = build("gallery");
  assert.equal(moveAt(shot, 0)!.id, "m1");
  assert.equal(moveAt(shot, 6)!.id, "m2");
  assert.equal(moveAt(shot, 7.99)!.id, "m2");
  assert.equal(moveAt(shot, shot.duration)!.id, "m4");
});

test("dispose stops playback and a disposed player schedules nothing further", () => {
  let pending = 0;
  const clock = { now: () => 0, requestFrame: () => { pending++; return pending; }, cancelFrame: () => { pending--; } };
  const player = KinemaPlayer.create({ script: byId("pan").source, world: { camera: new THREE.PerspectiveCamera() }, clock });
  player.play();
  assert.equal(pending, 1);
  player.dispose();
  assert.equal(pending, 0);
  assert.equal(player.playing, false);
});

test("presets only name subjects the playground world has", () => {
  const world = { objects: ["statue", "crate", "orb", "door"], lights: ["key", "fill", "spot"], sounds: ["hum", "chime", "theme"] };
  for (const p of PRESETS) {
    const subjects = createSampler(compile(p.source).ir!).subjects;
    for (const kind of ["objects", "lights", "sounds"] as const) {
      for (const name of subjects[kind]) assert.ok(world[kind].includes(name), `${p.id}: ${kind} ${name}`);
    }
  }
  const wait = KinemaPlayer.create({ script: PRESETS.find(p => p.id === "wait")!.source, world: { camera: new THREE.PerspectiveCamera() } });
  assert.deepEqual(wait.sampleAt(0).lights, { key: { level: 30 }, spot: { level: 0 } });
});
