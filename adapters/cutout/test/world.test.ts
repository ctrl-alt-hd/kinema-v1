import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { compile } from "@kinema/compiler";
import { boundsOf, drawingsOf, emptyWorld, lookAngles, problemsOf, seenFrom, sidesOf, travelTurns, turnAt } from "../src/world.js";
import type { Piece, View } from "../src/world.js";

const has = (...views: View[]) => (v: View) => views.includes(v);
const piece = (id: string, at: [number, number, number], rest: Partial<Piece> = {}): Piece => ({ id, label: id, drawing: id, at, height: 2, turn: 0, stands: "turns", ...rest });

test("pictures are grouped into drawings by their names", () => {
  const d = drawingsOf(["boat.svg", "boat-right.png", "boat-night.svg", "boat-right-night.svg", "pine-tree.svg", "moon-top.svg", "notes.txt", "my cat.JPG"]);
  assert.deepEqual(d, {
    boat: { views: { front: "boat.svg", right: "boat-right.png" }, night: { front: "boat-night.svg", right: "boat-right-night.svg" } },
    "pine-tree": { views: { front: "pine-tree.svg" }, night: {} },
    "my cat": { views: { front: "my cat.JPG" }, night: {} },
  });
});

test("the side that is seen follows the camera around, and changes softly half way between two sides", () => {
  const four = has("front", "right", "back", "left");
  for (const [heading, view] of [[0, "front"], [30, "front"], [60, "right"], [90, "right"], [180, "back"], [270, "left"], [350, "front"]] as const) {
    const s = seenFrom(four, heading, 10);
    assert.equal((s.mix < 0.5 ? s.from : s.to).view, view, String(heading));
  }
  const half = seenFrom(four, 45, 0);
  assert.deepEqual([half.from.view, half.to.view, half.mix], ["front", "right", 0.5]);
  // Nothing ever jumps: between two close headings no more than a small part of the picture changes.
  const weight = (h: number, v: View) => { const s = seenFrom(four, h, 0); return (s.from.view === v ? 1 - s.mix : 0) + (s.to.view === v ? s.mix : 0); };
  for (let h = 0; h < 360; h++) for (const v of ["front", "right", "back", "left"] as View[]) assert.ok(Math.abs(weight(h + 1, v) - weight(h, v)) < 0.12, `${v} at ${h}`);
});

test("one drawing is enough, and a missing side borrows the opposite one, mirrored", () => {
  for (const h of [0, 90, 200, 359]) assert.deepEqual(seenFrom(has("front"), h, 0), { from: { view: "front", mirrored: false }, to: { view: "front", mirrored: false }, mix: 0 });
  assert.deepEqual(sidesOf(has("front", "frontright", "right")).map(s => [s.angle, s.shown.view, s.shown.mirrored]),
    [[0, "front", false], [45, "frontright", false], [90, "right", false], [270, "right", true], [315, "frontright", true]]);
});

test("from high above the top is shown, from below the underside, and only when they were drawn", () => {
  assert.equal(seenFrom(has("front", "top"), 0, 90).mix, 1);
  assert.equal(seenFrom(has("front", "top"), 0, 90).to.view, "top");
  assert.equal(seenFrom(has("front", "top"), 0, 20).to.view, "front");
  assert.equal(seenFrom(has("front", "below"), 0, -70).to.view, "below");
  assert.equal(seenFrom(has("front"), 0, 90).to.view, "front");
});

test("headings are counted to the right of a piece's own front", () => {
  assert.deepEqual(lookAngles([0, 0, 5], [0, 0, 0], 0), { heading: 0, elevation: 0 });
  assert.equal(lookAngles([5, 0, 0], [0, 0, 0], 0).heading, 90);
  assert.equal(lookAngles([5, 0, 0], [0, 0, 0], 90).heading, 0);
  assert.equal(Math.round(lookAngles([0, 5, 5], [0, 0, 0], 0).elevation), 45);
});

test("things turn their front to where they go, the short way round, and stay so", () => {
  const ir = compile('scene "s"\nanchor a at 0 0 0\nanchor b at 5 0 0\nanchor high at 5 4 0\nanchor c at 5 4 -5\nobject boat at a\ncamera at c\ncamera look at a\nhold for 1s\nmove boat to b for 2s\nmove boat to high for 2s\nmove boat to c for 2s\n').ir!;
  const at: Record<number, number[]> = { 1: [0, 0, 0], 3: [5, 0, 0], 5: [5, 4, 0] };
  const turns = travelTurns(ir, "boat", t => at[t]);
  // Going straight up is not a way to face.
  assert.deepEqual(turns.map(t => [t.start, t.to]), [[1, 90], [5, 180]]);
  assert.equal(turnAt(0, turns, 1), 0);
  assert.equal(turnAt(0, turns, 1.25), 45);
  assert.equal(turnAt(0, turns, 4), 90);
  assert.equal(turnAt(0, turns, 9), 180);
  assert.equal(turnAt(-170, [{ start: 0, to: 170 }], 1), -190);
  assert.deepEqual(travelTurns(ir, "nobody", () => [0, 0, 0]), []);
});

test("far scenery does not count for how big the world is", () => {
  const near = [piece("a", [-2, 0, 0]), piece("b", [2, 0, 1]), piece("c", [0, 0, -2], { height: 4 })];
  const box = boundsOf([...near, piece("hills", [0, 0, -90], { height: 20 }), piece("ground", [0, 0, 0], { stands: "lies", height: 50 })]);
  assert.deepEqual(box, boundsOf(near));
  assert.equal(box.max[1], 4);
  assert.ok(boundsOf([]).max[0] > 0);
});

test("the example island is in order, and mistakes in a world are told in plain words", () => {
  const folder = new URL("../../../examples/island/", import.meta.url);
  const world = JSON.parse(readFileSync(new URL("world.json", folder), "utf8")), drawings = drawingsOf(readdirSync(new URL("art", folder)));
  assert.deepEqual(problemsOf(world, drawings), []);
  assert.deepEqual(problemsOf(emptyWorld(), {}), []);
  assert.deepEqual(problemsOf({} as never, {}), ["world.json is not a Kinema cutout world."]);
  const wrong = { ...emptyWorld(), pieces: [piece("a", [0, 0, 0]), piece("a", [0, 0, NaN]), piece("x y", [0, 0, 0], { stands: "floats" as never })] };
  const told = problemsOf(wrong, { a: { views: { front: "a.svg" }, night: {} } }).join("\n");
  for (const text of [/"a" cannot be a name/, /a has no proper place/, /"x y" cannot be a name/, /no drawing called x y/, /does not say how it stands/]) assert.match(told, text);
});
