import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
// @ts-expect-error no type declarations
import validator from "gltf-validator";
import { compileV1 } from "@kinema/compiler";
import { bake, createSamplerV1 } from "@kinema/runtime";
import { addKinema, movable, poseOf, readScene, thingPose, writeScene, CAMERA_NAME } from "../src/index.js";
import { demoScene } from "./fixture.js";

const SCRIPT = `scene "room"
anchor front at 0 1.5 9
anchor middle at 0 0.8 0
anchor side at 9 2 0
anchor lampHome at 0.6 1.1 0.2
anchor shelf at -1 2.5 0.5
anchor robotHome at -2.2 0.6 1
object lamp at lampHome
object robot at robotHome
camera at front
camera look at middle
fly to side medium
meanwhile move lamp to shelf slowly
meanwhile spin robot fast for 3s
zoom in medium for 2s
meanwhile grow lamp to 200% for 2s
`;
// Three.js reports loading progress with a browser class that Node does not have.
(globalThis as any).ProgressEvent ??= class extends Event {};
const compiled = () => { const r = compileV1(SCRIPT); assert.equal(r.ok, true, JSON.stringify(r.diagnostics)); return r.ir!; };
const load = (bytes: Uint8Array) => new Promise<any>((done, fail) =>
  new GLTFLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, "", done, fail));
const near = (a: ArrayLike<number>, b: ArrayLike<number>, eps: number, what: string) => {
  for (let i = 0; i < b.length; i++) assert.ok(Math.abs(a[i] - b[i]) < eps, `${what}: ${Array.from(a)} vs ${Array.from(b)}`);
};

test("a .glb is read and written back byte for byte in meaning", () => {
  const scene = demoScene();
  const again = readScene(writeScene(scene));
  assert.equal(again.glb, true);
  assert.deepEqual(again.json, scene.json);
  assert.deepEqual([...again.bin!.subarray(0, scene.bin!.length)], [...scene.bin!]);
  const text = readScene(writeScene(demoScene(false)));
  assert.equal(text.glb, false);
  assert.equal(text.bin, undefined);
});

test("which parts of a scene Kinema can move", () => {
  const { json } = demoScene();
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(n => movable(json, n)), [true, true, true, true, false, false]); // Arm is inside Robot; Fan has its own animation
});

for (const glb of [true, false]) {
  test(`the saved copy of a ${glb ? ".glb" : ".gltf"} is valid, keeps the scene, and Three.js plays the camera and the things as the studio shows them`, async () => {
    const ir = compiled(), scale = 1;
    const original = demoScene(glb);
    const copy = addKinema(original, bake(ir, { fps: 30 }), { scale, things: { lamp: 2, robot: 3 }, aspectRatio: 16 / 9 });
    const bytes = writeScene(copy);

    const report = await validator.validateBytes(bytes);
    assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages));
    assert.equal(report.issues.numWarnings, 0, JSON.stringify(report.issues.messages));

    // Nothing of the original is changed or lost.
    assert.deepEqual(copy.json.meshes, original.json.meshes);
    assert.deepEqual(copy.json.nodes.slice(0, 6), original.json.nodes);
    assert.deepEqual(copy.json.animations[1], original.json.animations[0]);
    assert.deepEqual(copy.json.accessors.slice(0, 5), original.json.accessors);
    assert.equal(copy.json.animations[0].name, "Kinema");
    // The fan's own spin runs along in the Kinema animation.
    assert.deepEqual(copy.json.animations[0].channels.at(-1).target, { node: 5, path: "rotation" });
    assert.deepEqual(copy.json.scenes[0].nodes, [0, 1, 2, 3, 5, 6]);
    assert.deepEqual(copy.json.extensionsUsed, ["KHR_animation_pointer"]);

    const gltf = await load(bytes);
    const camera = gltf.cameras.find((c: THREE.Camera) => c.name === CAMERA_NAME || c.parent?.name === CAMERA_NAME) ?? gltf.scene.getObjectByName(CAMERA_NAME);
    assert.ok(camera, "the camera is in the file");
    const clip = gltf.animations.find((a: THREE.AnimationClip) => a.name === "Kinema");
    assert.ok(Math.abs(clip.duration - ir.duration) < 1e-6);
    assert.ok(clip.tracks.some((k: THREE.KeyframeTrack) => k.name.startsWith("Fan.")), "the fan spins in the Kinema clip");
    const mixer = new THREE.AnimationMixer(gltf.scene);
    mixer.clipAction(clip).play();
    const sampler = createSamplerV1(ir);
    const expected = new THREE.PerspectiveCamera();
    for (const t of [0, 1.5, 4, 7.9, ir.duration - 0.01]) {
      mixer.setTime(t);
      gltf.scene.updateMatrixWorld(true);
      const s = sampler.sampleAt(t);
      expected.position.fromArray(s.camera.position);
      expected.lookAt(new THREE.Vector3(...s.camera.target));
      near(camera.getWorldPosition(new THREE.Vector3()).toArray(), s.camera.position, 2e-3, `camera position at ${t}`);
      assert.ok(Math.abs(camera.getWorldQuaternion(new THREE.Quaternion()).dot(expected.quaternion)) > 1 - 1e-5, `camera aim at ${t}`);
      for (const [name, node] of [["lamp", 2], ["robot", 3]] as const) {
        const want = thingPose(poseOf(original.json.nodes[node]), s.objects[name], scale);
        const part = gltf.scene.getObjectByName(original.json.nodes[node].name);
        near(part.position.toArray(), want.translation, 2e-3, `${name} position at ${t}`);
        assert.ok(Math.abs(part.quaternion.dot(new THREE.Quaternion(...want.rotation))) > 1 - 1e-5, `${name} turn at ${t}`);
        near(part.scale.toArray(), want.scale, 2e-3, `${name} size at ${t}`);
      }
    }
    // The lamp keeps its tilt and its shape while it moves and grows; the robot turns about the vertical.
    mixer.setTime(ir.duration - 0.001);
    near(gltf.scene.getObjectByName("Lamp").scale.toArray(), [0.4, 1.2, 0.4], 1e-2, "lamp grown");
    near(gltf.scene.getObjectByName("Lamp").position.toArray(), [-1, 2.5, 0.5], 1e-2, "lamp on the shelf");
  });
}

test("a scene in other units: the camera path is written in the scene's units", async () => {
  const ir = compiled(), scale = 0.01; // a scene a hundred times bigger than Kinema's meters
  const copy = addKinema(demoScene(), bake(ir, { fps: 30 }), { scale });
  const camera = copy.json.nodes.at(-1);
  near(camera.translation, [0, 150, 900], 1e-3, "camera start");
  assert.equal(copy.json.cameras[0].perspective.znear, 5);
  assert.equal(copy.json.animations[0].extras.kinema.scale, 0.01);
  assert.equal(copy.json.animations[0].channels.length, 4); // the camera's position, aim and zoom, and the fan's own spin
});

test("what cannot be done is refused in plain words", () => {
  const baked = bake(compiled(), { fps: 30 });
  assert.throws(() => addKinema(demoScene(), baked, { scale: 1, things: { lamp: 4 } }), /"lamp" cannot be moved/);
  const once = addKinema(demoScene(), baked, { scale: 1 });
  assert.throws(() => addKinema(once, baked, { scale: 1 }), /already has a Kinema camera/);
  assert.throws(() => readScene(new Uint8Array([0x67, 0x6c, 0x54, 0x46, 1, 0, 0, 0, 12, 0, 0, 0])), /version 2/);
});
