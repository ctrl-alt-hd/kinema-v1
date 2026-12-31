// The easy-words moves of Kinema 1.0: fall, slide, shake, drop, bounce, wobble, grow, shrink.
// Expected values here are worked out by hand from spec/v1.0/SPEC.md §8, not taken from the sampler.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileV1 } from "@kinema/compiler";
import { bake, createTimeline } from "../src/index.js";

const near = (a: number, b: number, eps = 1e-6, label = "") => assert.ok(Math.abs(a - b) <= eps, `${label} ${a} vs ${b}`);
const head = `scene "s"
anchor top at 0 6 4
anchor ground at 0 1.095 4
anchor mid at 0 1 0
anchor shelf at 2 3 0
anchor floor at 2 0 0
anchor side at 5 0 0
object ball at shelf
object ghost
camera at top
camera look at mid
`;

test("fall and drop: timed by gravity, speeding up from rest", () => {
  const t = createTimeline(head + "fall to ground\nmeanwhile drop ball to floor\n");
  // The camera falls 4.905 m: √(2 × 4.905 ÷ 9.81) = 1 s exactly. The ball falls 3 m: √(6 ÷ 9.81) s.
  const fall = t.ir.scenes[0].camera.moves[0];
  assert.deepEqual([fall.type, fall.duration, (fall as any).rate], ["fall_to", 1, 9.81]);
  const drop = t.ir.scenes[0].objects!.ball.actions[0];
  near(drop.duration, Math.sqrt(6 / 9.81), 1e-6);
  // Half-way through the time, a quarter of the way down; and it is where free fall puts it: ½·g·t².
  near(t.sampleAt(0.5).camera.position[1], 6 - 4.905 / 4);
  for (const s of [0.1, 0.3, 0.7, 0.9]) near(t.sampleAt(s).camera.position[1], 6 - 0.5 * 9.81 * s * s, 1e-9, `t=${s}`);
  near(t.sampleAt(0.4).objects.ball.position![1], 3 - 0.5 * 9.81 * 0.16, 1e-5);
  near(t.sampleAt(1).camera.position[1], 1.095, 1e-12);
  assert.deepEqual(t.sampleAt(1).objects.ball.position, [2, 0, 0]);
  // The camera keeps looking where it looked.
  assert.deepEqual(t.sampleAt(0.5).camera.target, [0, 1, 0]);

  // With a stated length the curve is the same, stretched: a quarter of the way at half time. Sideways travel follows it.
  const slow = createTimeline(head + "fall to ground for 4s\nmeanwhile drop ball to side for 4s\n");
  assert.equal("rate" in slow.ir.scenes[0].camera.moves[0], false);
  near(slow.sampleAt(2).camera.position[1], 6 - 4.905 / 4);
  assert.deepEqual(slow.sampleAt(2).objects.ball.position, [2.75, 2.25, 0]);
  // An object the script never placed lands at the end of a timed drop, as with "move".
  const ghost = createTimeline(head + "drop ghost to floor for 2s\n");
  assert.equal(ghost.sampleAt(1.9).objects.ghost.position, null);
  assert.deepEqual(ghost.sampleAt(2).objects.ghost.position, [2, 0, 0]);
});

test("slide: sideways without turning, and later moves start from where it ends", () => {
  // The camera at (0, 6, 4) looks at (0, 1, 0): forward is -z and down, so its right is +x.
  const t = createTimeline(head + "slide right medium for 2s linear\nslide left fast for 1s linear\npush in fast for 1s linear\n");
  assert.deepEqual(t.sampleAt(1).camera.position, [1, 6, 4]);
  assert.deepEqual(t.sampleAt(1).camera.target, [1, 1, 0]);
  assert.deepEqual(t.sampleAt(2).camera.position, [2, 6, 4]);
  assert.deepEqual(t.sampleAt(3).camera.position, [0, 6, 4]);
  // Looking straight down there is no sideways; +x stands in.
  const down = createTimeline(`scene "d"\nanchor above at 0 5 0\nanchor below at 0 0 0\ncamera at above\ncamera look at below\nslide right slowly for 2s linear\n`);
  assert.deepEqual(down.sampleAt(2).camera.position, [1, 5, 0]);
  // After an orbit of a quarter turn the camera's right has turned with it.
  const turned = createTimeline(`scene "o"\nanchor a at 0 1 4\nanchor c at 0 1 0\ncamera at a\ncamera look at c\norbit around c fast for 2.25s linear\nslide right medium for 1s linear\n`);
  const before = turned.sampleAt(2.25).camera.position, after = turned.sampleAt(3.25).camera.position;
  near(before[0], 4); near(before[2], 0);
  // Facing -x with +y up, the right hand points to -z.
  near(after[0], 4); near(after[2], -1);
});

test("shake: follows the spec's formula, runs alongside other moves and leaves no trace", () => {
  const t = createTimeline(head + "fly to ground for 2s linear\nmeanwhile shake fast for 2s\nhold for 1s\n");
  const still = createTimeline(head + "fly to ground for 2s linear\nhold for 1s\n");
  for (const s of [0.13, 0.5, 1.21, 1.9]) {
    const e = Math.sin((Math.PI * s) / 2), A = 0.12;
    const want = [A * e * Math.sin(2 * Math.PI * 7 * s), A * e * Math.sin(2 * Math.PI * 9 * s + 1), A * e * Math.sin(2 * Math.PI * 5 * s + 2)];
    const got = t.sampleAt(s).camera.position, base = still.sampleAt(s).camera.position;
    want.forEach((w, i) => near(got[i] - base[i], w, 1e-12, `t=${s} axis ${i}`));
    assert.deepEqual(t.sampleAt(s).camera.target, still.sampleAt(s).camera.target);
    assert.ok(Math.hypot(...want) <= A * Math.sqrt(3));
  }
  for (const s of [0, 2, 2.5, 3]) assert.deepEqual(t.sampleAt(s), still.sampleAt(s));
});

test("bounce and wobble: fixed shapes that end as they began", () => {
  const t = createTimeline(head + "bounce ball for 2s\nmeanwhile wobble ball for 2s\nbounce ghost for 1s\n");
  const [bounce, wobble] = t.ir.scenes[0].objects!.ball.actions as any[];
  assert.deepEqual([bounce.hops, bounce.height, wobble.swings, wobble.angle], [4, 0.3, 4, 15]);
  for (const s of [0.1, 0.25, 0.6, 1.3, 1.99]) {
    const u = s / 2, ball = t.sampleAt(s).objects.ball;
    near(ball.position![1], 3 + 0.3 * (1 - u) * Math.abs(Math.sin(Math.PI * 4 * u)), 1e-12);
    near(ball.rotation, 15 * (1 - u) * Math.sin(2 * Math.PI * 4 * u), 1e-12);
    assert.ok(ball.position![1] >= 3 && ball.position![0] === 2 && ball.position![2] === 0);
  }
  // Each hop is lower than the one before: compare the tops (u = 1/8, 3/8, 5/8, 7/8).
  const tops = [0.25, 0.75, 1.25, 1.75].map(s => t.sampleAt(s).objects.ball.position![1]);
  assert.ok(tops[0] > tops[1] && tops[1] > tops[2] && tops[2] > tops[3] && tops[3] > 3);
  assert.deepEqual(t.sampleAt(2).objects.ball, { position: [2, 3, 0], rotation: 0, scale: 100, visible: true });
  // An object with no known position stays where the world has it.
  assert.equal(t.sampleAt(2.5).objects.ghost.position, null);
  // A short one still has one hop.
  assert.equal((createTimeline(head + "bounce ball for 0.1s\n").ir.scenes[0].objects!.ball.actions[0] as any).hops, 1);
});

test("grow and shrink: size in percent, on its own channel", () => {
  const r = compileV1(head + "grow ball to 300% for 2s linear\nmeanwhile spin ball slowly for 2s\nshrink ball to 150% for 1s linear\n");
  assert.deepEqual(r.diagnostics, []);
  const t = createTimeline(r.ir!);
  assert.deepEqual([0, 1, 2, 2.5, 3].map(s => t.sampleAt(s).objects.ball.scale), [100, 200, 300, 225, 150]);
  assert.equal(t.sampleAt(1).objects.ghost.scale, 100);
  const b = bake(r.ir!, { fps: 1 });
  assert.deepEqual(b.scenes[0].objects.ball.scale, [100, 200, 300, 150]);
});

test("the conformance fixture: checks, diagnostics and reserved words", () => {
  const read = (f: string) => readFileSync(new URL(`../../../conformance/v1.0/${f}`, import.meta.url), "utf8");
  const play = compileV1(read("playtime.kinema"));
  assert.deepEqual(play.diagnostics, []);
  assert.deepEqual(play.ir, JSON.parse(read("playtime.expected.json")));
  const codes = (f: string) => compileV1(read(f)).diagnostics.map(d => d.code);
  assert.deepEqual(codes("error-easy-moves.kinema"), ["K022", "K022", "K022", "K019", "K015", "K016", "K006"]);
  assert.deepEqual(codes("error-easy-syntax.kinema"), ["K014", "K014", "K009", "K009", "K009", "K014", "K014", "K014"]);
  assert.deepEqual(codes("warning-sizes.kinema"), ["W003", "W004", "W004", "W003"]);
  // Every diagnostic says how to fix it.
  for (const f of ["error-easy-moves.kinema", "error-easy-syntax.kinema", "warning-sizes.kinema"]) {
    for (const d of compileV1(read(f)).diagnostics) assert.ok(d.suggestedFix && d.suggestedFix.length > 10, `${f} ${d.code}`);
  }
  // The new words are reserved in 1.0 only: a 0.1 script may still name an anchor "drop".
  assert.equal(compileV1(`scene "x"\nanchor drop at 0 0 5\nanchor b at 0 0 0\ncamera at drop\ncamera look at b\nhold for 1s\n`).ok, false);
});
