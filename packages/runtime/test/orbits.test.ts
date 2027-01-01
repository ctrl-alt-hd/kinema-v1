// Orbits by hand-checked numbers: which way each word goes, how far, and where it stops.
import test from "node:test";
import assert from "node:assert/strict";
import { compile } from "@kinema/compiler";
import { createTimeline } from "../src/index.js";

// 10 m in front of a tower whose middle is at (0, 1, 0).
const HEAD = 'scene "o"\nanchor front at 0 1 10\nanchor tower at 0 1 0\nanchor far at 30 1 0\ncamera at front\ncamera look at tower\n';
const at = (line: string, t: number) => createTimeline(HEAD + line + "\n").sampleAt(t).camera;
const near = (actual: readonly number[], expected: number[]) => actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-5, `${actual} is not ${expected}`));
const s45 = 10 * Math.SQRT1_2;

test("each direction goes the way its word says, and keeps its distance", () => {
  near(at("orbit around tower by 90 degrees for 2s", 2).position, [10, 1, 0]);
  near(at("orbit right around tower by 90 degrees for 2s", 2).position, [10, 1, 0]);
  near(at("orbit left around tower by 90 degrees for 2s", 2).position, [-10, 1, 0]);
  near(at("orbit up around tower by 45 degrees for 2s", 2).position, [0, 1 + s45, s45]);
  near(at("orbit down around tower by 45 degrees for 2s", 2).position, [0, 1 - s45, s45]);
  near(at("orbit up around tower fast for 1s linear", 0.5).position, [0, 1 + 10 * Math.sin(Math.PI / 9), 10 * Math.cos(Math.PI / 9)]);
  // A full circle passes every side and ends where it began.
  for (const [t, p] of [[1, [10, 1, 0]], [2, [0, 1, -10]], [3, [-10, 1, 0]], [4, [0, 1, 10]]] as const) near(at("orbit around tower by 360 degrees for 4s linear", t).position, [...p]);
  for (let t = 0; t <= 4; t += 0.25) {
    const { position, target } = at("orbit left around tower by 300 degrees lowering 40 degrees for 4s", t);
    assert.ok(Math.abs(Math.hypot(position[0], position[1] - 1, position[2]) - 10) < 1e-6);
    near(target, [0, 1, 0]);
  }
});

test("a spiral turns and rises together", () => {
  near(at("orbit around tower by 180 degrees rising 60 degrees for 2s linear", 1).position, [10 * Math.cos(Math.PI / 6), 6, 0]);
  near(at("orbit left around tower by 90 degrees rising 45 degrees for 2s", 2).position, [-s45, 1 + s45, 0]);
});

test("over the top: it stops just short, says so, and the next move starts there", () => {
  const r = compile(`${HEAD}orbit up around tower by 150 degrees for 3s\norbit down around tower by 89.9 degrees for 1s\n`);
  assert.deepEqual(r.diagnostics.map(d => [d.code, d.line]), [["W005", 7]]);
  const line = createTimeline(r.ir!);
  const top = line.sampleAt(3).camera.position;
  assert.ok(top[1] > 10.99 && top[2] > 0 && top[2] < 0.02 && Math.abs(top[0]) < 1e-9);
  near(line.sampleAt(4).camera.position, [0, 1, 10]);
});

test("an angle with a speed takes angle / rate seconds", () => {
  assert.equal(compile(`${HEAD}orbit left around tower by 360 degrees slowly\n`).ir!.duration, 36);
  assert.equal(compile(`${HEAD}orbit up around tower by 30 degrees fast\n`).ir!.duration, 0.75);
});
