import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateSchema } from "@kinema/compiler";
import { compareBaked, TOLERANCE } from "../lib/suite.js";

const root = new URL("../../", import.meta.url).pathname;
const reference = () => JSON.parse(readFileSync(join(root, "conformance/v1.0/baked/showroom.baked.json"), "utf-8"));
const certify = (...args: string[]) => spawnSync("npx", ["tsx", "conformance/certify.ts", ...args], { cwd: root, encoding: "utf-8" });

test("reference tracks are valid baked-tracks files", () => {
  const schema = JSON.parse(readFileSync(join(root, "spec/v1.0/baked.schema.json"), "utf-8"));
  for (const name of ["showroom", "timeline", "intro", "warning-levels", "gallery", "all-statements"]) {
    const baked = JSON.parse(readFileSync(join(root, `conformance/v1.0/baked/${name}.baked.json`), "utf-8"));
    assert.deepEqual(validateSchema(schema, baked), [], name);
    for (const s of baked.scenes) {
      for (const track of [s.camera.position, s.camera.target, s.camera.fov, ...Object.values<any>(s.objects).flatMap(o => [o.position, o.rotation, o.visible]),
        ...Object.values<any>(s.lights).map(l => l.level), ...Object.values<any>(s.sounds).map(x => x.volume)]) assert.equal(track.length, s.times.length, name);
    }
  }
  assert.notDeepEqual(validateSchema(schema, { ...reference(), fps: 0 }), []);
  assert.notDeepEqual(validateSchema(schema, { ...reference(), format: "other" }), []);
});

test("compareBaked: accepts the reference and small differences, names larger ones", () => {
  assert.deepEqual(compareBaked(reference(), reference()), []);

  const close = reference();
  close.scenes[0].camera.position[5][0] += TOLERANCE.position / 2;
  close.scenes[0].camera.fov[5] += TOLERANCE.value / 2;
  // Any point along the line of sight is an acceptable target.
  const p = close.scenes[0].camera.position[9], t = close.scenes[0].camera.target[9];
  close.scenes[0].camera.target[9] = [0, 1, 2].map(i => p[i] + (t[i] - p[i]) * 0.1);
  // The last row of a scene that another follows is never shown, so it is not compared.
  close.scenes[0].camera.position.at(-1)[1] += 5;
  assert.deepEqual(compareBaked(reference(), close), []);

  const cases: [string, (b: any) => void, RegExp][] = [
    ["camera position", b => { b.scenes[0].camera.position[5][0] += 0.01; }, /camera position\[0\]/],
    ["camera direction", b => { b.scenes[0].camera.target[5][0] += 0.5; }, /camera direction/],
    ["fov", b => { b.scenes[1].camera.fov[3] += 0.1; }, /fov/],
    ["object position", b => { b.scenes[0].objects.door.position[20][0] += 0.01; }, /door position/],
    ["object left where it was", b => { b.scenes[0].objects.cover.position[0] = [0, 0, 0]; }, /cover position: expected null/],
    ["rotation", b => { b.scenes[1].objects.car_body.rotation[10] += 1; }, /car_body rotation/],
    ["visibility", b => { b.scenes[0].objects.cover.visible[70] = true; }, /cover visible/],
    ["light", b => { b.scenes[0].lights.key.level[30] += 1; }, /light key/],
    ["volume", b => { b.scenes[0].sounds.theme.volume[70] += 1; }, /sound theme volume/],
    ["plays", b => { b.scenes[0].sounds.theme.plays[0].start += 1; }, /sound theme plays/],
    ["missing subject", b => { delete b.scenes[0].lights.key; }, /light key is missing/],
    ["events", b => { b.events.pop(); }, /events/],
    ["row count", b => { b.scenes[0].times.pop(); }, /expected 131 rows/],
    ["last row of the last scene", b => { b.scenes[1].camera.position.at(-1)[1] += 5; }, /camera position\[1\]/],
    ["scene count", b => { b.scenes.pop(); }, /expected 2 scene/],
    ["format", b => { b.format = "x"; }, /not a baked-tracks file/],
  ];
  for (const [label, change, expected] of cases) {
    const b = reference();
    change(b);
    assert.match(compareBaked(reference(), b).join("; "), expected, label);
  }

  // A runtime that says it has no sounds is not asked about them, but is still asked about the rest.
  const silent = reference();
  for (const s of silent.scenes) s.sounds = {};
  assert.match(compareBaked(reference(), silent).join("; "), /sound .* is missing/);
  assert.deepEqual(compareBaked(reference(), silent, new Set(["sounds"])), []);
  silent.scenes[0].lights.key.level[30] += 1;
  assert.match(compareBaked(reference(), silent, new Set(["sounds"])).join("; "), /light key/);
});

test("certify: the reference compiler passes; a wrong compiler and wrong samples do not", () => {
  const dir = mkdtempSync(join(tmpdir(), "kinema-certify-"));
  const report = join(dir, "report.json");
  const good = certify("compiler", "--cmd", "npx tsx packages/cli/src/bin.ts compile --v1 --result {file}", "-o", report);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /38 of 38 fixtures passed\.\nResult: passes Kinema 1\.0 compiler conformance\./);
  const saved = JSON.parse(readFileSync(report, "utf-8"));
  assert.deepEqual([saved.kinema, saved.part, saved.passed, saved.total, saved.conforming], ["1.0", "compiler", 38, 38, true]);

  // The v0.1 compiler is not a 1.0 compiler: it must fail the 1.0 suite, and pass its own.
  const old = certify("compiler", "--cmd", "npx tsx packages/cli/src/bin.ts compile --result {file}");
  assert.equal(old.status, 1);
  assert.match(old.stdout, /Result: does not pass Kinema 1\.0 compiler conformance\./);
  // A command that prints nothing useful fails every fixture instead of crashing the checker.
  const broken = certify("compiler", "--cmd", "node -e 0 {file}");
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /0 of 38 fixtures passed/);

  cpSync(join(root, "conformance/v1.0/baked"), join(dir, "samples"), { recursive: true });
  assert.match(certify("runtime", "--samples", join(dir, "samples")).stdout, /7 of 7 fixtures passed\.\nResult: passes Kinema 1\.0 runtime conformance\./);
  const wrong = JSON.parse(readFileSync(join(dir, "samples/intro.baked.json"), "utf-8"));
  wrong.scenes[0].lights.key.level[10] = 99;
  writeFileSync(join(dir, "samples/intro.baked.json"), JSON.stringify(wrong));
  const bad = certify("runtime", "--samples", join(dir, "samples"));
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /FAIL runtime\/intro\.baked\.json: .*light key/);
  assert.equal(certify("runtime").status, 2);
  assert.equal(certify("compiler", "--cmd", "no placeholder").status, 2);
});

test("the v0.1 suite through certify", () => {
  const out = execFileSync("npx", ["tsx", "conformance/certify.ts", "compiler", "--suite", "0.1", "--cmd", "npx tsx packages/cli/src/bin.ts compile --result {file}"], { cwd: root, encoding: "utf-8" });
  assert.match(out, /19 of 19 fixtures passed\.\nResult: passes Kinema 0\.1 compiler conformance\./);
});
