import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import { compile, compileV1, irSchemaV1, validateSchema, PRESETS_V1 } from "../src/index.js";
import { parse, parseV1 } from "@kinema/parser";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const HEAD = `scene "s"\nanchor a at 0 2 8\nanchor b at 0 1 0\ncamera at a\ncamera look at b\n`;
const codes = (src: string) => compileV1(src).diagnostics.map(d => d.code);

test("v1: the embedded schema is identical to spec/v1.0/ir.schema.json", () => {
  assert.deepEqual(irSchemaV1, JSON.parse(read("spec/v1.0/ir.schema.json")));
});

test("v1: every fixture's IR is valid for both the built-in validator and Ajv", () => {
  const ajv = new (Ajv2020 as any)({ allErrors: true, strictTypes: false });
  const validate = ajv.compile(irSchemaV1);
  let n = 0;
  for (const f of readdirSync(join(root, "conformance/v1.0")).filter(x => x.endsWith(".expected.json"))) {
    const ir = JSON.parse(read(`conformance/v1.0/${f}`));
    assert.equal(validate(ir), true, `${f}: ${JSON.stringify(validate.errors)}`);
    assert.deepEqual(validateSchema(irSchemaV1, ir), [], f);
    n++;
  }
  assert.ok(n >= 4);
});

test("v1: the two validators agree on invalid documents", () => {
  const ajv = new (Ajv2020 as any)({ allErrors: true, strictTypes: false });
  const validate = ajv.compile(irSchemaV1);
  const base = () => JSON.parse(read("conformance/v1.0/showroom.expected.json"));
  const mutations: ((d: any) => void)[] = [
    d => { d.spec = "0.1.0"; },
    d => { d.scenes[0].lights.key.actions[0].to = 500; },
    d => { d.scenes[0].sounds.theme.actions[0].duration = 1; },
    d => { d.scenes[0].objects.door.actions[0].unit = "deg/s"; },
    d => { d.scenes[1].transition = { type: "fade", duration: 0 }; },
    d => { d.scenes[0].objects.door.actions[0].id = "x1"; },
    d => { delete d.scenes[0].camera; },
  ];
  for (const m of mutations) {
    const d = base(); m(d);
    assert.equal(validate(d), false);
    assert.notDeepEqual(validateSchema(irSchemaV1, d), []);
  }
});

test("v1: errors.md documents exactly the new codes the v1 compiler emits", () => {
  const documented = [...read("spec/v1.0/errors.md").matchAll(/^### ([KW]\d{3}) /gm)].map(m => m[1]).sort();
  const old = new Set([...read("spec/errors.md").matchAll(/^### ([KW]\d{3}) /gm)].map(m => m[1]));
  const emitted = new Set<string>();
  for (const f of ["packages/compiler/src/compiler-v1.ts", "packages/compiler/src/camera.ts"]) {
    for (const m of read(f).matchAll(/"([KW]\d{3})"/g)) if (!old.has(m[1])) emitted.add(m[1]);
  }
  assert.deepEqual([...emitted].sort(), documented.filter(c => !old.has(c)));
  assert.ok(emitted.size === 10);
});

test("v1: preset rates match spec/v1.0/presets.md", () => {
  const rows = new Map([...read("spec/v1.0/presets.md").matchAll(/^\| ([a-z /()]+?) \| ([\d.]+) \| ([\d.]+) \| ([\d.]+) \|/gm)].map(m => [m[1], m.slice(2, 5).map(Number)]));
  assert.deepEqual(rows.get("move (object)"), Object.values(PRESETS_V1.move));
  assert.deepEqual(rows.get("spin (object)"), Object.values(PRESETS_V1.spin));
});

test("v1: the v0.1 parser and compiler are unaffected by the new keywords", () => {
  const src = `scene "s"\nanchor light at 0 2 8\nanchor move at 0 1 0\ncamera at light\ncamera look at move\nfly to move for 2s\n`;
  assert.equal(compile(src).ok, true);
  assert.equal(parse("dim key to 40% for 2s\n").diagnostics[0].code, "K008");
  // In v1.0 the same names are reserved.
  assert.equal(compileV1(src).ok, false);
  assert.equal(parseV1("dim key to 40% for 2s\n").diagnostics.length, 0);
});

test("v1: meanwhile starts with the lead and does not move the cursor", () => {
  const r = compileV1(`${HEAD}light key\npush in slowly for 4s\nmeanwhile dim key to 0% for 1s\nmeanwhile zoom in slowly for 6s\nhold for 1s\n`);
  assert.deepEqual(r.diagnostics, []);
  const sc = r.ir!.scenes[0];
  assert.deepEqual(sc.camera.moves.map(m => [m.type, m.start, m.end]), [["push_in", 0, 4], ["zoom", 0, 6], ["hold", 4, 5]]);
  assert.deepEqual([sc.lights!.key.actions[0].start, sc.lights!.key.actions[0].end], [0, 1]);
  // The zoom outlasts the cursor, so it sets the scene's length.
  assert.equal(sc.duration, 6);
  assert.equal(r.ir!.duration, 6);
});

test("v1: K016 tells the author how long to wait", () => {
  const r = compileV1(`${HEAD}light key\npush in slowly for 1s\nmeanwhile dim key to 0% for 3s\nbrighten key to 100% for 1s\n`);
  assert.deepEqual(r.diagnostics.map(d => d.code), ["K016"]);
  assert.match(r.diagnostics[0].suggestedFix!, /hold for 2s/);
  // Starting exactly when the earlier action ends is allowed.
  assert.deepEqual(codes(`${HEAD}light key\npush in slowly for 1s\nmeanwhile dim key to 0% for 3s\nhold for 2s\nbrighten key to 100% for 1s\n`), []);
});

test("v1: each channel continues from the state the previous action left", () => {
  const r = compileV1(`${HEAD}anchor c at 4 1 0\nobject lid at b\nlight key at 20%\nsound hum\nmove lid to c slowly\nmove lid to b fast\nbrighten key to 80% for 1s\ndim key to 10% for 1s\nfade hum to 40% for 1s\nfade hum to 0% for 1s\n`);
  assert.deepEqual(r.diagnostics, []);
  const sc = r.ir!.scenes[0];
  assert.deepEqual(sc.objects!.lid.actions.map(a => a.duration), [8, 2]);
  assert.deepEqual(sc.lights!.key.actions.map(a => [a.from, a.to]), [[20, 80], [80, 10]]);
  assert.deepEqual(sc.sounds!.hum.actions.map(a => (a as any).from), [100, 40]);
  assert.equal(sc.lights!.key.level, 20);
});

test("v1: scenes are independent and laid end to end", () => {
  const one = `scene "one"\nanchor a at 0 2 8\ncamera at a\nhold for 2s\n`;
  const r = compileV1(`${one}scene "two"\ntransition fade for 0.5s\nanchor z at 1 1 1\ncamera at z\nhold for 3s\n`);
  assert.deepEqual(r.diagnostics, []);
  assert.deepEqual(r.ir!.scenes.map(s => [s.name, s.start, s.end, s.transition.type]), [["one", 0, 2, "cut"], ["two", 2, 5, "fade"]]);
  assert.deepEqual(Object.keys(r.ir!.scenes[1].anchors), ["z"]);
  // Anchors do not carry over.
  assert.deepEqual(codes(`${one}scene "two"\ncamera at a\nhold for 1s\n`), ["K001"]);
});

test("v1: compiling is deterministic", () => {
  const src = read("conformance/v1.0/showroom.kinema");
  assert.equal(JSON.stringify(compileV1(src)), JSON.stringify(compileV1(src)));
});
