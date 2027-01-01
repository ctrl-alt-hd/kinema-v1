import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { readScene } from "@kinema/adapter-gltf";
import { bakeForModel, enlargeTiny, partPositions } from "../src/index.js";
import { litRoom, SCRIPT } from "./room.js";

// Three.js reports loading progress with a browser class that Node does not have.
(globalThis as any).ProgressEvent ??= class extends Event {};
const near = (a: readonly number[], b: readonly number[], what: string) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${what}: ${a} is not ${b}`));

test("parts are found where Three.js puts them, at any scale", async () => {
  const model = litRoom();
  const gltf = await new GLTFLoader().parseAsync(model.slice().buffer, "");
  gltf.scene.updateMatrixWorld(true);
  const parts = partPositions(readScene(model).json), big = partPositions(readScene(model).json, 10);
  assert.ok(Object.keys(parts).length >= 11);
  near(parts.thing4, parts.Arm, "the studio's name for the arm");
  for (const [name, at] of Object.entries(parts)) {
    if (/^thing\d+$/.test(name)) continue;
    const want = gltf.scene.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()).toArray();
    near(at, want, name);
    near(big[name], want.map(v => v * 10), `${name} at scale 10`);
  }
});

test("an object starts where the model has it, and one that is left in place keeps no position of its own", () => {
  const { scenes: [room, close] } = bakeForModel(SCRIPT, litRoom());
  near(room.objects.my_shelf.position[0]!, [1, 0.5, 2], "shelf at the start");
  near(room.objects.my_shelf.position.at(-1)!, [1, 1.6, 2], "shelf at the end");
  for (const still of [room.objects.cup, room.objects.Robot, close.objects.Robot]) assert.ok(still.position.every(p => p === null));
  const placed = bakeForModel(SCRIPT.replace("object cup", "object cup at high"), litRoom()).scenes[0].objects.cup;
  assert.deepEqual(placed.position[0], [1, 1.6, 2]);
});

test("a model too small for Bloodshot is enlarged, and nothing in it moves or changes its number", () => {
  const room = litRoom(), small = litRoom(0.00005), { model, factor } = enlargeTiny(small);
  assert.deepEqual(enlargeTiny(room), { model: room, factor: 1 });
  assert.ok(factor > 1);
  const before = partPositions(readScene(small).json, 20000), after = partPositions(readScene(model).json, 20000 / factor);
  for (const [name, at] of Object.entries(before)) near(after[name], at, name);
});

test("mistakes are reported before Bloodshot is started", () => {
  assert.throws(() => bakeForModel(SCRIPT.replace("spin cup", "spin plate"), litRoom()), /line \d+: .*\(K\d{3}\)/s);
  const bin = new URL("../src/bin.ts", import.meta.url).pathname;
  const run = (...args: string[]) => spawnSync("npx", ["tsx", bin, ...args], { encoding: "utf8" });
  const none = run(), wrong = run("a.kinema", "--model", "a.glb", "--bloodshot", "/nowhere", "-o", "a.mp4");
  assert.deepEqual([none.status, wrong.status], [2, 1]);
  assert.match(none.stderr, /Usage:/);
  assert.match(wrong.stderr, /not a copy of Bloodshot/);
});
