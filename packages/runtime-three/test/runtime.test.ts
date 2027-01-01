import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as THREE from "three";
import { compile } from "@kinema/compiler";
import type { IR } from "@kinema/compiler";
import { KinemaPlayer, KinemaCompileError, createSampler as createSceneSampler, EASINGS } from "../src/index.js";
import type { AnchorMap, Clock } from "../src/index.js";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const gallerySource = read("examples/gallery.kinema");
const ir = (src: string): IR => {
  const r = compile(src);
  assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  return r.ir!;
};
/** Scripts here have one scene and move only the camera, so tests read the camera directly. */
const createSampler = (doc: IR, anchors?: AnchorMap) => {
  const s = createSceneSampler(doc, { anchors });
  return { duration: s.duration, sampleAt: (t: number) => s.sampleAt(t).camera };
};
const near = (a: number[], b: number[], eps = 1e-6) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < eps, `[${a}] != [${b}]`));
const d3 = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// A clock the test advances by hand: one frame per step().
function fakeClock() {
  let now = 0;
  let pending: (() => void) | null = null;
  const clock: Clock = {
    now: () => now,
    requestFrame: cb => { pending = cb; return 1; },
    cancelFrame: () => { pending = null; },
  };
  const step = (ms: number) => { now += ms; const cb = pending; pending = null; cb?.(); };
  return { clock, step, waiting: () => pending !== null };
}

test("sampleAt: the canonical example, move by move", () => {
  const s = createSampler(ir(gallerySource));
  assert.equal(s.duration, 14.882176);
  // Start: at entrance, looking at center, fov 55.
  assert.deepEqual(s.sampleAt(0), { position: [0, 2, 8], target: [0, 1, 0], up: [0, 1, 0], fov: 55 });
  // After the 6 s orbit at 10°/s: 60° counter-clockwise at radius 8, height unchanged.
  const rad = Math.PI / 3;
  near(s.sampleAt(6).position, [8 * Math.sin(rad), 2, 8 * Math.cos(rad)]);
  // Orbit is an arc at fixed radius: mid-way (smoothstep(0.5) = 0.5) is 30°.
  near(s.sampleAt(3).position, [8 * Math.sin(rad / 2), 2, 8 * Math.cos(rad / 2)]);
  for (let t = 0; t <= 6; t += 0.25) {
    const p = s.sampleAt(t).position;
    assert.ok(Math.abs(Math.hypot(p[0], p[2]) - 8) < 1e-9 && Math.abs(p[1] - 2) < 1e-12);
  }
  // push in fast for 2s: 40% closer along the look-at axis.
  const before = s.sampleAt(6).position, after = s.sampleAt(8).position;
  near(after, [0.6 * before[0], 1 + 0.6 * (before[1] - 1), 0.6 * before[2]]);
  // rise to balcony, then hold there.
  near(s.sampleAt(13.882176).position, [0, 5, 0]);
  near(s.sampleAt(14.5).position, [0, 5, 0]);
  near(s.sampleAt(s.duration).position, [0, 5, 0]);
  // The look-at target and fov never change in this script.
  for (let t = 0; t <= s.duration; t += 0.37) {
    assert.deepEqual(s.sampleAt(t).target, [0, 1, 0]);
    assert.equal(s.sampleAt(t).fov, 55);
  }
});

test("sampleAt: deterministic, order-independent, clamped", () => {
  const a = createSampler(ir(gallerySource));
  const b = createSampler(ir(gallerySource));
  const times = Array.from({ length: 200 }, (_, i) => (i * 7919 % 1489) / 100);
  const forward = times.map(t => JSON.stringify(a.sampleAt(t)));
  const backward = [...times].reverse().map(t => JSON.stringify(b.sampleAt(t))).reverse();
  assert.deepEqual(forward, backward);
  assert.deepEqual(a.sampleAt(-5), a.sampleAt(0));
  assert.deepEqual(a.sampleAt(1e9), a.sampleAt(a.duration));
  assert.deepEqual(a.sampleAt(NaN), a.sampleAt(0));
  // Samples are fresh arrays: mutating one cannot corrupt the sampler.
  a.sampleAt(0).position[0] = 999;
  assert.equal(a.sampleAt(0).position[0], 0);
});

test("sampleAt: every move type", () => {
  const head = 'scene "t"\nanchor a at 0 2 8\nanchor c at 0 2 0\nanchor b at 4 2 0\ncamera fov 60\ncamera at a\ncamera look at c\n';
  // pan: local yaw, position fixed. Left turns the view toward -X when facing -Z.
  let s = createSampler(ir(`${head}pan left fast for 3s linear`));
  near(s.sampleAt(3).target, [-8, 2, 8]);
  near(s.sampleAt(3).position, [0, 2, 8]);
  near(s.sampleAt(1.5).target, [-8 * Math.SQRT1_2, 2, 8 - 8 * Math.SQRT1_2]);
  s = createSampler(ir(`${head}pan right fast for 3s linear`));
  near(s.sampleAt(3).target, [8, 2, 8]);
  // tilt: local pitch, position fixed, distance to the look-at point kept.
  s = createSampler(ir(`${head}tilt up fast for 1.5s linear`));
  near(s.sampleAt(1.5).target, [0, 2 + 8 * Math.sin(Math.PI / 6), 8 - 8 * Math.cos(Math.PI / 6)]);
  s = createSampler(ir(`${head}tilt down slowly for 6s linear`));
  near(s.sampleAt(6).target, [0, 2 - 4, 8 - 8 * Math.cos(Math.PI / 6)]);
  // zoom: fov tween, clamped to [10, 120].
  s = createSampler(ir(`${head}zoom in fast for 2s linear\nzoom out fast for 10s linear`));
  assert.equal(s.sampleAt(1).fov, 50);
  assert.equal(s.sampleAt(2).fov, 40);
  assert.equal(s.sampleAt(12).fov, 120);
  // pull out, then a push that would overshoot stops 0.1 m from the target.
  s = createSampler(ir(`${head}pull out medium for 5s linear\npush in fast for 9s linear`));
  near(s.sampleAt(5).position, [0, 2, 12]);
  near(s.sampleAt(14).position, [0, 2, 0.1]);
  // fly: straight line, eased.
  s = createSampler(ir(`${head}fly to b for 4s linear`));
  near(s.sampleAt(1).position, [1, 2, 6]);
  // cut: instantaneous, in effect at its own timestamp; the look-at changes only if stated.
  s = createSampler(ir(`${head}hold for 1s\ncut to b\nhold for 1s\ncut to a look at b\nhold for 1s`));
  near(s.sampleAt(0.999).position, [0, 2, 8]);
  near(s.sampleAt(1).position, [4, 2, 0]);
  near(s.sampleAt(1).target, [0, 2, 0]);
  near(s.sampleAt(2).position, [0, 2, 8]);
  near(s.sampleAt(2).target, [4, 2, 0]);
  // snap: the whole move happens the instant it starts.
  s = createSampler(ir(`${head}hold for 1s\nfly to b for 2s snap`));
  near(s.sampleAt(1).position, [0, 2, 8]);
  near(s.sampleAt(1.0001).position, [4, 2, 0]);
  // No look-at target: the camera faces -Z.
  s = createSampler(ir('scene "t"\nanchor a at 1 2 3\nanchor b at 1 2 0\ncamera at a\nfly to b for 2s linear'));
  near(s.sampleAt(1).target, [1, 2, 0.5]);
});

test("eased moves start and end at rest for smoothstep, and all curves hit 0 and 1", () => {
  for (const e of Object.values(EASINGS)) { assert.equal(e(0), 0); assert.equal(e(1), 1); }
  const s = createSampler(ir('scene "t"\nanchor a at 0 0 0\nanchor b at 10 0 0\ncamera at a\nfly to b for 10s'));
  near(s.sampleAt(2.5).position, [10 * 0.15625, 0, 0]);
  near(s.sampleAt(5).position, [5, 0, 0]);
  assert.ok(s.sampleAt(0.01).position[0] < 0.001);
});

test("the runtime agrees with the compiler on every computed duration", () => {
  // For a speed-based absolute move the compiler derives duration from where it
  // believes the camera is. The runtime must put the camera in the same place.
  const files = [
    ...readdirSync(new URL("examples/", root)).map(f => `examples/${f}`),
    ...readdirSync(new URL("conformance/", root)).map(f => `conformance/${f}`),
  ].filter(f => f.endsWith(".kinema"));
  let checked = 0;
  for (const f of files) {
    const r = compile(read(f));
    if (!r.ok) continue;
    const s = createSceneSampler(r.ir!);
    r.ir!.scenes.forEach((scene, index) => {
      for (const m of scene.camera.moves as any[]) {
        if (!["fly_to", "rise_to", "descend_to"].includes(m.type) || m.rate === undefined) continue;
        const distance = d3(s.sampleScene(index, m.start).camera.position, scene.anchors[m.target]);
        assert.ok(Math.abs(distance / m.rate - m.duration) < 2e-6, `${f} ${m.id}: ${distance / m.rate} vs ${m.duration}`);
        checked++;
      }
    });
  }
  assert.ok(checked >= 5, `only ${checked} moves checked`);
});

test("a script without cuts or snaps produces a continuous camera path", () => {
  for (const f of ["examples/gallery.kinema", "examples/orbit-tour.kinema"]) {
    const s = createSampler(ir(read(f)));
    const dt = 1 / 240;
    let prev = s.sampleAt(0);
    for (let t = dt; t <= s.duration; t += dt) {
      const cur = s.sampleAt(t);
      assert.ok(d3(cur.position, prev.position) < 0.05, `${f}: position jump at ${t}`);
      assert.ok(d3(cur.target, prev.target) < 0.05, `${f}: target jump at ${t}`);
      prev = cur;
    }
  }
});

test('changing "slowly" to "fast" changes only that move', () => {
  const slow = ir(gallerySource);
  const fast = ir(gallerySource.replace("orbit around center slowly", "orbit around center fast"));
  const strip = (x: IR) => JSON.parse(JSON.stringify(x, (k, v) => (k === "speed" || k === "rate" ? undefined : v)));
  // Only m1's speed and rate differ in the IR...
  assert.deepEqual([fast.scenes[0].camera.moves[0] as any].map(m => [m.speed, m.rate]), [["fast", 40]]);
  assert.deepEqual(strip(fast).scenes[0].camera.moves[0], strip(slow).scenes[0].camera.moves[0]);
  assert.deepEqual(fast.scenes[0].camera.moves[1], slow.scenes[0].camera.moves[1]);
  // ...the orbit covers four times the angle in the same six seconds...
  const a = createSampler(slow), b = createSampler(fast);
  const angle = (p: number[]) => Math.atan2(p[0], p[2]) * 180 / Math.PI;
  assert.ok(Math.abs(angle(a.sampleAt(6).position) - 60) < 1e-6);
  assert.ok(Math.abs(angle(b.sampleAt(6).position) + 120) < 1e-6); // 240° wraps to -120°
  // ...and the push that follows is still 40% of the distance, over the same 2 s.
  for (const s of [a, b]) {
    const d0 = d3(s.sampleAt(6).position, [0, 1, 0]), d1 = d3(s.sampleAt(8).position, [0, 1, 0]);
    assert.ok(Math.abs(d1 / d0 - 0.6) < 1e-9);
  }
});

test("KinemaPlayer plays the canonical example in a fresh Three.js scene", () => {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  scene.add(mesh);
  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 100);
  const sceneBefore = JSON.stringify(scene.toJSON());
  const { clock, step, waiting } = fakeClock();

  const player = KinemaPlayer.create({ script: gallerySource, world: { scene, camera }, clock });
  assert.equal(player.duration, 14.882176);
  // create() puts the camera on the first frame.
  near(camera.position.toArray(), [0, 2, 8]);
  assert.equal(camera.fov, 55);
  const forward = camera.getWorldDirection(new THREE.Vector3()).toArray();
  near(forward, new THREE.Vector3(0, -1, -8).normalize().toArray());

  // play: time advances with the clock.
  let ended = 0;
  player.on("end", () => { ended++; });
  player.play();
  assert.equal(player.playing, true);
  step(3000);
  assert.equal(player.time, 3);
  near(camera.position.toArray(), player.sampleAt(3).camera.position);

  // pause: the clock moves on, the camera does not.
  player.pause();
  assert.equal(player.playing, false);
  assert.equal(waiting(), false);
  step(5000);
  assert.equal(player.time, 3);

  // seek: jumps and applies without playing.
  player.seek(8);
  near(camera.position.toArray(), player.sampleAt(8).camera.position);
  assert.equal(player.playing, false);
  player.seek(-3);
  assert.equal(player.time, 0);

  // Resume after a pause does not jump by the time spent paused.
  player.seek(10);
  player.play();
  step(1000);
  assert.equal(player.time, 11);

  // end: fires once, holds the last frame, stops requesting frames.
  step(10000);
  assert.equal(ended, 1);
  assert.equal(player.time, player.duration);
  assert.equal(player.playing, false);
  assert.equal(waiting(), false);
  near(camera.position.toArray(), [0, 5, 0]);

  // play from the end restarts.
  player.play();
  step(500);
  assert.equal(player.time, 0.5);

  // loop: wraps around instead of ending.
  player.loop();
  step(15000);
  assert.equal(player.playing, true);
  assert.ok(Math.abs(player.time - (15.5 - player.duration)) < 1e-9);
  assert.equal(ended, 1);
  player.loop(false);
  step(20000);
  assert.equal(ended, 2);

  // The world was never touched: only the camera changed.
  assert.equal(JSON.stringify(scene.toJSON()), sceneBefore);
  assert.equal(scene.children.length, 1);
  assert.equal(camera.parent, null);
  player.dispose();
});

test("KinemaPlayer: frame rate does not change where the camera is", () => {
  const run = (frameMs: number) => {
    const camera = new THREE.PerspectiveCamera();
    const { clock, step } = fakeClock();
    const player = KinemaPlayer.create({ script: gallerySource, world: { camera }, clock });
    player.play();
    for (let t = 0; t < 7000; t += frameMs) step(frameMs);
    player.pause();
    player.seek(7);
    return [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov];
  };
  assert.deepEqual(run(1000 / 24), run(1000 / 144));
});

test("KinemaPlayer: accepts IR, anchor overrides, and reports bad scripts", () => {
  const camera = new THREE.PerspectiveCamera();
  const player = KinemaPlayer.create({
    script: ir(gallerySource),
    world: { camera },
    anchors: { entrance: new THREE.Vector3(0, 3, 12), balcony: [1, 6, 1] },
  });
  near(camera.position.toArray(), [0, 3, 12]);
  near(player.sampleAt(player.duration).camera.position, [1, 6, 1]);
  assert.equal(player.duration, 14.882176); // timing stays as compiled

  assert.throws(
    () => KinemaPlayer.create({ script: 'scene "x"\ncamera at nowhere\nhold for 1s', world: { camera } }),
    (e: any) => e instanceof KinemaCompileError && e.diagnostics[0].code === "K001" && /K001/.test(e.message),
  );
  assert.throws(() => KinemaPlayer.create({ script: gallerySource, world: {} as any }), /world\.camera/);
  assert.throws(() => createSampler({} as any), /compiled Kinema IR/);
  // A document without scenes is refused, not guessed at.
  assert.throws(() => createSampler({ language: "kinema", spec: "0.1.0" } as any), /compiled Kinema IR/);
  assert.throws(() => createSampler(ir(gallerySource), { center: [0, NaN, 0] }), /anchor "center"/);
  assert.throws(() => player.on("start" as any, () => {}), /unknown event/);
});
