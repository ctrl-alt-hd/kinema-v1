import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
// @ts-expect-error no type declarations
import validator from "gltf-validator";
import { compile } from "@kinema/compiler";
import { bake, createSampler } from "@kinema/runtime";
import { addKinema, faceTravel, movables, poseOf, readScene, thingPose, writeScene, CAMERA_NAME } from "../src/index.js";
import { character, demoScene } from "./fixture.js";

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
const compiled = () => { const r = compile(SCRIPT); assert.equal(r.ok, true, JSON.stringify(r.diagnostics)); return r.ir!; };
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
  // Arm is inside Robot. Fan has its own animation, so it is moved from above.
  assert.deepEqual(movables(json).map(m => [m.node, m.held]), [[0, undefined], [1, undefined], [2, undefined], [3, undefined], [5, [5]]]);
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
    const sampler = createSampler(ir);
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

for (const beside of [true, false]) {
  test(`a character walks on while it is moved and turned (skeleton ${beside ? "beside" : "around"} its shape)`, async () => {
    const scene = character(beside), [thing, ...others] = movables(scene.json);
    assert.deepEqual([thing.node, thing.name, thing.held, others.length], beside ? [2, "body", [0, 2], 0] : [3, "body", [3], 0]);
    const at = thing.rest.translation[0];
    const { ir } = compile(`scene "s"\nanchor front at 0 1 9\nanchor home at ${at} 0 0\nanchor far at ${at - 4} 0 2\nobject man at home\ncamera at front\ncamera look at home\nmove man to far for 2s\nmeanwhile spin man medium for 2s\n`);
    const bytes = writeScene(addKinema(scene, bake(ir!, { fps: 30 }), { scale: 1, things: { man: thing.node } }));
    const report = await validator.validateBytes(bytes);
    assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages));

    /** Where the shape's points are on screen, skeleton included. */
    const points = (gltf: any, clip: string, time: number): THREE.Vector3[] => {
      const mixer = new THREE.AnimationMixer(gltf.scene), action = mixer.clipAction(gltf.animations.find((a: any) => a.name === clip));
      action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; action.play();
      mixer.setTime(time);
      gltf.scene.updateMatrixWorld(true);
      const body = gltf.scene.getObjectByName("body");
      return Array.from({ length: 6 }, (_, i) => body.localToWorld(body.getVertexPosition(i, new THREE.Vector3())));
    };
    const still = await load(writeScene(scene)), moved = await load(bytes), sampler = createSampler(ir!);
    for (const t of [0, 0.5, 1, 1.9]) {
      const { position, rotation } = sampler.sampleAt(t).objects.man;
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotation * Math.PI / 180);
      const want = points(still, "swing", t).map(p => p.sub(new THREE.Vector3(at, 0, 0)).applyQuaternion(turn).add(new THREE.Vector3(...position!)));
      points(moved, "Kinema", t).forEach((p, i) => near(p.toArray(), want[i].toArray(), 2e-3, `point ${i} at ${t}`));
    }
  });
}

test("the scene's own movement: chosen by number, repeated to the end, or left out", async () => {
  const scene = character(true), { json } = scene;
  // A second movement of the same part, the other way round.
  json.animations.push({ name: "back", channels: json.animations[0].channels, samplers: [{ input: 3, output: 4, interpolation: "STEP" }] });
  const { ir } = compile(`scene "s"\nanchor front at 0 1 9\nanchor home at 0 0 0\ncamera at front\ncamera look at home\nhold for 3.5s\n`);
  const chest = async (motion?: any) => {
    const bytes = writeScene(addKinema(scene, bake(ir!, { fps: 30 }), { scale: 1, motion }));
    const report = await validator.validateBytes(bytes);
    assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages));
    const gltf = await load(bytes), mixer = new THREE.AnimationMixer(gltf.scene), action = mixer.clipAction(gltf.animations[0]);
    action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; action.play();
    return [0.5, 1, 1.5, 2.25, 3.4].map(time => {
      action.paused = false;
      mixer.setTime(time);
      return Math.round(2 * Math.acos(gltf.scene.getObjectByName("chest").quaternion.w) * 180 / Math.PI);
    });
  };
  const once = await chest(), again = await chest({ play: 0, repeat: true });
  assert.deepEqual(once.slice(1), [90, 90, 90, 90]);
  assert.equal(once[0], 45);
  near(again, [45, 90, 45, again[3], again[4]], 1, "over and over");
  assert.ok(again[3] > 15 && again[3] < 30 && again[4] > 30 && again[4] < 45, String(again));
  assert.deepEqual(await chest({ play: 1, repeat: true }), [0, 90, 0, 0, 0]);
  assert.deepEqual(await chest({ play: "none", repeat: true }), [0, 0, 0, 0, 0]);
});

test("things turn to face the way they go", async () => {
  const turned = (moves: string, facing: Record<string, number> = { thing2: 0 }) => {
    const { ir, diagnostics } = compile(`scene "s"\nanchor home at 0 0 0\nanchor east at 3 0 0\nanchor north at 3 0 -3\nanchor high at 0 2 0\nobject thing2 at home\ncamera at north\ncamera look at home\n${moves}\n`);
    assert.ok(ir, JSON.stringify(diagnostics));
    const { times, objects } = faceTravel(bake(ir, { fps: 30 }), facing).scenes[0];
    return (time: number) => Math.round(objects.thing2.rotation[times.findIndex(t => t >= time - 1e-6)] * 10) / 10;
  };
  const corner = turned("move thing2 to east for 2s\nmove thing2 to north for 2s\nhold for 1s\nmove thing2 to east for 2s");
  // It sets off at the start already facing right, turns at the corner, keeps facing that way while it waits, and turns round.
  assert.deepEqual([0, 1, 1.9, 2.6, 4.9].map(corner), [90, 90, 90, 180, 180]);
  assert.ok(corner(2.2) > 100 && corner(2.2) < 170, String(corner(2.2)));
  assert.equal(Math.abs(corner(6.5)), 0);
  const waited = turned("hold for 1s\nmove thing2 to east for 2s");
  assert.deepEqual([0, 1, 2].map(waited), [0, 0, 90]);
  // After three quarters of a turn on the spot, the way to the right is half a turn further, not a turn and a half back.
  assert.equal(((turned("spin thing2 fast for 2.25s\nmove thing2 to east for 2s")(4) % 360) + 360) % 360, 90);
  assert.equal(turned("move thing2 to east for 2s", { thing2: 90 })(1), 0);
  assert.equal(turned("move thing2 to east for 2s", {})(1), 0);
  assert.equal(turned("move thing2 to high for 2s")(1), 0);
  for (const pace of ["slowly", "fast"]) assert.equal(turned(`move thing2 to east ${pace}`)(1), 90);

  // In the saved copy, the character's front points along its path.
  const { ir } = compile(`scene "s"\nanchor home at 0 0 0\nanchor far at 2 0 -3\nobject thing2 at home\ncamera at far\ncamera look at home\nhold for 0.5s\nmove thing2 to far for 3s\n`);
  const bytes = writeScene(addKinema(character(true), bake(ir!, { fps: 30 }), { scale: 1, things: { thing2: 2 }, facing: { thing2: 0 }, motion: { play: "none", repeat: false } }));
  const gltf = await load(bytes), mixer = new THREE.AnimationMixer(gltf.scene), body = gltf.scene.getObjectByName("chest");
  mixer.clipAction(gltf.animations[0]).play();
  const at = (time: number) => { mixer.setTime(time); gltf.scene.updateMatrixWorld(true); return body.matrixWorld.clone(); };
  const a = at(1.9), b = at(2.1), way = new THREE.Vector3().setFromMatrixPosition(b).sub(new THREE.Vector3().setFromMatrixPosition(a)).normalize();
  near(new THREE.Vector3(0, 0, 1).transformDirection(a).toArray(), way.toArray(), 1e-3, "front and way");
});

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
