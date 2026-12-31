// The Python and C++ players (packages/runtime-python, packages/runtime-cpp) compute every value
// themselves from the IR. Here each is put through the runtime conformance suite, and compared with
// the reference runtime at a frame rate the suite does not use and with a changed world.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { compileV1 } from "@kinema/compiler";
import { bake } from "@kinema/runtime";
import { compareBaked, runRuntimeSuite, RUNTIME_FPS, RUNTIME_SCRIPTS } from "../lib/suite.js";

const root = new URL("../../", import.meta.url).pathname;
const has = (command: string) => spawnSync(command, ["--version"]).status === 0;
const dir = mkdtempSync(join(tmpdir(), "kinema-players-"));
const irs = RUNTIME_SCRIPTS.map(script => {
  const result = compileV1(readFileSync(join(root, script), "utf-8"));
  assert.equal(result.ok, true, script);
  const name = basename(script, ".kinema");
  writeFileSync(join(dir, `${name}.ir.json`), JSON.stringify(result.ir));
  return { name, ir: result.ir!, file: join(dir, `${name}.ir.json`) };
});
// A world that differs from the script: one place moved, and a home for an object the script does not place.
const WORLD = { anchors: { c: [9, 3, -2] as [number, number, number] }, objectPositions: { prop: [1, 2, 3] as [number, number, number] } };
const WORLD_ARGS = ["--anchor", "c", "9", "3", "-2", "--place", "prop", "1", "2", "3"];

function check(player: string, run: (args: string[]) => void): void {
  const out = mkdtempSync(join(tmpdir(), `kinema-${player}-`));
  for (const { name, file } of irs) run(["bake", file, "--fps", String(RUNTIME_FPS), "-o", join(out, `${name}.baked.json`)]);
  const outcomes = runRuntimeSuite(join(root, "conformance/v1.0/baked"), name => JSON.parse(readFileSync(join(out, name), "utf-8")));
  assert.equal(outcomes.length, 7);
  assert.deepEqual(outcomes.filter(o => !o.pass), [], `${player} against the reference tracks`);

  // Between the suite's rows: a film frame rate, compared with the reference runtime.
  for (const { name, ir, file } of irs) {
    run(["bake", file, "--fps", "23.976", "-o", join(out, "film.json")]);
    assert.deepEqual(compareBaked(bake(ir, { fps: 23.976 }), JSON.parse(readFileSync(join(out, "film.json"), "utf-8"))), [], `${player} ${name} at 23.976 fps`);
  }
  const timeline = irs.find(x => x.name === "timeline")!;
  run(["bake", timeline.file, "--fps", "12", "-o", join(out, "world.json"), ...WORLD_ARGS]);
  const changed = JSON.parse(readFileSync(join(out, "world.json"), "utf-8"));
  assert.deepEqual(compareBaked(bake(timeline.ir, { fps: 12, ...WORLD }), changed), [], `${player} with a changed world`);
  assert.deepEqual(changed.scenes[0].objects.prop.position[0], [1, 2, 3]);
  // The check can fail: the unchanged world is not the changed one.
  assert.notDeepEqual(compareBaked(bake(timeline.ir, { fps: 12 }), changed), []);
}

test("the Python player passes the runtime suite and agrees with the reference runtime", { skip: has("python3") ? false : "python3 is not installed" }, () => {
  check("python", args => { execFileSync("python3", [join(root, "packages/runtime-python/kinema.py"), ...args]); });
  assert.equal(spawnSync("python3", [join(root, "packages/runtime-python/kinema.py"), "bake", join(root, "package.json")], { encoding: "utf-8" }).status, 1);
});

test("the C++ player builds without warnings, passes the runtime suite and agrees with the reference runtime", { skip: has("c++") ? false : "no C++ compiler is installed" }, () => {
  const binary = join(dir, "kinema_bake");
  const built = spawnSync("c++", ["-std=c++17", "-O1", "-Wall", "-Wextra", "-pedantic", "-Werror", join(root, "packages/runtime-cpp/kinema_bake.cpp"), "-o", binary], { encoding: "utf-8" });
  assert.equal(built.status, 0, built.stderr);
  check("cpp", args => { execFileSync(binary, args); });
  const refused = spawnSync(binary, ["bake", join(root, "package.json")], { encoding: "utf-8" });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /not compiled Kinema/);
});
