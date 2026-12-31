import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as THREE from "three";
import { createPlayback, createTimeline, cssCamera, cssPlace, KinemaCompileError, viewMatrix } from "../src/index.js";
import type { Clock, SampleV1 } from "../src/index.js";

const root = new URL("../../../", import.meta.url);
const showroom = readFileSync(new URL("conformance/v1.0/showroom.kinema", root), "utf8");

test("the runtime depends on no rendering library", () => {
  const pkg = JSON.parse(readFileSync(new URL("packages/runtime/package.json", root), "utf8"));
  assert.deepEqual(Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }).sort(), ["@kinema/compiler", "@kinema/parser"]);
  for (const file of readdirSync(new URL("packages/runtime/src/", root))) {
    const source = readFileSync(new URL(`packages/runtime/src/${file}`, root), "utf8");
    for (const m of source.matchAll(/from "([^"]+)"/g)) assert.match(m[1], /^(\.\/|@kinema\/(compiler|parser)$)/, `${file} imports ${m[1]}`);
    assert.doesNotMatch(source, /\b(document|window|requestAnimationFrame)\.|\bTHREE\b/, file);
  }
});

test("createTimeline: source or IR of either version, by time or by frame", () => {
  const t = createTimeline(showroom);
  assert.deepEqual([t.duration, t.ir.spec, t.scenes.length], [21, "1.0.0", 2]);
  assert.deepEqual(t.sampleFrame(90, 30), t.sampleAt(3));
  assert.deepEqual(t.sampleFrame(72, 24), t.sampleAt(3));
  assert.deepEqual([t.durationInFrames(30), t.durationInFrames(24), t.durationInFrames(29.97), t.frameAt(6, 30)], [630, 504, 630, 180]);
  assert.equal(createTimeline("scene \"x\"\nanchor a at 0 0 5\nanchor b at 0 0 0\nanchor c at 3 0 5\ncamera at a\ncamera look at b\ncut to c\n").durationInFrames(30), 1);
  // Compiled IR, 1.0 or 0.1, gives the same answers as source.
  assert.deepEqual(createTimeline(t.ir).sampleAt(7.5), t.sampleAt(7.5));
  const old = JSON.parse(readFileSync(new URL("conformance/gallery.expected.json", root), "utf8"));
  const gallery = createTimeline(readFileSync(new URL("conformance/gallery.kinema", root), "utf8"));
  assert.deepEqual(createTimeline(old).sampleAt(4).camera, gallery.sampleAt(4).camera);
  assert.throws(() => createTimeline("scene \"x\"\nplay nothing\n"), KinemaCompileError);
  assert.throws(() => t.sampleFrame(1, 0), /fps/);
});

test("createPlayback drives any apply function: no camera, no engine", () => {
  // The "engine" here is a list of strings.
  const shown: string[] = [];
  let now = 0;
  const pending: (() => void)[] = [];
  const clock: Clock = { now: () => now, requestFrame: cb => pending.push(cb), cancelFrame: () => { pending.length = 0; } };
  const step = (ms: number) => { now += ms; pending.splice(0).forEach(cb => cb()); };

  const timeline = createTimeline(showroom);
  const playback = createPlayback(timeline, (s: SampleV1, state) => {
    shown.push(`${s.scene}@${s.sceneTime.toFixed(1)} key=${s.lights.key.level.toFixed(0)} ${state.playing ? "playing" : "stopped"}${state.jumped ? " jumped" : ""}`);
  }, clock);
  const events: string[] = [];
  playback.on("cue", c => events.push(`cue ${c.name}`));
  playback.on("wait", w => events.push(`wait ${w.name}`));
  playback.on("scene", s => events.push(`scene ${s.name}`));
  playback.on("end", () => events.push("end"));

  assert.deepEqual(shown, ["arrival@0.0 key=20 stopped jumped"]);
  playback.play();
  assert.equal(playback.waitingFor, "start");
  step(500);
  assert.equal(playback.time, 0, "a gate holds time still");
  assert.equal(playback.signal("other"), false);
  assert.equal(playback.signal("start"), true);
  step(2000);
  assert.equal(playback.time, 2);
  assert.match(shown.at(-1)!, /^arrival@2\.0 key=60 playing$/);
  step(4500);
  assert.deepEqual(events, ["wait start", "cue lights_up"]);
  playback.seek(14);
  assert.match(shown.at(-1)!, /^detail@1\.0 key=100 playing jumped$/);
  assert.deepEqual(events.slice(2), ["scene detail"]);
  step(8000);
  assert.deepEqual([playback.playing, playback.time, events.at(-1)], [false, 21, "end"]);
  // Seeking back does not stop at the gate, and the cue is ready to act again.
  playback.seek(0);
  playback.play();
  assert.equal(playback.waitingFor, "start");
  playback.dispose();
  const count = shown.length;
  step(1000);
  assert.equal(shown.length, count, "nothing is applied after dispose");
});

test("viewMatrix is the matrix Three.js builds for the same camera", () => {
  const camera = new THREE.PerspectiveCamera();
  const cases: [number[], number[]][] = [[[0, 2, 8], [0, 1, 0]], [[5, 1, -3], [0, 1, 0]], [[-2, 6, 2], [1, 0, 1]], [[0, 5, 0], [0, 1, 0]], [[1, 2, 3], [1, 2, -9]]];
  for (const [position, target] of cases) {
    camera.position.set(position[0], position[1], position[2]);
    camera.lookAt(target[0], target[1], target[2]);
    camera.updateMatrixWorld(true);
    const want = camera.matrixWorldInverse.elements;
    const got = viewMatrix({ position: position as any, target: target as any, fov: 50 });
    got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-9, `${position} -> ${target} element ${i}: ${v} vs ${want[i]}`));
  }
});

test("cssCamera and cssPlace: the CSS projects a point where the camera does", () => {
  // Compose the CSS transforms by hand, as a browser would, and compare with Three.js projection.
  // (The Remotion render test checks the same thing in a real browser.)
  const W = 640, H = 360, ppm = 100;
  const s = createTimeline(showroom).sampleAt(9).camera;
  const css = cssCamera(s, { width: W, height: H }, ppm);
  const numbers = /matrix3d\(([^)]+)\)/.exec(css.transform)![1].split(",").map(Number);
  const camera = new THREE.PerspectiveCamera(s.fov, W / H, 0.05, 100);
  camera.position.set(...s.position);
  camera.lookAt(...s.target);
  camera.updateMatrixWorld(true);
  assert.ok(Math.abs(css.perspective - H / 2 / Math.tan(THREE.MathUtils.degToRad(s.fov) / 2)) < 1e-9);
  assert.match(css.transform, /^translate\(320px, 180px\) translateZ\([\d.]+px\) matrix3d\(/);

  for (const point of [[0, 0.8, 0], [1.4, 0.5, 1.6], [-2, 3, -1]] as [number, number, number][]) {
    const placed = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px, ([-\d.e]+)px\)/.exec(cssPlace(point, 0, ppm))!.slice(1).map(Number);
    const m = new THREE.Matrix4().fromArray(numbers);
    const v = new THREE.Vector3(placed[0], placed[1], placed[2]).applyMatrix4(m);
    v.z += css.perspective;
    // CSS perspective: scale by P / (P - z) about the centre of the viewport.
    const k = css.perspective / (css.perspective - v.z);
    const screen = [W / 2 + v.x * k, H / 2 + v.y * k];
    const ndc = new THREE.Vector3(...point).project(camera);
    assert.ok(Math.abs(screen[0] - ((ndc.x + 1) / 2) * W) < 1e-6 && Math.abs(screen[1] - ((1 - ndc.y) / 2) * H) < 1e-6, `${point}: ${screen}`);
  }
  assert.equal(cssPlace([1, 2, 3], 90), "translate3d(100px, -200px, 300px) rotateY(90deg)");
});
