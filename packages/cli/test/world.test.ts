// kinema world: what an assistant uses to make a cutout world.
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { emptyWorld } from "@kinema/adapter-cutout/world";
import type { Piece } from "@kinema/adapter-cutout/world";
import { builderWorld } from "@kinema/playground/cutout-world";
import { buildFrom, findBrowser, inspect, look, make } from "../src/world.js";

const island = fileURLToPath(new URL("../../../examples/island", import.meta.url));
const svg = (body: string, size = 'width="100" height="100"') => `<svg xmlns="http://www.w3.org/2000/svg" ${size}>${body}</svg>`;
const DOT = '<circle cx="50" cy="50" r="40" fill="red"/>';
/** A world folder with these drawings, and one piece for each name given. */
function folder(art: Record<string, string>, pieces: Partial<Piece>[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), "kinema-world-"));
  mkdirSync(join(dir, "art"));
  for (const [name, text] of Object.entries(art)) writeFileSync(join(dir, "art", name), text);
  writeFileSync(join(dir, "world.json"), JSON.stringify({ ...emptyWorld(), pieces: pieces.map((p, i) => ({ id: `${p.drawing}${i + 1}`, label: `the ${p.drawing}`, at: [i, 0, 0], height: 1, turn: 0, stands: "turns", ...p })) }));
  return dir;
}
const copy = () => { const dir = mkdtempSync(join(tmpdir(), "kinema-island-")); for (const part of ["art", "world.json"]) cpSync(join(island, part), join(dir, part), { recursive: true }); return dir; };

test("check: a good world has nothing to fix", () => {
  assert.deepEqual(inspect(island).problems, []);
  assert.deepEqual(inspect(folder({ "tree.svg": svg(DOT), "tree-top.svg": svg(DOT), "tree-night.svg": svg(DOT) }, [{ drawing: "tree" }])).problems, []);
});

test("check: the mistakes an assistant makes are each named, with what to do", () => {
  const wrong = (art: Record<string, string>, expected: RegExp, pieces: Partial<Piece>[] = [{ drawing: "car" }]) => {
    const { problems } = inspect(folder(art, pieces));
    assert.equal(problems.filter(p => expected.test(p)).length, 1, `${expected}: ${problems.join(" | ")}`);
  };
  const car = { "car.svg": svg(DOT) };
  wrong({ "car-front.svg": svg(DOT) }, /car-front\.svg: "-front" is not the name of a side/);
  wrong({ ...car, "car-side.svg": svg(DOT) }, /"-side" is not the name of a side/);
  wrong({ "car-right.svg": svg(DOT) }, /car-right\.svg is a side of a drawing that has no front/);
  wrong({ "car.svg": svg("<g>") }, /car\.svg cannot be opened: <g>|car\.svg cannot be opened: <\/svg>/);
  wrong({ "car.svg": svg(DOT, "") }, /does not say how big it is/);
  wrong({ "car.svg": svg(`<rect width="100" height="100" fill="blue"/>${DOT}`) }, /car\.svg has a background/);
  wrong({ "car.svg": svg(`<defs><linearGradient id="a"/></defs><rect width="100%" height="100%" fill="url(#a)"/>`) }, /car\.svg has a background/);
  wrong({ "car.svg": svg('<image href="wheel.png"/>') }, /loads something from another file/);
  wrong({ ...car, "car-night.svg": svg(DOT, 'width="50" height="100"') }, /make them the same size/);
  wrong({ ...car, "car-back-night.svg": svg(DOT) }, /car-back-night\.svg has no drawing to glow on/);
  wrong(car, /There is no drawing called boat/, [{ drawing: "boat" }]);
  wrong(car, /"fast" is a word of the Kinema language/, [{ drawing: "car", id: "fast" }]);
  const nowhere = folder(car); rmSync(join(nowhere, "world.json"));
  assert.match(inspect(nowhere).problems.join(), /There is no world\.json yet/);
  // The wall of a house may fill its whole picture.
  assert.deepEqual(inspect(folder({ "car.svg": svg('<rect width="100" height="100" fill="blue"/>') }, [{ drawing: "car", stands: "box" }])).problems, []);
  assert.match(inspect(folder({ ...car, "boat.svg": svg(DOT) }, [{ drawing: "car" }])).advice.join(), /boat is drawn but stands nowhere.*look the same from every side: car/s);
});

test("make: a list of moves becomes steps the studio can open, and a second run keeps them", async () => {
  const dir = copy();
  const moves = { cameraAt: "front", lookAt: "middle", moves: [
    { move: "orbit", direction: "right", degrees: 360, speed: "fast" }, { move: "dim", light: "sun", seconds: 4, together: true },
    { move: "loop", place: "at-lighthouse", direction: "down", seconds: 5 }, { move: "fly to", place: "under-balloon", look: "at-balloon" }] };
  const first = await make(dir, moves);
  assert.ok(first.ok, first.lines.join("\n"));
  assert.match(first.lines.join("\n"), /2\. At the same time: Make a light darker[\s\S]*3\. Loop the loop under the lighthouse, for 5 seconds\n4\. Go to down under the balloon, looking at the balloon/);
  const script = readFileSync(join(dir, "kinema/camera.kinema"), "utf8");
  assert.match(script, /^orbit right around middle by 360 degrees fast\nmeanwhile dim sun to 0% for 4s\nloop down around at-lighthouse for 5s\nfly to under-balloon look at at-balloon medium$/m);
  assert.equal(JSON.parse(readFileSync(join(dir, "kinema/camera.json"), "utf8")).build.steps.length, 4);
  assert.ok((await make(dir)).ok);
  assert.equal(readFileSync(join(dir, "kinema/camera.kinema"), "utf8"), script);
});

test("make: every mistake in the list is said at once, and nothing is written", async () => {
  const dir = copy(), world = builderWorld(JSON.parse(readFileSync(join(island, "world.json"), "utf8")));
  const { problems } = buildFrom({ cameraAt: "moon", moves: [{ move: "jump" }, { move: "fly to", place: "nowhere" }, { move: "orbit", seconds: 3 }, { move: "hold", seconds: -1 }] } as any, world);
  assert.deepEqual(problems.map(p => p.split(" ").slice(0, 2).join(" ")), ["the start:", "move 1:", "move 2:", "move 3", "move 4:"]);
  // Two camera moves at once: the language's own message, on the right move.
  const clash = await make(dir, { moves: [{ move: "orbit" }, { move: "fly to", together: true }] });
  assert.equal(clash.ok, false);
  assert.match(clash.lines.join(), /^move 2: /);
  assert.equal(existsSync(join(dir, "index.html")), false);
});

test("look: the sheets are drawn when there is a browser, and it says so when there is none", async () => {
  const dir = copy();
  assert.ok((await make(dir)).ok);
  if (!findBrowser()) { await assert.rejects(look(dir), /There is no Chrome, Edge or Chromium/); return; }
  const files = await look(dir);
  assert.deepEqual(files.map(f => f.slice(dir.length + 1).replaceAll("\\", "/")), ["drawings", "world", "film"].map(n => `kinema/look/${n}.png`));
  for (const f of files) assert.ok(readFileSync(f).length > 20_000, f);
});
