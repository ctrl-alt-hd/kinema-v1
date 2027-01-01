import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { readScene } from "@kinema/adapter-gltf";
import { bakeForModel, enlargeTiny, partPositions, prepare } from "../src/index.js";
import { character } from "../../gltf/test/fixture.js";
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

test("a character is handed over as shapes without a skeleton, under a node the script can move", async () => {
  const scene = character(true), before = JSON.stringify(scene.json);
  const { model, motion } = await prepare(scene, { objects: ["thing2"], duration: 5, motion: { play: "all", repeat: true } });
  assert.equal(JSON.stringify(scene.json), before);
  const { json } = readScene(model);
  assert.ok(!json.skins && !json.animations && json.nodes.every((n: any) => n.skin === undefined));
  near(partPositions(json).thing2, [0, 0, 0], "where the character stands");
  const length = new DataView(motion!.buffer, motion!.byteOffset).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(motion!.subarray(4, 4 + length)));
  assert.deepEqual([head.length, head.samples, head.repeat, head.shapes.length, head.shapes[0].count], [1, 61, true, 1, 6]);
  const numbers = [...new Float32Array(new Uint8Array(motion!.subarray(4 + length)).buffer)], last = head.shapes[0].offset + 60 * 36;
  near(numbers.slice(5 * 6, 5 * 6 + 3), [0, 2, 0], "the top at the start");
  near(numbers.slice(last + 5 * 6, last + 5 * 6 + 3), [-1, 1, 0], "the top after a quarter turn to the side");
});

test("a model in which nothing moves by itself is left as it is", async () => {
  const scene = readScene(litRoom());
  const { model, motion } = await prepare(scene, { objects: ["Robot"], duration: 5, motion: { play: "none", repeat: false } });
  assert.deepEqual(readScene(model).json, scene.json);
  assert.equal(motion, undefined);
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
