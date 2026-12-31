import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as THREE from "three";
import { compile, compileV1 } from "@kinema/compiler";
import type { IRV1 } from "@kinema/compiler";
import { attachToThree, KinemaPlayerV1, KinemaCompileError, createSampler, createSamplerV1 } from "../src/index.js";
import type { Clock, SoundLike } from "../src/index.js";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const ir = (src: string): IRV1 => {
  const r = compileV1(src);
  assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  return r.ir!;
};
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const near3 = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.forEach((v, i) => near(v, b[i], eps));

function fakeClock() {
  let now = 0;
  let pending: (() => void) | null = null;
  const clock: Clock = {
    now: () => now,
    requestFrame: cb => { pending = cb; return 1; },
    cancelFrame: () => { pending = null; },
  };
  const step = (ms: number) => { now += ms; const cb = pending; pending = null; cb?.(); };
  return { clock, step, scheduled: () => pending !== null };
}
function fakeSound() {
  const log: string[] = [];
  const sound: SoundLike & { log: string[]; volume: number } = {
    log, volume: -1, offset: 0,
    play() { log.push(`play@${Math.round(sound.offset! * 1000) / 1000}`); },
    stop() { log.push("stop"); },
    setVolume(v: number) { sound.volume = v; },
  };
  return sound;
}

const showroom = read("conformance/v1.0/showroom.kinema");
const timeline = read("conformance/v1.0/timeline.kinema");

test("v1 sampler: a v0.1 script samples identically through both samplers", () => {
  for (const f of readdirSync(new URL("conformance/", root)).filter(x => x.endsWith(".expected.json"))) {
    const old = JSON.parse(read(`conformance/${f}`));
    const a = createSampler(old);
    const b = createSamplerV1(old);
    assert.equal(b.duration, a.duration);
    for (let i = 0; i <= 200; i++) {
      const t = (a.duration * i) / 200;
      assert.deepEqual(b.sampleAt(t).camera, a.sampleAt(t), `${f} at ${t}`);
    }
  }
  // And the source compiled by either compiler.
  const src = read("examples/gallery.kinema");
  const a = createSampler(compile(src).ir!), b = createSamplerV1(compileV1(src).ir!);
  for (let t = 0; t <= a.duration; t += 0.1) assert.deepEqual(b.sampleAt(t).camera, a.sampleAt(t));
});

test("v1 sampler: lanes, channels and instants in the timeline fixture", () => {
  const s = createSamplerV1(ir(timeline));
  assert.equal(s.duration, 10.5);
  assert.deepEqual(s.scenes, [{ name: "stage", start: 0, end: 8.5 }, { name: "still", start: 8.5, end: 10.5 }]);
  let x = s.sampleAt(0);
  assert.equal(x.scene, "stage");
  assert.deepEqual(x.objects.lid, { position: [0, 1, 0], rotation: 0, scale: 100, visible: true });
  assert.deepEqual(x.objects.prop, { position: null, rotation: 0, scale: 100, visible: true });
  assert.deepEqual(x.lights.key, { level: 50 });
  // "play hum" at 0 is in effect at exactly 0.
  assert.deepEqual(x.sounds.hum, { volume: 30, playing: true, startedAt: 0 });
  assert.deepEqual(x.camera, { position: [0, 2, 8], target: [0, 1, 0], fov: 60 });

  // t = 1: lid half way (smoothstep(0.5) = 0.5) from b to c; key 2/3 of the way, linear; hum fully faded in.
  x = s.sampleAt(1);
  near3(x.objects.lid.position!, [2, 1, 0]);
  near(x.lights.key.level, 150);
  near(x.sounds.hum.volume, 100);
  near(s.sampleAt(0.5).sounds.hum.volume, 30 + 70 * 0.125); // ease in is cubic

  // The cut at 2 is in effect at exactly 2; just before, the camera is still at a.
  near3(s.sampleAt(1.999999).camera.position, [0, 2, 8]);
  near3(s.sampleAt(2).camera.position, [4, 1, 0]);
  assert.equal(s.sampleAt(1.999999).objects.prop.visible, true);
  assert.equal(s.sampleAt(2).objects.prop.visible, false);

  // Zoom (2 → 3) and pan (2 → 4) run together on separate channels.
  x = s.sampleAt(3);
  near(x.camera.fov, 70);
  assert.notDeepEqual(x.camera.target, [0, 1, 0]);
  near3(x.camera.position, [4, 1, 0]);
  near(s.sampleAt(8).camera.fov, 70);
  // Pan left 15° about the camera at c, which looked along -x: the aim swings towards +z.
  x = s.sampleAt(4);
  near3(x.camera.target, [4 - 4 * Math.cos(Math.PI / 12), 1, 4 * Math.sin(Math.PI / 12)]);

  // "snap" jumps to the target as soon as the move starts; before that prop has no known position.
  assert.equal(s.sampleAt(2).objects.prop.position, null);
  near3(s.sampleAt(2.01).objects.prop.position!, [0, 2, 8]);
  near3(s.sampleAt(4.5).objects.prop.position!, [0, 2, 8]);
  // "stop hum" at 4.5.
  assert.deepEqual(s.sampleAt(4.5).sounds.hum, { volume: 100, playing: false, startedAt: null });

  // Second scene: its own subjects only; lid has no "at" and no world position.
  x = s.sampleAt(9.5);
  assert.deepEqual([x.scene, x.sceneIndex, x.sceneTime], ["still", 1, 1]);
  assert.deepEqual(x.objects, { lid: { position: null, rotation: 120, scale: 100, visible: true } });
  assert.deepEqual([x.lights, x.sounds], [{}, {}]);
  assert.equal(s.sampleAt(10.5).objects.lid.rotation, 240);
  assert.equal(s.sampleAt(99).objects.lid.rotation, 240);
  assert.equal(s.sampleAt(8.5).scene, "still");
  assert.equal(s.sampleAt(8.499999).scene, "stage");

  assert.deepEqual(s.cues.map(c => [c.name, c.scene, c.time]), [["landed", "stage", 4.5], ["done", "still", 10.5]]);
  assert.deepEqual(s.waits.map(c => [c.name, c.time]), [["click", 4.5]]);
  assert.deepEqual(s.subjects, { objects: ["lid", "prop"], lights: ["key"], sounds: ["hum"] });
});

test("v1 sampler: sampling is a pure function of time", () => {
  const s = createSamplerV1(ir(showroom));
  const times = Array.from({ length: 120 }, (_, i) => (s.duration * i) / 119);
  const forward = times.map(t => JSON.stringify(s.sampleAt(t)));
  const backward = [...times].reverse().map(t => JSON.stringify(s.sampleAt(t))).reverse();
  assert.deepEqual(backward, forward);
  assert.deepEqual(createSamplerV1(ir(showroom)).sampleAt(7.3), s.sampleAt(7.3));
});

test("v1 sampler: fade progress, object world positions and anchor overrides", () => {
  const s = createSamplerV1(ir(showroom), { anchors: { open: [5, 1.5, 6] }, objectPositions: { cover: [1, 2, 3] } });
  assert.equal(s.sampleAt(12.9).transition, null);
  assert.deepEqual(s.sampleAt(13).transition, { type: "fade", progress: 0 });
  near(s.sampleAt(13.25).transition!.progress, 0.25);
  assert.equal(s.sampleAt(14).transition, null);
  assert.deepEqual(s.sampleAt(0).objects.cover.position, [1, 2, 3]);
  // The override moves where the door goes, not how long it takes.
  near3(s.sampleAt(6).objects.door.position!, [5, 1.5, 6]);
  assert.throws(() => createSamplerV1({ ...ir(showroom), language: "x" } as any), /expects compiled Kinema IR/);
});

function stage() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
  const mesh = (name: string) => { const m = new THREE.Mesh(); m.name = name; scene.add(m); return m; };
  const door = mesh("door"), cover = mesh("cover"), body = mesh("car_body");
  cover.position.set(0, 0.8, 0);
  body.rotation.y = 0.5;
  const key = new THREE.DirectionalLight(0xffffff, 2); key.name = "key"; scene.add(key);
  const rim = new THREE.PointLight(0xffffff, 4); rim.name = "rim"; scene.add(rim);
  const ambience = fakeSound(), theme = fakeSound();
  return { scene, camera, door, cover, body, key, rim, ambience, theme, world: { scene, camera, sounds: { ambience, theme } } };
}

test("v1 player: binds by name and applies every lane to real Three.js objects", () => {
  const st = stage();
  const { clock } = fakeClock();
  const p = KinemaPlayerV1.create({ script: showroom, world: st.world, clock });
  assert.deepEqual(p.unbound, []);
  assert.equal(p.duration, 21);
  // Attach applies t = 0: door placed at "closed", key at 20 % of its authored intensity, rim off.
  near3(st.door.position.toArray(), [0, 1.5, 6]);
  near(st.key.intensity, 0.4);
  assert.equal(st.rim.intensity, 0);
  near(st.ambience.volume, 0.6);
  near3(st.cover.position.toArray(), [0, 0.8, 0]);
  assert.deepEqual(st.ambience.log, []); // nothing sounds until the player plays

  p.seek(6);
  near3(st.door.position.toArray(), [3, 1.5, 6]);
  near(st.key.intensity, 2);
  assert.equal(st.cover.visible, false);
  p.seek(9);
  near(st.rim.intensity, 6); // 150 % of 4
  near(st.camera.fov, 45 - 2.5 * 6 * (0.5 * 0.5 * (3 - 2 * 0.5)));

  // Scene 2: door, cover and rim are not declared there, so they go back to how they were found.
  p.seek(16);
  assert.equal(p.current.scene, "detail");
  near3(st.door.position.toArray(), [0, 0, 0]);
  assert.equal(st.cover.visible, true);
  assert.equal(st.rim.intensity, 4);
  near(st.body.rotation.y, 0.5 + (30 * 6 * 0.5 * Math.PI) / 180);
  near3(st.body.position.toArray(), [0, 0.8, 0]);
  // The camera still looks at the car while it flies.
  const dir = st.camera.getWorldDirection(new THREE.Vector3());
  const to = new THREE.Vector3(0, 0.8, 0).sub(st.camera.position).normalize();
  near3(dir.toArray(), to.toArray(), 1e-9);

  p.dispose();
  near(st.body.rotation.y, 0.5);
  assert.equal(st.key.intensity, 2);
});

test("v1 player: waits at a gate, reports cues in order, and plays sounds in step", () => {
  const st = stage();
  const { clock, step, scheduled } = fakeClock();
  const p = KinemaPlayerV1.create({ script: showroom, world: st.world, clock });
  const events: string[] = [];
  p.on("cue", c => events.push(`cue ${c.name}@${c.time}`));
  p.on("wait", w => events.push(`wait ${w.name}@${w.time}`));
  p.on("scene", s => events.push(`scene ${s.name}`));
  p.on("end", () => events.push("end"));

  p.play();
  // "play ambience" then "wait for start", both at 0: the sound starts, the clock does not.
  assert.deepEqual(events, ["wait start@0"]);
  assert.deepEqual([p.playing, p.waitingFor, p.time, scheduled()], [true, "start", 0, false]);
  assert.deepEqual(st.ambience.log, ["play@0"]);
  step(5000);
  assert.equal(p.time, 0);
  assert.equal(p.signal("something_else"), false);
  assert.equal(p.signal("start"), true);
  assert.equal(p.waitingFor, null);
  step(1000);
  assert.equal(p.time, 1); // the five seconds spent waiting are not script time
  assert.deepEqual(st.ambience.log, ["play@0"]); // and the sound was not restarted

  step(5500);
  assert.deepEqual(events.slice(1), ["cue lights_up@6"]);
  assert.deepEqual(st.theme.log, ["play@0.5"]); // started at 6, now 6.5

  p.pause();
  assert.deepEqual([st.theme.log.at(-1), st.ambience.log.at(-1)], ["stop", "stop"]);
  p.play();
  assert.deepEqual([st.theme.log.at(-1), st.ambience.log.at(-1)], ["play@0.5", "play@6.5"]);

  step(7000); // 13.5: into the second scene, where "theme" is declared again and silent until played
  assert.equal(p.current.scene, "detail");
  assert.deepEqual(events.slice(2), ["scene detail"]);
  assert.equal(st.theme.log.at(-1), "stop");
  near(p.current.transition!.progress, 0.5);
  step(6500); // 20: fade theme 6 → 8 of the scene, half way
  near(st.theme.volume, 0.5);
  step(5000);
  assert.deepEqual(events.slice(3), ["end"]);
  assert.deepEqual([p.time, p.playing, scheduled()], [21, false, false]);

  // Playing again from the end starts over, and the gate closes again.
  p.play();
  assert.equal(p.waitingFor, "start");
  assert.equal(events.at(-1), "wait start@0");
  assert.equal(events.at(-2), "scene arrival");
  p.dispose();
});

test("v1 player: cues and gates at one instant act in written order; seeking re-arms both", () => {
  const { clock, step } = fakeClock();
  const camera = new THREE.PerspectiveCamera();
  const p = KinemaPlayerV1.create({ script: timeline, world: { camera }, clock });
  assert.deepEqual(p.unbound, ["object lid", "object prop", "light key", "sound hum"]);
  const events: string[] = [];
  p.on("cue", c => events.push(`cue ${c.name}`));
  p.on("wait", w => events.push(`wait ${w.name}`));
  p.play();
  step(4000);
  step(1000);
  assert.deepEqual([events, p.time], [["wait click"], 4.5]);
  p.signal("click");
  assert.deepEqual(events, ["wait click", "cue landed"]);
  step(1000);
  assert.equal(p.time, 5.5);
  // Seeking back before the gate closes it again; seeking over it does not trigger it.
  p.seek(4);
  step(1000);
  assert.deepEqual([events.slice(2), p.time], [["wait click"], 4.5]);
  p.seek(6);
  assert.equal(p.waitingFor, null);
  step(1000);
  assert.equal(p.time, 7);
  // Looping re-arms everything; the cue at the very end fires before the wrap.
  p.loop();
  step(3000);
  step(600);
  assert.deepEqual(events.slice(3), ["cue done"]);
  near(p.time, 0.1);
  step(5000);
  assert.deepEqual(events.slice(4), ["wait click"]);
  p.dispose();
});

test("v1 player: strict binding, compile errors, v0.1 IR, and fixed-step determinism", () => {
  const camera = new THREE.PerspectiveCamera();
  assert.throws(() => KinemaPlayerV1.create({ script: timeline, world: { camera }, strict: true }), /no object lid, object prop, light key, sound hum/);
  assert.throws(() => KinemaPlayerV1.create({ script: "scene \"x\"\nplay nothing\n", world: { camera } }), KinemaCompileError);
  assert.throws(() => KinemaPlayerV1.create({ script: timeline, world: {} as any }), /needs world.camera/);

  const old = JSON.parse(read("conformance/gallery.expected.json"));
  const p = KinemaPlayerV1.create({ script: old, world: { camera } });
  assert.equal(p.ir.spec, "1.0.0");
  assert.deepEqual(p.sampleAt(3).camera, createSampler(old).sampleAt(3));

  const run = () => {
    const { clock, step } = fakeClock();
    const st = stage();
    const q = KinemaPlayerV1.create({ script: showroom, world: st.world, clock });
    q.play(); q.signal("start");
    const frames: string[] = [];
    for (let i = 0; i < 300; i++) { step(1000 / 60); frames.push(JSON.stringify([q.time, st.camera.position.toArray(), st.door.position.toArray(), st.key.intensity])); }
    return frames;
  };
  assert.deepEqual(run(), run());
});

test("v1 player: a cue written before a gate is reported on arrival, one written after it when the gate opens", () => {
  const { clock, step } = fakeClock();
  const head = `scene "s"\nanchor a at 0 2 8\ncamera at a\nhold for 1s\n`;
  const q = KinemaPlayerV1.create({ script: `${head}cue before\nwait for go\ncue after\nhold for 1s\n`, world: { camera: new THREE.PerspectiveCamera() }, clock });
  assert.deepEqual(q.ir.scenes[0].events, [
    { type: "cue", name: "before", time: 1 }, { type: "wait", name: "go", time: 1 }, { type: "cue", name: "after", time: 1 },
  ]);
  const seen: string[] = [];
  q.on("cue", c => seen.push(c.name));
  q.on("wait", w => seen.push(`wait ${w.name}`));
  q.play();
  step(1500);
  assert.deepEqual(seen, ["before", "wait go"]);
  q.signal("go");
  assert.deepEqual(seen, ["before", "wait go", "after"]);
  q.dispose();
});

import { bake } from "../src/index.js";

test("bake: rows on the file's frame grid, plus each scene's first and last instant", () => {
  const src = `scene "one"\nanchor a at 0 2 8\nanchor b at 0 1 0\ncamera at a\ncamera look at b\npush in slowly for 0.75s\n` +
    `scene "two"\ntransition fade for 0.25s\nanchor a at 0 2 8\nobject lid\nlight key at 50%\nsound hum\ncamera at a\nplay hum\nspin lid fast for 1s\nmeanwhile brighten key to 100% for 1s linear\nstop hum\ncue end\n`;
  const b = bake(ir(src), { fps: 2 });
  assert.deepEqual([b.format, b.version, b.fps, b.duration], ["kinema-baked", "1.0.0", 2, 1.75]);
  // Scene one: 0 .. 0.75. Grid points 0 and 0.5; its last instant 0.75 is off the grid.
  assert.deepEqual(b.scenes[0].times, [0, 0.5, 0.75]);
  // Scene two starts at 0.75: its own first instant, then file times 1.0 and 1.5, then its end.
  assert.deepEqual(b.scenes[1].times, [0, 0.25, 0.75, 1]);
  assert.deepEqual(b.scenes.map(s => [s.name, s.start, s.end, s.transition.type]), [["one", 0, 0.75, "cut"], ["two", 0.75, 1.75, "fade"]]);
  assert.deepEqual(b.scenes[0].camera.position[0], [0, 2, 8]);
  assert.deepEqual(b.scenes[1].objects.lid, { position: [null, null, null, null], rotation: [0, 18.75, 101.25, 120], scale: [100, 100, 100, 100], visible: [true, true, true, true] });
  assert.deepEqual(b.scenes[1].lights.key.level, [50, 62.5, 87.5, 100]);
  assert.deepEqual(b.scenes[1].sounds.hum, { volume: [100, 100, 100, 100], plays: [{ start: 0, end: 1 }] });
  assert.deepEqual(b.events, [{ type: "cue", name: "end", scene: "two", time: 1.75 }]);
  for (const s of b.scenes) for (const track of [s.camera.position, s.camera.target, s.camera.fov]) assert.equal(track.length, s.times.length);
});

test("bake: every row equals the sampler at that time; deterministic; fps is checked", () => {
  const source = ir(showroom);
  const b = bake(source, { fps: 30 });
  const s = createSamplerV1(source);
  b.scenes.forEach((scene, i) => scene.times.forEach((t, k) => {
    const x = s.sampleScene(i, t);
    near3(scene.camera.position[k], x.camera.position);
    near(scene.camera.fov[k], x.camera.fov);
    for (const [name, o] of Object.entries(scene.objects)) near(o.rotation[k], x.objects[name].rotation);
    for (const [name, l] of Object.entries(scene.lights)) near(l.level[k], x.lights[name].level);
  }));
  assert.equal(b.scenes[0].times.length, 13 * 30 + 1);
  assert.equal(JSON.stringify(bake(source, { fps: 30 })), JSON.stringify(b));
  assert.equal(bake(JSON.parse(read("conformance/gallery.expected.json"))).scenes.length, 1);
  assert.throws(() => bake(source, { fps: 0 }), /fps/);
});

test("attachToThree: grow and shrink scale an object from the size it was found with, and restore puts it back", () => {
  const camera = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene();
  const ball = new THREE.Mesh();
  ball.name = "ball";
  ball.scale.set(2, 1, 0.5);
  scene.add(ball);
  const at = attachToThree(`scene "s"\nanchor a at 0 2 8\nanchor b at 0 1 0\nobject ball\ncamera at a\ncamera look at b\ngrow ball to 300% for 2s linear\n`, { camera, scene });
  at.apply(at.timeline.sampleAt(1));
  assert.deepEqual(ball.scale.toArray(), [4, 2, 1]);
  at.apply(at.timeline.sampleAt(2));
  assert.deepEqual(ball.scale.toArray(), [6, 3, 1.5]);
  at.restore();
  assert.deepEqual(ball.scale.toArray(), [2, 1, 0.5]);
});
