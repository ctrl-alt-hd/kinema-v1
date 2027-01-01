import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compile } from "@kinema/compiler";
import { LIGHTS, emptyWorld } from "@kinema/adapter-cutout/world";
import type { CutoutWorld } from "@kinema/adapter-cutout/world";
import { canLook, emptyBuild, newStep, sentenceOf, toScript } from "../src/builder.js";
import type { Words, World } from "../src/builder.js";
import { cutoutHomes, cutoutPlaces, cutoutThingPlace, cutoutThings, newPiece, usesPiece } from "../src/cutout-world.js";

const words: Words = JSON.parse(readFileSync(new URL("../../../spec/everyday-words.json", import.meta.url), "utf8"));
const move = (name: string) => words.moves.find(m => m.move === name)!;
const island: CutoutWorld = JSON.parse(readFileSync(new URL("../../../examples/island/world.json", import.meta.url), "utf8"));
const worldOf = (cutout: CutoutWorld): World => ({
  places: cutoutPlaces(cutout), things: cutoutThings(cutout), hidden: cutoutHomes(cutout), lights: LIGHTS, sounds: [], start: { cameraAt: "front", lookAt: "middle" },
  thingPlace: (place, step, m) => cutoutThingPlace(cutout, place, step, m), defaults: {},
});
const errors = (script: string) => compile(script).diagnostics.filter(d => d.severity === "error");

test("every place of the island works with every camera move, and every thing can be moved", () => {
  const world = worldOf(island);
  for (const m of words.moves) {
    if (m.kind === "sound") continue;
    for (const place of world.places) {
      const build = { ...emptyBuild(world), cameraAt: "top" };
      if (place.id === "top") build.cameraAt = "front";
      // Sending the balloon to the balloon is no move; that has its own message too.
      if (m.kind === "object" && place.id === "at-balloon") continue;
      // Falling and dropping only go down; that has its own message.
      const step = { ...newStep(m, 1, world), place: place.id, thing: "balloon" };
      build.steps.push(step);
      const { script } = toScript(build, words, world);
      assert.deepEqual(errors(script).filter(d => d.code !== "K022"), [], `${m.move} ${place.id}\n${script}`);
    }
  }
  for (const thing of world.things) {
    const build = emptyBuild(world);
    build.steps.push({ ...newStep(move("move"), 1, world), place: "floorfront", thing: thing.id });
    assert.deepEqual(errors(toScript(build, words, world).script), [], thing.id);
  }
});

test("a thing that is sent somewhere keeps its height, lands when dropped, and rises to a place up high", () => {
  const world = worldOf(island), lighthouse = world.places.find(p => p.id === "at-lighthouse")!, top = world.places.find(p => p.id === "top")!;
  const to = (name: string, place = lighthouse, thing = "boat") => cutoutThingPlace(island, place, { ...newStep(move(name), 1, world), thing }, move(name)).at[1];
  assert.equal(to("move"), 0);
  assert.equal(to("move", lighthouse, "balloon"), island.pieces.find(p => p.id === "balloon")!.at[1]);
  assert.equal(to("drop", lighthouse, "balloon"), 0);
  assert.equal(to("move", top, "balloon"), top.at[1]);
});

test("the camera can turn to something else on its way, but not on a flat picture", () => {
  const world = worldOf(island), build = emptyBuild(world);
  const step = { ...newStep(move("fly to"), 1, world), place: "under-balloon", look: "at-balloon" };
  build.steps.push(step);
  const { script } = toScript(build, words, world);
  assert.match(script, /^fly to under-balloon look at at-balloon medium$/m);
  assert.deepEqual(errors(script), []);
  assert.equal(sentenceOf(step, move("fly to"), words, world), "Go to down under the balloon, looking at the balloon, normal");
  assert.equal(canLook(move("fly to"), { ...world, flat: true }), false);
  assert.equal(canLook(move("orbit"), world), false);
});

test("new pieces get a name of their own, a place of their own, and a good guess at how they stand", () => {
  const world = emptyWorld();
  for (const name of ["house", "lighthouse", "house", "Main Street", "my cat", "light", "42", "fence"]) world.pieces.push(newPiece(world, name));
  assert.deepEqual(world.pieces.map(p => [p.id, p.label, p.stands]), [
    ["house1", "the house", "box"], ["lighthouse1", "the lighthouse", "turns"], ["house2", "house 2", "box"], ["main-street1", "the Main Street", "lies"],
    ["my-cat1", "my cat", "turns"], ["light1", "the light", "turns"], ["piece1", "the 42", "turns"], ["fence1", "the fence", "wall"]]);
  const standing = world.pieces.filter(p => p.stands !== "lies");
  assert.equal(new Set(standing.map(p => p.at.join())).size, standing.length);
  const build = emptyBuild(worldOf(world));
  assert.deepEqual(errors(toScript(build, words, worldOf(world)).script), []);
});

test("a piece the camera moves need is known, and one they do not need is free to go", () => {
  const world = worldOf(island), build = emptyBuild(world);
  build.steps.push({ ...newStep(move("orbit"), 1, world), place: "at-lighthouse" }, { ...newStep(move("move"), 2, world), thing: "boat", place: "floor" });
  const { script } = toScript(build, words, world);
  assert.deepEqual(["lighthouse", "boat", "house", "tree1"].map(id => usesPiece(script, id)), [true, true, false, false]);
});
