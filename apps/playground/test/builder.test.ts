import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compile } from "@kinema/compiler";
import { History, WORLD, aim, blanksOf, canBeTogether, emptyBuild, lineOf, newStep, reorder, search, sentenceOf, toScript, turnTo, turnsOf } from "../src/builder.js";
import type { Words } from "../src/builder.js";

const words: Words = JSON.parse(readFileSync(new URL("../../../spec/everyday-words.json", import.meta.url), "utf8"));
const move = (name: string) => words.moves.find(m => m.move === name)!;

test("an empty build is already a valid script", () => {
  const { script, lines } = toScript(emptyBuild(), words);
  assert.deepEqual(compile(script).diagnostics, []);
  assert.deepEqual(lines, []);
});

test("every move the builder offers writes a valid script with its default settings", () => {
  for (const m of words.moves) {
    const build = emptyBuild();
    // A fall starts from somewhere high; a drop needs the thing up on the shelf first.
    if (m.move === "fall to" || m.move === "descend to") build.cameraAt = "balcony";
    if (m.move === "drop") build.steps.push({ ...newStep(move("move"), 1), place: "shelf", thing: "crate" });
    build.steps.push(newStep(m, 2));
    const { script, lines } = toScript(build, words);
    const result = compile(script);
    assert.deepEqual(result.diagnostics.filter(d => d.severity === "error"), [], `${m.move}:\n${script}`);
    // The step is on the line the builder says it is on.
    assert.equal(script.split("\n")[lines[lines.length - 1] - 1], lineOf(build.steps[build.steps.length - 1], m));
    for (const blank of blanksOf(m.writes)) assert.match(blank, /^(place|thing|light|sound|speed|seconds|percent|event|name|degrees|right\|left\|up\|down|left\|right|up\|down|in\|out)$/, m.move);
  }
});

test("the balcony fall: buttons only, and the script says fall", () => {
  const history = new History(emptyBuild());
  history.apply(b => { b.cameraAt = "balcony"; });
  history.apply(b => { b.steps.push(newStep(move("fall to"), 1)); });
  history.apply(b => { b.steps.push({ ...newStep(move("shake"), 2), together: true, speed: "fast", seconds: 0.5 }); });
  const { script, lines } = toScript(history.current, words);
  assert.match(script, /^camera at balcony$/m);
  assert.match(script, /^fall to street\nmeanwhile shake fast for 0\.5s$/m);
  const result = compile(script);
  assert.deepEqual(result.diagnostics, []);
  const [fall, shake] = result.ir!.scenes[0].camera.moves;
  // 5.5 m under gravity.
  assert.ok(Math.abs(fall.duration - Math.sqrt(11 / 9.81)) < 1e-6);
  assert.equal(shake.start, fall.start);
  assert.equal(lines[1], lines[0] + 1);
  assert.equal(sentenceOf(history.current.steps[0], move("fall to"), words), "Fall to the ground below the balcony");
  assert.equal(sentenceOf(history.current.steps[1], move("shake"), words), "Shake, fast, for 0.5 seconds");
});

test("only what the steps use is declared, and a mistake points at its step", () => {
  const build = emptyBuild();
  build.steps.push({ ...newStep(move("bounce"), 1), thing: "orb" }, { ...newStep(move("dim"), 2), light: "spot" }, { ...newStep(move("fall to"), 3), place: "sky" });
  const { script, lines } = toScript(build, words);
  assert.match(script, /^object orb at ballspot$/m);
  assert.doesNotMatch(script, /object crate|light key|sound /);
  assert.match(script, /^light spot$/m);
  // Nobody falls upwards: the compiler refuses, and names the fall's line.
  const errors = compile(script).diagnostics.filter(d => d.severity === "error");
  assert.deepEqual(errors.map(d => [d.code, d.line]), [["K022", lines[2]]]);
});

test("at the same time: kept for moves, ignored on the first step and for waiting", () => {
  const build = emptyBuild();
  build.steps.push({ ...newStep(move("orbit"), 1), together: true }, { ...newStep(move("brighten"), 2), together: true }, { ...newStep(move("hold"), 3), together: true });
  const { script } = toScript(build, words);
  assert.match(script, /^orbit right around middle by 360 degrees medium\nmeanwhile brighten key to 200% for 2s\nhold for 2s$/m);
  assert.deepEqual(compile(script).diagnostics, []);
  assert.equal(canBeTogether(move("hold")), false);
  assert.equal(sentenceOf(build.steps[0], move("orbit"), words), "Go around the statue, to the right, all the way around, normal (18 seconds)");
  assert.equal(sentenceOf(newStep(move("fly to"), 9), move("fly to"), words), "Go to the right side, normal");
  assert.equal(sentenceOf(newStep(move("cut"), 9), move("cut"), words), "Jump to the left side");
  // Moving the second step to the top clears its "at the same time".
  reorder(build, 1, 0);
  assert.deepEqual(build.steps.map(s => [s.move, s.together]), [["brighten", false], ["orbit", true], ["hold", true]]);
  reorder(build, 0, 9);
  assert.equal(build.steps[0].move, "brighten");
});

test("undo and redo", () => {
  const history = new History(emptyBuild());
  history.apply(b => { b.steps.push(newStep(move("spin"), 1)); });
  history.apply(b => { b.steps[0].speed = "fast"; });
  history.apply(() => {});
  assert.equal(history.undo().steps[0].speed, "medium");
  assert.equal(history.undo().steps.length, 0);
  assert.equal(history.canUndo, false);
  assert.equal(history.undo().steps.length, 0);
  assert.equal(history.redo().steps.length, 1);
  assert.equal(history.redo().steps[0].speed, "fast");
  history.undo();
  history.apply(b => { b.steps[0].seconds = 5; });
  assert.equal(history.canRedo, false);
});

test("search: people find a move with their own words", () => {
  const first = (typed: string) => search(words, typed)[0]?.move;
  assert.equal(first("fall"), "fall to");
  assert.equal(first("balcony fall"), "fall to");
  assert.equal(first("go around"), "orbit");
  assert.equal(first("go over the top"), "loop");
  assert.equal(first("upside down"), "loop");
  assert.equal(first("boing"), "bounce");
  assert.equal(first("get bigger"), "grow");
  assert.equal(first("earthquake"), "shake");
  assert.equal(first("darker"), "dim");
  assert.equal(first("wiggle"), "wobble");
  assert.equal(search(words, "").length, words.moves.length);
  assert.deepEqual(search(words, "xyzzy"), []);
  // Every place, thing, light and sound of the world has a name a script accepts and a plain label.
  for (const c of [...WORLD.places, ...WORLD.things, ...WORLD.lights, ...WORLD.sounds]) assert.ok(/^[a-z]+$/.test(c.id) && c.label.length > 2, c.id);
});

test("a 3D scene's world: room-sized whatever its units, and every camera move works in it from the start", async () => {
  const { sceneScale, scenePlaces } = await import("../src/scene-world.js");
  assert.equal(sceneScale(4), 1);
  assert.equal(sceneScale(400), 0.01);
  assert.equal(sceneScale(0.05), 80);
  assert.equal(sceneScale(0), 1);
  const places = scenePlaces([-4, 0, -4], [4, 2, 4]);
  const at = (id: string) => places.find(p => p.id === id)!.at;
  assert.deepEqual(at("middle"), [0, 1, 0]);
  // From the front the whole scene fits: its near edge is inside the picture, left to right.
  const d = at("front")[2];
  assert.ok(4 / (d - 4) < Math.tan((25 * Math.PI) / 180) * 16 / 9);
  assert.ok(at("lowfront")[1] < at("front")[1] && at("top")[1] > at("front")[1]);
  const world = {
    places: [...places, { id: "home1", label: "where it stands", at: [1, 1, 1] as [number, number, number] }], things: [{ id: "thing1", label: "a thing", home: "home1" }], lights: [], sounds: [],
    moves: ["push in", "pull out", "orbit", "loop", "pan", "tilt", "zoom", "fly to", "rise to", "descend to", "fall to", "slide", "shake", "cut", "move", "drop", "bounce", "wobble", "spin", "grow", "shrink", "hold"],
    start: { cameraAt: "front", lookAt: "middle" },
    defaults: { "fly to": { place: "rightside" }, cut: { place: "leftside" }, "rise to": { place: "top" }, "descend to": { place: "lowfront" }, "fall to": { place: "lowfront" }, orbit: { place: "middle" }, move: { place: "middle" }, drop: { place: "floor" }, grow: { percent: 200 }, shrink: { percent: 50 } },
  };
  for (const name of world.moves) {
    const build = emptyBuild(world);
    build.steps.push(newStep(words.moves.find(m => m.move === name)!, 1, world));
    const result = compile(toScript(build, words, world).script);
    assert.equal(result.ok, true, `${name}: ${JSON.stringify(result.diagnostics)}`);
  }
});

test("a flat picture: things have their own start points and go to the point of the picture, not the camera's viewpoint", () => {
  const world = {
    ...WORLD,
    places: [{ id: "whole", label: "the whole picture", at: [1.7, -1, 2.1] as [number, number, number] }, { id: "top", label: "the top", at: [1.7, -0.5, 1.05] as [number, number, number] }],
    things: [{ id: "part1", label: "layer 1", home: "part1home" }, { id: "part2", label: "layer 2", home: "part2home" }],
    hidden: [{ id: "part1home", label: "", at: [0.5, -0.5, 0] as [number, number, number] }, { id: "part2home", label: "", at: [3, -1.5, 0] as [number, number, number] }],
    thingPlace: (p: { id: string; label: string; at: [number, number, number] }) => ({ id: `${p.id}flat`, label: p.label, at: [p.at[0], p.at[1], 0] as [number, number, number] }),
    start: { cameraAt: "whole", lookAt: "top" }, defaults: {},
  };
  const build = emptyBuild(world);
  build.steps.push({ ...newStep(move("fly to"), 1, world), place: "top" }, { ...newStep(move("move"), 2, world), thing: "part2", place: "top" }, { ...newStep(move("spin"), 3, world), thing: "part2" });
  const { script } = toScript(build, words, world);
  // The camera goes to the viewpoint; the thing goes to the same spot on the picture plane.
  assert.match(script, /^fly to top medium$/m);
  assert.match(script, /^move part2 to topflat medium$/m);
  assert.match(script, /^anchor topflat at 1\.7 -0\.5 0$/m);
  // Only the start point of the thing that is used is written, and it is never offered as a place.
  assert.match(script, /^anchor part2home at 3 -1\.5 0$/m);
  assert.doesNotMatch(script, /part1/);
  assert.equal(script.match(/anchor topflat/g)!.length, 1);
  assert.deepEqual(compile(script).diagnostics.filter(d => d.severity === "error"), []);
  assert.equal(sentenceOf(build.steps[1], move("move"), words, world), "Move a thing — layer 2 to the top, normal");
});

test("a flat picture: the camera looks straight ahead until a step needs it to turn", () => {
  const flat = (p: { id: string; label: string; at: [number, number, number] }) => ({ id: `${p.id}flat`, label: p.label, at: [p.at[0], p.at[1], 0] as [number, number, number] });
  const middle = { id: "middle", label: "the middle", at: [1.7, -1, 1] as [number, number, number] };
  const world = {
    ...WORLD, things: [], flat: true as const, thingPlace: flat, defaults: {}, start: { cameraAt: "middle", lookAt: "faraway" },
    places: [middle, { id: "top", label: "the top", at: [1.7, -0.5, 1] as [number, number, number] }, { id: "fromabove", label: "up high", at: [1.7, 0, 1.8] as [number, number, number], turned: true as const }],
    lookAts: [{ id: "faraway", label: "straight ahead", at: [1.7, -1, -1e6] as [number, number, number] }, flat(middle)],
  };
  const plain = { ...emptyBuild(world), steps: [{ ...newStep(move("fly to"), 1, world), place: "top" }] };
  assert.equal(aim(plain, words, world), null);
  assert.match(toScript(plain, words, world).script, /^camera look at faraway$/m);
  // Going around a place, or standing off to one side, needs something to look at.
  const around = { ...emptyBuild(world), steps: [{ ...newStep(move("orbit"), 1, world), place: "top" }] };
  assert.equal(aim(around, words, world)!.id, "topflat");
  const script = toScript(around, words, { ...world, lookAts: [...world.lookAts, flat(world.places[1])] }).script;
  assert.match(script, /^camera look at topflat$/m);
  assert.match(script, /^orbit right around topflat by 30 degrees /m);
  assert.equal(script.match(/anchor topflat/g)!.length, 1);
  assert.deepEqual(compile(script).diagnostics.filter(d => d.severity === "error"), []);
  for (const build of [{ ...emptyBuild(world), cameraAt: "fromabove" }, { ...emptyBuild(world), steps: [{ ...newStep(move("fly to"), 1, world), place: "fromabove" }] }]) {
    assert.equal(aim(build, words, world)!.id, "middleflat");
    assert.equal(build.lookAt, "middleflat");
    assert.equal(aim(build, words, world), null);
  }
});

test("going around: every way and distance on the buttons writes a script that runs, and old saved steps still do", () => {
  for (const world of [WORLD, { ...WORLD, flat: true as const }]) for (const direction of ["right", "left", "up", "down"]) for (const turn of turnsOf(direction, world)) for (const rise of [0, 25, -25]) {
    const build = emptyBuild(world);
    const step = newStep(move("orbit"), 1, world);
    turnTo(step, direction, world);
    Object.assign(step, { degrees: turn.degrees, rise });
    build.steps.push(step);
    const { script } = toScript(build, words, world);
    const spiral = rise && !["up", "down"].includes(direction) ? ` ${rise > 0 ? "rising" : "lowering"} 25 degrees` : "";
    assert.ok(script.includes(`\norbit ${direction} around middle by ${turn.degrees} degrees${spiral} medium\n`), script);
    assert.deepEqual(compile(script).diagnostics.filter(d => d.severity === "error"), []);
  }
  // Turning a full circle upwards makes no sense, so the distance changes with the direction.
  const step = { ...newStep(move("orbit"), 1), rise: 20 };
  turnTo(step, "up");
  assert.deepEqual([step.degrees, step.rise], [60, 0]);
  const old = { ...newStep(move("orbit"), 1), direction: "", seconds: 6 };
  delete old.degrees; delete old.rise;
  assert.equal(lineOf(old, move("orbit")), "orbit right around middle by 120 degrees medium");
});

test("the loop button writes a loop that runs, and says so in plain words", () => {
  const build = emptyBuild();
  build.steps.push({ ...newStep(move("loop"), 1), together: false }, { ...newStep(move("loop"), 2), direction: "down", seconds: 5 });
  const { script } = toScript(build, words);
  assert.match(script, /^loop up around middle for 8s\nloop down around middle for 5s$/m);
  assert.deepEqual(compile(script).diagnostics, []);
  assert.equal(sentenceOf(build.steps[0], move("loop"), words), "Loop the loop over the statue, for 8 seconds");
  assert.equal(sentenceOf(build.steps[1], move("loop"), words), "Loop the loop under the statue, for 5 seconds");
});
