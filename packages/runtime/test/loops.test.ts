// Loops by hand-checked numbers: over the top, upside down half way, back to where they began.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "@kinema/compiler";
import { bake, cameraAxes, createTimeline } from "@kinema/runtime";

const HEAD = 'scene "t"\nanchor tower at 0 1 0\nanchor front at 0 1 10\nanchor above at 0 11 0\ncamera at front\ncamera look at tower\n';
const at = (moves: string, t: number) => createTimeline(HEAD + moves + "\n").sampleAt(t).camera;
const near = (a: readonly number[], b: readonly number[]) => b.forEach((n, i) => assert.ok(Math.abs(a[i] - n) < 1e-9, `${a} is not ${b}`));

test("a loop passes the top, the far side upside down, and the bottom", () => {
  for (const [t, p, up] of [[1, [0, 11, 0], [0, 0, -1]], [2, [0, 1, -10], [0, -1, 0]], [3, [0, -9, 0], [0, 0, 1]], [4, [0, 1, 10], [0, 1, 0]]] as const) {
    const s = at("loop up around tower for 4s linear", t);
    near(s.position, p); near(s.up, up); near(s.target, [0, 1, 0]);
  }
  near(at("loop down around tower for 4s linear", 1).position, [0, -9, 0]);
  near(at("loop down around tower for 4s linear", 1).up, [0, 0, 1]);
});

test("the picture turns smoothly all the way, with no sudden flip", () => {
  for (const moves of ["loop up around tower for 4s linear", "loop down around tower for 4s", "cut to above\nloop up around tower for 4s linear"]) {
    const line = createTimeline(HEAD + moves + "\n");
    let before = cameraAxes(line.sampleAt(0).camera);
    for (let k = 1; k <= 400; k++) {
      const now = cameraAxes(line.sampleAt(k / 100).camera);
      for (const axis of ["right", "up", "back"] as const) assert.ok(Math.hypot(...now[axis].map((n, i) => n - before[axis][i])) < 0.03, `${moves} at ${k / 100}`);
      before = now;
    }
  }
});

test("a loop leaves nothing behind: the next move starts as if it had not happened", () => {
  assert.deepEqual(at("loop up around tower for 3s\norbit around tower by 90 degrees for 2s", 4), at("hold for 3s\norbit around tower by 90 degrees for 2s", 4));
  assert.equal(compile(`${HEAD}loop up around tower medium\n`).ir!.duration, 18);
});

test("only a scene with a loop says what is up in its baked tracks", () => {
  const camera = (moves: string) => bake(compile(`${HEAD}${moves}\n`).ir!, { fps: 1 }).scenes[0].camera;
  assert.equal("up" in camera("hold for 2s"), false);
  assert.deepEqual(camera("loop up around tower for 2s linear").up!.map(v => v.map(n => n + 0)), [[0, 1, 0], [0, -1, 0], [0, 1, 0]]);
});
