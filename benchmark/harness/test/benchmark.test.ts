import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compile, compileV1 } from "@kinema/compiler";
import { extractCode, KINEMA_SYSTEM, KINEMA_SYSTEM_V1, THREE_SYSTEM, THREE_SYSTEM_V1, systemPrompt, userPrompt } from "../src/conditions.js";
import { executeKinema as runKinema, executeThree as runThree, worldOf } from "../src/execute.js";
import type { World } from "../src/execute.js";
import { loadPrompts } from "../src/prompts.js";
import type { Provider } from "../src/providers.js";
import { NO_RESULTS, renderReport, summarize } from "../src/report.js";
import { score } from "../src/score.js";
import { runTrial } from "../src/trial.js";

const prompts = loadPrompts();
const promptsV1 = loadPrompts("1.0");
const byId = (id: string) => [...prompts, ...promptsV1].find(p => p.id === id)!;
// The camera-only set through the same entry points the 1.0 set uses.
const anchorsOf = worldOf;
const executeKinema = (script: string) => runKinema(script, "0.1", worldOf(prompts[0]));
const executeThree = (code: string, world: World, timeoutMs?: number) => runThree(code, "0.1", world, timeoutMs);
const fake = (reply: string | ((n: number) => string)): Provider => {
  let n = 0;
  return { label: "test:fake", complete: async () => (typeof reply === "string" ? reply : reply(n++)) };
};

// A hand-written Three.js answer to P01 that follows the stated conventions.
const P01_THREE = `
function createShot(THREE, anchors) {
  const ease = u => u * u * (3 - 2 * u);
  const start = anchors.entrance.clone(), c = anchors.center;
  const orbit = angle => start.clone().sub(c).applyAxisAngle(new THREE.Vector3(0, 1, 0), angle).add(c);
  const afterOrbit = orbit(THREE.MathUtils.degToRad(60));
  return {
    duration: 9,
    update(camera, t) {
      camera.fov = 55;
      if (t <= 6) camera.position.copy(orbit(THREE.MathUtils.degToRad(60) * ease(t / 6)));
      else camera.position.copy(afterOrbit).lerp(c, 0.4 * ease(Math.min(1, (t - 6) / 2)));
      camera.lookAt(c);
    }
  };
}`;

test("prompts.md: 50 prompts, generated file is current, every reference compiles without diagnostics", () => {
  assert.equal(prompts.length, 50);
  assert.deepEqual(prompts.map(p => p.id), Array.from({ length: 50 }, (_, i) => `P${String(i + 1).padStart(2, "0")}`));
  const before = readFileSync(new URL("../../prompts.md", import.meta.url), "utf8");
  execFileSync(process.execPath, [fileURLToPath(new URL("../build-prompts.js", import.meta.url))]);
  assert.equal(readFileSync(new URL("../../prompts.md", import.meta.url), "utf8"), before);
  for (const p of prompts) assert.deepEqual(compile(p.reference).diagnostics, [], p.id);
});

test("the Kinema condition uses the published drop-in prompt, and its example compiles", () => {
  assert.ok(readFileSync(new URL("../../../docs/ai-usage.md", import.meta.url), "utf8").includes(KINEMA_SYSTEM));
  assert.equal(compile(KINEMA_SYSTEM.split("Example:\n")[1]).ok, true);
  assert.match(userPrompt("kinema", byId("P01")), /anchor entrance at 0 2 8[\s\S]*Shot: The camera starts at "entrance"/);
  assert.match(THREE_SYSTEM, /function createShot\(THREE, anchors\)/);
});

test("a reference script scores zero error against itself", () => {
  for (const p of prompts) {
    const t = executeKinema(p.reference);
    assert.ok(t.ok);
    const s = score(t.trajectory, t.trajectory);
    assert.deepEqual([s.driftMax, s.fovMax, s.durationError, s.correct], [0, 0, 0, true], p.id);
    assert.ok(s.aimMax < 1e-4, p.id);
  }
});

test("a correct hand-written Three.js answer is scored as correct", () => {
  const p = byId("P01");
  const ran = executeThree(P01_THREE, anchorsOf(p));
  assert.ok(ran.ok, JSON.stringify(ran));
  const ref = executeKinema(p.reference);
  assert.ok(ref.ok);
  const s = score(ran.trajectory, ref.trajectory);
  assert.equal(s.correct, true, JSON.stringify(s));
  assert.ok(s.driftMax < 1e-6 && s.aimMax < 1e-3);
});

test("wrong answers are scored as wrong, with the reason", () => {
  const p = byId("P01"), ref = executeKinema(p.reference);
  assert.ok(ref.ok);
  const wrongSpeed = executeKinema(p.reference.replace("orbit around center slowly", "orbit around center fast"));
  assert.ok(wrongSpeed.ok);
  const s1 = score(wrongSpeed.trajectory, ref.trajectory);
  assert.equal(s1.correct, false);
  assert.ok(s1.driftMax > 1);
  const tooLong = executeKinema(p.reference.replace("hold for 1s", "hold for 3s"));
  assert.ok(tooLong.ok);
  assert.deepEqual(score(tooLong.trajectory, ref.trajectory).violations, ["duration off by more than 5%"]);
  const nan = executeThree("function createShot(){ return { duration: 9, update(c){ c.position.set(NaN, 0, 0); } }; }", anchorsOf(p));
  assert.ok(nan.ok);
  const s3 = score(nan.trajectory, ref.trajectory);
  assert.equal(s3.correct, false);
  assert.ok(s3.violations.includes("non-finite pose"));
});

test("broken answers fail at the right stage and cannot hang the harness", () => {
  const a = anchorsOf(byId("P01"));
  assert.deepEqual([executeKinema("scene \"x\"\nfrobnicate").ok, executeThree("function (", a).ok], [false, false]);
  const noFn = executeThree("const x = 1;", a);
  assert.ok(!noFn.ok && noFn.stage === "parse");
  const throws = executeThree("function createShot(){ return { duration: 1, update(){ throw new Error('boom'); } }; }", a);
  assert.ok(!throws.ok && throws.stage === "execute" && /boom/.test(throws.error));
  const loops = executeThree("function createShot(){ return { duration: 1, update(){ while(true){} } }; }", a, 100);
  assert.ok(!loops.ok && loops.stage === "execute");
  const noAccess = executeThree("function createShot(){ return { duration: 1, update(){ process.exit(1); } }; }", a);
  assert.ok(!noAccess.ok && /process is not defined/.test(noAccess.error));
});

test("runTrial records first-try success, repairs and failures", async () => {
  const p = byId("P02");
  const good = await runTrial(fake("```kinema\n" + p.reference + "```"), p, "kinema");
  assert.deepEqual([good.attempts, good.firstTryExecuted, good.executed, good.score!.correct], [1, true, true, true]);
  const bad = await runTrial(fake("```\nscene \"x\"\norbit around nothing slowly for 8s\n```"), p, "kinema");
  assert.deepEqual([bad.attempts, bad.executed, bad.failure!.stage], [1, false, "parse"]);
  assert.match(bad.failure!.error, /K0\d\d/);
  const repaired = await runTrial(fake(n => (n === 0 ? "```\nnonsense\n```" : "```\n" + p.reference + "```")), p, "kinema", 1);
  assert.deepEqual([repaired.attempts, repaired.firstTryExecuted, repaired.executed, repaired.score!.correct], [2, false, true, true]);
  const three = await runTrial(fake("```js\n" + P01_THREE + "\n```"), byId("P01"), "three");
  assert.equal(three.score!.correct, true);
  const down: Provider = { label: "test:down", complete: async () => { throw new Error("503"); } };
  assert.equal((await runTrial(down, p, "kinema")).failure!.stage, "api");
  assert.equal(extractCode("text\n```js\nA\n```\nmore\n```\nB\n```"), "A\n");
});

test("report: no results says so; with results every number comes from the records", async () => {
  assert.equal(renderReport([], []), NO_RESULTS);
  assert.equal(readFileSync(new URL("../../results.md", import.meta.url), "utf8").startsWith("# Kinema benchmark results"), true);
  const records = [
    await runTrial(fake("```\n" + byId("P02").reference + "```"), byId("P02"), "kinema"),
    await runTrial(fake("```\n" + byId("P03").reference.replace("medium", "fast") + "```"), byId("P03"), "kinema"),
    await runTrial(fake("```js\nfunction (\n```"), byId("P02"), "three"),
    await runTrial(fake("```js\n" + P01_THREE + "\n```"), byId("P01"), "three"),
  ];
  const [k, t] = summarize(records);
  assert.deepEqual([k.condition, k.trials, k.executed, k.correct], ["kinema", 2, 2, 1]);
  assert.deepEqual([t.condition, t.trials, t.executed, t.correct], ["three", 2, 1, 1]);
  const md = renderReport(records, ["results/x.jsonl"]);
  assert.match(md, /\*\*Kinema:\*\* correct shot on 50% \(1\/2\)/);
  assert.match(md, /\*\*Raw Three\.js:\*\* correct shot on 50% \(1\/2\)/);
  assert.match(md, /Human preference rating:\*\* not collected/);
});

// ---------------------------------------------------------------------------
// Set 1.0: objects, lights, sound, cues and gates, several scenes.
// ---------------------------------------------------------------------------

const v1 = (id: string) => { const p = byId(id); const r = runKinema(p.reference, "1.0", worldOf(p)); assert.ok(r.ok); return { p, ref: r.trajectory }; };
const three = (id: string, code: string) => { const r = runThree(code, "1.0", worldOf(byId(id))); assert.ok(r.ok, JSON.stringify(r)); return r.trajectory; };
const STILL = "world.camera.position.copy(world.anchors.entrance); world.camera.lookAt(world.anchors.car); world.camera.fov = 50;";
const EASE = "const ease = u => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };";

// Hand-written Three.js answers that follow the stated conventions.
// Q08: spin the turntable for 4 s while the crate is hidden; then show the crate; hold 1 s.
const Q08 = `function createShot(THREE, world) { ${EASE}
  return { duration: 5, events: [], update(t) { ${STILL}
    world.objects.turntable.rotation.y = THREE.MathUtils.degToRad(240) * ease(t / 4);
    world.objects.crate.visible = t >= 4;
  } }; }`;
// Q26: key 20% -> 100% over 2 s, cue, hold 1 s, wait, back to 20% over 2 s.
const Q26 = `function createShot(THREE, world) { ${EASE}
  return { duration: 5, events: [{ type: "cue", name: "lit", time: 2 }, { type: "wait", name: "next", time: 3 }], update(t) { ${STILL}
    world.lights.key.intensity = t <= 3 ? 0.2 + 0.8 * ease(t / 2) : 1 - 0.8 * ease((t - 3) / 2);
  } }; }`;
// Q21: theme plays for 5 s, fading to 0 over the last 2, then stops; hold 1 s.
const Q21 = `function createShot(THREE, world) { ${EASE}
  return { duration: 6, events: [], update(t) { ${STILL}
    world.sounds.theme.playing = t < 5;
    world.sounds.theme.volume = 1 - ease((t - 3) / 2);
  } }; }`;
// Q41: scene one moves the door over 3 s; scene two is a 2 s hold from "high" with the door back at its start.
const Q41 = `function createShot(THREE, world) { ${EASE}
  return { duration: 5, events: [], update(t) {
    world.camera.fov = 50;
    world.camera.position.copy(t < 3 ? world.anchors.entrance : world.anchors.high);
    world.camera.lookAt(world.anchors.car);
    if (t < 3) world.objects.door.position.lerpVectors(world.anchors.closed, world.anchors.open, ease(t / 3));
  } }; }`;

test("prompts-v1.md: 50 prompts, generated file is current, every reference compiles without diagnostics", () => {
  assert.equal(promptsV1.length, 50);
  assert.deepEqual(promptsV1.map(p => p.id), Array.from({ length: 50 }, (_, i) => `Q${String(i + 1).padStart(2, "0")}`));
  const file = new URL("../../prompts-v1.md", import.meta.url);
  const before = readFileSync(file, "utf8");
  execFileSync(process.execPath, [fileURLToPath(new URL("../build-prompts-v1.js", import.meta.url))]);
  assert.equal(readFileSync(file, "utf8"), before);
  const used = new Set<string>();
  for (const p of promptsV1) {
    const r = compileV1(p.reference);
    assert.deepEqual(r.diagnostics, [], p.id);
    for (const line of p.reference.split("\n")) used.add(line.replace(/^meanwhile /, "").split(" ")[0]);
    // How a fade is drawn is the runtime's choice, so no prompt asks for one.
    assert.ok(!p.reference.includes("transition"), p.id);
  }
  // Every 1.0 verb group is asked for somewhere.
  for (const word of ["object", "light", "sound", "move", "spin", "show", "hide", "dim", "brighten", "play", "stop", "fade", "cue", "wait", "hold"]) assert.ok(used.has(word), word);
  assert.ok(promptsV1.some(p => p.reference.includes("meanwhile ")));
  assert.equal(promptsV1.filter(p => (p.reference.match(/^scene /gm) ?? []).length > 1).length, 7);
  assert.deepEqual(worldOf(byId("Q01")).objects, { door: [0, 1.5, 6], crate: [-3, 0, 2], turntable: [0, 0.8, 0] });
  assert.deepEqual([worldOf(byId("Q01")).lights, worldOf(byId("Q01")).sounds], [["key", "rim"], ["ambience", "theme"]]);
});

test("set 1.0 conditions: published prompt, its example compiles, both sides are told the same world", () => {
  assert.ok(readFileSync(new URL("../../../docs/ai-usage.md", import.meta.url), "utf8").includes(KINEMA_SYSTEM_V1));
  assert.notEqual(KINEMA_SYSTEM_V1, KINEMA_SYSTEM);
  assert.deepEqual(compileV1(KINEMA_SYSTEM_V1.split("Example:\n")[1]).diagnostics, []);
  assert.equal(systemPrompt("kinema", "1.0"), KINEMA_SYSTEM_V1);
  assert.equal(systemPrompt("three", "1.0"), THREE_SYSTEM_V1);
  assert.equal(systemPrompt("three", "0.1"), THREE_SYSTEM);
  for (const c of ["kinema", "three"] as const) {
    const u = userPrompt(c, byId("Q45"));
    assert.match(u, /anchor shelf at -3 1 2[\s\S]*object door at closed\nobject crate at floor[\s\S]*sound theme\n\nShot: The camera starts/);
  }
  // The numbers the raw condition is given are the specification's.
  assert.match(THREE_SYSTEM_V1, /0\.5 \/ 1\.0 \/ 2\.0 meters per second[\s\S]*30 \/ 60 \/ 120\s+degrees per second/);
});

test("set 1.0: every reference scores zero error against itself", () => {
  for (const p of promptsV1) {
    const { ref } = v1(p.id);
    const s = score(ref, ref);
    assert.deepEqual([s.driftMax, s.fovMax, s.objectDriftMax, s.turnMax, s.levelMax, s.volumeMax, s.durationError, s.violations, s.correct], [0, 0, 0, 0, 0, 0, 0, [], true], p.id);
  }
});

test("set 1.0: correct hand-written Three.js answers are scored as correct", () => {
  for (const [id, code] of [["Q08", Q08], ["Q26", Q26], ["Q21", Q21], ["Q41", Q41]] as const) {
    const s = score(three(id, code), v1(id).ref);
    assert.equal(s.correct, true, `${id} ${JSON.stringify(s)}`);
    assert.ok(s.objectDriftMax < 1e-6 && s.turnMax < 1e-6 && s.levelMax < 1e-6 && s.volumeMax < 1e-6, id);
  }
});

test("set 1.0: wrong answers are scored as wrong, with the reason", () => {
  const wrong = (id: string, code: string) => score(three(id, code), v1(id).ref);
  // Wrong spin speed.
  assert.ok(wrong("Q08", Q08.replace("degToRad(240)", "degToRad(120)")).turnMax > 50);
  // The crate is never hidden.
  assert.deepEqual(wrong("Q08", Q08.replace("t >= 4", "true")).violations, ["an object's visibility differs"]);
  // Linear where smoothstep was asked for: off by more than the tolerance mid-way.
  const linear = wrong("Q26", Q26.replace("0.2 + 0.8 * ease(t / 2)", "0.2 + 0.8 * Math.min(1, t / 2)"));
  assert.ok(linear.levelMax > 2 && !linear.correct);
  // A missing gate, a misnamed cue, a late cue.
  assert.deepEqual(wrong("Q26", Q26.replace(', { type: "wait", name: "next", time: 3 }', "")).violations, ["cues or gates differ"]);
  assert.deepEqual(wrong("Q26", Q26.replace('"lit"', '"lights"')).violations, ["cues or gates differ"]);
  assert.deepEqual(wrong("Q26", Q26.replace("time: 2 }", "time: 2.5 }")).violations, ["cues or gates differ"]);
  // The sound is never stopped; the fade is skipped.
  assert.deepEqual(wrong("Q21", Q21.replace("t < 5", "true")).violations, ["a sound plays when it should not, or the reverse"]);
  assert.ok(wrong("Q21", Q21.replace("1 - ease((t - 3) / 2)", "1")).volumeMax > 50);
  // The door is left open in the second scene.
  assert.ok(wrong("Q41", Q41.replace("if (t < 3) ", "")).objectDriftMax > 2.9);
  // The second scene is forgotten.
  assert.ok(wrong("Q41", Q41.replace("t < 3 ? world.anchors.entrance : world.anchors.high", "world.anchors.entrance")).driftMax > 1);
  // The same mistakes in Kinema are caught the same way.
  const { p, ref } = v1("Q08");
  const k = runKinema(p.reference.replace("spin turntable medium", "spin turntable slowly"), "1.0", worldOf(p));
  assert.ok(k.ok && score(k.trajectory, ref).turnMax > 50);
  const undeclared = runKinema(p.reference.replace("meanwhile hide crate\n", "").replace("show crate\n", ""), "1.0", worldOf(p));
  assert.ok(undeclared.ok);
  assert.deepEqual(score(undeclared.trajectory, ref).violations, ["an object's visibility differs"]);
});

test("set 1.0: malformed answers fail cleanly, and state does not leak between samples", () => {
  const w = worldOf(byId("Q08"));
  const badEvents = runThree(`function createShot(THREE, world) { return { duration: 1, events: [{ type: "cue" }], update(t) { ${STILL} } }; }`, "1.0", w);
  assert.ok(!badEvents.ok && /events must be a list/.test(badEvents.error));
  const nan = runThree(`function createShot(THREE, world) { return { duration: 5, update(t) { ${STILL} world.lights.key.intensity = NaN; } }; }`, "1.0", w);
  assert.ok(nan.ok && score(nan.trajectory, v1("Q08").ref).violations.includes("non-finite pose"));
  // An answer that only hides the crate early on: later samples must see it visible again.
  const leaky = runThree(`function createShot(THREE, world) { return { duration: 5, update(t) { ${STILL} if (t < 1) world.objects.crate.visible = false; } }; }`, "1.0", w);
  assert.ok(leaky.ok);
  assert.deepEqual([leaky.trajectory.poseAt(0.5).objects.crate.visible, leaky.trajectory.poseAt(2).objects.crate.visible], [false, true]);
  // A Kinema answer with a 1.0 error reports the code and the fix.
  const overlap = runKinema(byId("Q01").reference + "meanwhile move door to closed for 2s\n", "1.0", w);
  assert.ok(!overlap.ok && /K016/.test(overlap.error));
});

test("set 1.0 trials and report: sets are reported separately", async () => {
  const good = await runTrial(fake("```kinema\n" + byId("Q45").reference + "```"), byId("Q45"), "kinema");
  assert.deepEqual([good.set, good.executed, good.score!.correct], ["1.0", true, true]);
  const raw = await runTrial(fake("```js\n" + Q26 + "\n```"), byId("Q26"), "three");
  assert.deepEqual([raw.set, raw.score!.correct], ["1.0", true]);
  const off = await runTrial(fake("```js\n" + Q26.replace('"lit"', '"x"') + "\n```"), byId("Q26"), "three");
  assert.equal(off.score!.correct, false);
  const camera = await runTrial(fake("```\n" + byId("P02").reference + "```"), byId("P02"), "kinema");
  assert.equal(camera.set, "0.1");
  // A record written before sets existed counts as 0.1.
  const { set: _dropped, ...legacy } = camera;
  const summaries = summarize([good, raw, off, camera, legacy]);
  assert.deepEqual(summaries.map(s => [s.set, s.condition, s.trials, s.correct]), [["0.1", "kinema", 2, 2], ["1.0", "kinema", 1, 1], ["1.0", "three", 2, 1]]);
  const md = renderReport([good, raw, off, camera], ["results/x.jsonl"]);
  assert.match(md, /## Camera shots \(prompts\.md\)[\s\S]*\*\*Kinema:\*\* correct shot on 100% \(1\/1\)[\s\S]*## Objects, lights, sound, cues and scenes \(prompts-v1\.md\)[\s\S]*\*\*Kinema:\*\* correct shot on 100% \(1\/1\)[\s\S]*\*\*Raw Three\.js:\*\* correct shot on 50% \(1\/2\)/);
  assert.match(md, /cues and gates match in order/);
});
