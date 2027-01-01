import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { compile, irSchema, validateSchema, PRESETS, OBJECT_PRESETS, DEFAULTS } from "../src/index.js";
import type { IR } from "../src/index.js";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const ajv = new (Ajv2020 as any)({ allErrors: true, strictTypes: false });
const ajvValidate = ajv.compile(JSON.parse(read("spec/ir.schema.json")));

const HEAD = 'scene "t"\nanchor a at 0 2 8\nanchor c at 0 1 0\nanchor b at 3 2 4\ncamera at a\n';
const LOOK_B = 'scene "s"\nanchor a at 0 2 8\nanchor b at 0 1 0\ncamera at a\ncamera look at b\n';
const LOOK = `${HEAD}camera look at c\n`;
/** The camera lane of a script's first scene. */
const cam = (res: { ir?: IR }) => res.ir!.scenes[0].camera;
const codes = (src: string) => compile(src).diagnostics.map(d => [d.code, d.line]);
const names = (src: string) => compile(src).diagnostics.map(d => d.code);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test("canonical fixture compiles to gallery.expected.json, deterministically", () => {
  const src = read("conformance/gallery.kinema");
  const res = compile(src);
  assert.deepEqual(res.diagnostics, []);
  assert.deepEqual(res.ir, JSON.parse(read("conformance/gallery.expected.json")));
  assert.equal(JSON.stringify(compile(src)), JSON.stringify(res));
});

test("every example compiles cleanly, validates, and is contiguous", () => {
  for (const f of readdirSync(new URL("examples/", root)).filter(f => f.endsWith(".kinema"))) {
    const res = compile(read(`examples/${f}`));
    assert.deepEqual(res.diagnostics, [], f);
    assert.ok(ajvValidate(res.ir), `${f}: ${ajv.errorsText(ajvValidate.errors)}`);
    const moves = cam(res).moves;
    assert.equal(moves[0].start, 0);
    moves.forEach((m, i) => { if (i) assert.equal(m.start, moves[i - 1].end, `${f} ${m.id}`); });
    assert.equal(res.ir!.duration, moves[moves.length - 1].end);
  }
});

test("absolute move duration comes from distance and preset rate", () => {
  // presets.md worked example: (0,2,8) → altar (0,1.5,-3) at 1 m/s.
  const res = compile('scene "t"\nanchor a at 0 2 8\nanchor altar at 0 1.5 -3\ncamera at a\nfly to altar medium\nrise to a fast linear');
  const [m1, m2] = cam(res).moves as any[];
  near(m1.duration, Math.sqrt(121.25));
  assert.deepEqual([m1.speed, m1.rate, m1.unit], ["medium", 1, "m/s"]);
  near(m2.duration, Math.sqrt(121.25) / 2);
});

test("resolver tracks position through orbit and push", () => {
  // Canonical example: orbit 60° at radius 8, push to 60% of the distance, rise to (0,5,0).
  const res = compile(read("examples/gallery.kinema"));
  near(cam(res).moves[2].duration, Math.hypot(4.8, 3.4));
  // A quarter orbit takes the camera from +Z to +X of the pivot (counter-clockwise from above).
  assert.deepEqual(codes(`${LOOK}anchor east at 8 2 0\norbit around c slowly for 9s\nfly to east fast`), [["K006", 9]]);
});

test("start look-at is the last one declared before the first move", () => {
  assert.equal(cam(compile(`${HEAD}hold for 1s`)).start.lookAt, undefined);
  assert.equal(cam(compile(`${HEAD}keep c centered\ncamera look at b\nhold for 1s`)).start.lookAt, "b");
  // After the first move a look-at statement is an error, not a silent re-aim.
  assert.deepEqual(codes(`${HEAD}keep c centered\nhold for 1s\nkeep a centered`), [["K014", 8]]);
  assert.deepEqual(codes(`${HEAD}hold for 1s\ncamera look at c`), [["K014", 7]]);
});

test("every diagnostic code is reachable", () => {
  const cases: Record<string, [string, number][]> = {
    K001: [[`${HEAD}camera look at nope\nhold for 1s`, 6], [`${HEAD}fly to nope fast`, 6], [`${HEAD}fly to b look at nope fast`, 6], [`${HEAD}cut to a look at zip`, 6],
           [`${LOOK}orbit around zap slowly for 1s`, 7], ['scene "t"\ncamera at nope\nhold for 1s', 2]],
    K002: [[`${HEAD}no cuts\ncut to b`, 7], [`${HEAD}cut to b\nhold for 1s\nno cuts`, 6]],
    K003: [['scene "t"\nanchor a at 0 0 0\nhold for 1s', 1]],
    K004: [[`${HEAD}orbit around c slowly for 2s\nkeep c centered`, 6]],
    K005: [[`${HEAD}camera look at a\npush in fast for 1s`, 7], [`${LOOK}fly to c for 1s\npull out fast for 1s`, 8]],
    K006: [[`${HEAD}hold for 0s`, 6], [`${LOOK}pan left fast for -2s`, 7], [`${HEAD}fly to a medium`, 6]],
    K007: [[`${HEAD}fly to b fast for 3s`, 6]],
    K008: [[`${HEAD}dolly in fast for 2s`, 6]],
    K009: [[`${HEAD}push in fast`, 6]],
    K010: [[`${HEAD}cut to b for 2s`, 6], [`${HEAD}cut to b fast`, 6]],
    K011: [[`${HEAD}anchor a at 1 1 1\nhold for 1s`, 6]],
    K012: [[`${HEAD}fly to b`, 6]],
    K013: [["anchor a at 0 0 0\ncamera at a\nhold for 1s", 1], ["", 1]],
    K014: [[`${HEAD}hold for 1`, 6], [HEAD, 1]],
    K015: [[`${HEAD}dim key to 40% for 2s`, 6]],
    K016: [[`${LOOK}pan left slowly for 2s\nmeanwhile tilt up slowly for 1s`, 8]],
    K017: [[`${HEAD}meanwhile zoom in slowly for 1s`, 6]],
    K018: [[`${HEAD}light key\nsound key\nhold for 1s`, 7]],
    K019: [[`${HEAD}object door\nmove door to b slowly`, 7]],
    K020: [['scene "t"\ntransition cut\nanchor a at 0 0 0\ncamera at a\nhold for 1s', 2]],
    K021: [[`${HEAD}hold for 1s\n${HEAD}hold for 1s`, 7]],
    K022: [[`${HEAD}anchor sky at 0 9 0\nfall to sky`, 7]],
  };
  for (const [code, list] of Object.entries(cases)) {
    for (const [src, line] of list) {
      const res = compile(src);
      assert.deepEqual(res.diagnostics.map(d => [d.code, d.line]), [[code, line]], `${code}: ${src}`);
      assert.equal(res.ok, false);
      assert.equal(res.ir, undefined);
      const d = res.diagnostics[0];
      assert.ok(d.severity === "error" && d.column >= 1 && d.message.length > 0 && (d.suggestedFix ?? "").length > 0, code);
    }
  }
});

test("warnings clamp and still compile", () => {
  const w1 = compile(`${HEAD}camera fov 150\nhold for 1s`);
  assert.deepEqual(w1.diagnostics.map(d => [d.code, d.severity, d.line]), [["W001", "warning", 6]]);
  assert.equal(w1.ok, true);
  assert.equal(cam(w1).fov, 120);
  assert.equal(cam(compile(`${HEAD}camera fov 5\nhold for 1s`)).fov, 10);
  // Overshoot: 120% of the distance would pass through the target; the camera stops 0.1 m short.
  const w2 = compile(`${LOOK}push in fast for 6s\nfly to c medium`);
  assert.deepEqual(w2.diagnostics.map(d => [d.code, d.line]), [["W002", 7]]);
  near(cam(w2).moves[1].duration, 0.1);
  // Start closer than 0.1 m.
  assert.deepEqual(codes('scene "t"\nanchor a at 0 0 0.05\nanchor c at 0 0 0\ncamera at a\nkeep c centered\npull out slowly for 1s'), [["W002", 6]]);
});

test("never throws on arbitrary input", () => {
  for (const junk of ["", "\n\n", '"', "scene", "# only a comment", "anchor", 'scene "x"\ncamera at', "\u0000\u2603 ~~~", "cut cut cut", "-", "1s 2s 3s"]) {
    const res = compile(junk);
    assert.equal(res.ok, false, JSON.stringify(junk));
    assert.ok(res.diagnostics.length > 0);
  }
});

// ---- subjects, the timeline and scenes --------------------------------------

test("meanwhile starts with the lead and does not move the cursor", () => {
  const r = compile(`${LOOK_B}light key\npush in slowly for 4s\nmeanwhile dim key to 0% for 1s\nmeanwhile zoom in slowly for 6s\nhold for 1s\n`);
  assert.deepEqual(r.diagnostics, []);
  const sc = r.ir!.scenes[0];
  assert.deepEqual(sc.camera.moves.map(m => [m.type, m.start, m.end]), [["push_in", 0, 4], ["zoom", 0, 6], ["hold", 4, 5]]);
  assert.deepEqual([sc.lights!.key.actions[0].start, sc.lights!.key.actions[0].end], [0, 1]);
  // The zoom outlasts the cursor, so it sets the scene's length.
  assert.equal(sc.duration, 6);
  assert.equal(r.ir!.duration, 6);
});

test("K016 tells the author how long to wait", () => {
  const r = compile(`${LOOK_B}light key\npush in slowly for 1s\nmeanwhile dim key to 0% for 3s\nbrighten key to 100% for 1s\n`);
  assert.deepEqual(r.diagnostics.map(d => d.code), ["K016"]);
  assert.match(r.diagnostics[0].suggestedFix!, /hold for 2s/);
  // Starting exactly when the earlier action ends is allowed.
  assert.deepEqual(names(`${LOOK_B}light key\npush in slowly for 1s\nmeanwhile dim key to 0% for 3s\nhold for 2s\nbrighten key to 100% for 1s\n`), []);
});

test("each channel continues from the state the previous action left", () => {
  const r = compile(`${LOOK_B}anchor c at 4 1 0\nobject lid at b\nlight key at 20%\nsound hum\nmove lid to c slowly\nmove lid to b fast\nbrighten key to 80% for 1s\ndim key to 10% for 1s\nfade hum to 40% for 1s\nfade hum to 0% for 1s\n`);
  assert.deepEqual(r.diagnostics, []);
  const sc = r.ir!.scenes[0];
  assert.deepEqual(sc.objects!.lid.actions.map(a => a.duration), [8, 2]);
  assert.deepEqual(sc.lights!.key.actions.map(a => [a.from, a.to]), [[20, 80], [80, 10]]);
  assert.deepEqual(sc.sounds!.hum.actions.map(a => (a as any).from), [100, 40]);
  assert.equal(sc.lights!.key.level, 20);
});

test("scenes are independent and laid end to end", () => {
  const one = `scene "one"\nanchor a at 0 2 8\ncamera at a\nhold for 2s\n`;
  const r = compile(`${one}scene "two"\ntransition fade for 0.5s\nanchor z at 1 1 1\ncamera at z\nhold for 3s\n`);
  assert.deepEqual(r.diagnostics, []);
  assert.deepEqual(r.ir!.scenes.map(s => [s.name, s.start, s.end, s.transition.type]), [["one", 0, 2, "cut"], ["two", 2, 5, "fade"]]);
  assert.deepEqual(Object.keys(r.ir!.scenes[1].anchors), ["z"]);
  // Anchors do not carry over.
  assert.deepEqual(names(`${one}scene "two"\ncamera at a\nhold for 1s\n`), ["K001"]);
});

// ---- the spec documents and the compiler must agree -----------------------

test("spec consistency: embedded schema is spec/ir.schema.json", () => {
  assert.deepEqual(irSchema, JSON.parse(read("spec/ir.schema.json")));
});

test("spec consistency: built-in schema validator agrees with Ajv", () => {
  const good = JSON.parse(read("conformance/all-statements.expected.json"));
  const mutate = (fn: (c: any) => void) => { const c = structuredClone(good); fn(c); return c; };
  const docs = [
    good,
    JSON.parse(read("conformance/gallery.expected.json")),
    mutate(c => { c.spec = "0.2.0"; }), mutate(c => { c.extra = 1; }), mutate(c => { delete c.scenes[0].name; }),
    mutate(c => { c.scenes[0].camera.fov = 5; }), mutate(c => { c.scenes = []; }),
    mutate(c => { c.scenes[0].camera.moves[0].ease = "smoothstep"; }), mutate(c => { c.scenes[0].camera.moves[1].rate = 0; }),
    mutate(c => { c.scenes[0].camera.moves[1].unit = "deg/s"; }), mutate(c => { delete c.scenes[0].camera.moves[1].speed; }),
    mutate(c => { c.scenes[0].camera.moves.find((m: any) => m.type === "cut").duration = 1; }),
    mutate(c => { c.scenes[0].camera.moves.find((m: any) => m.type === "pan").direction = "up"; }),
    mutate(c => { c.scenes[0].camera.moves[2].id = "x3"; }), mutate(c => { c.scenes[0].camera.moves[2].type = "dolly"; }),
    mutate(c => { c.scenes[0].anchors.subject = [0, 1]; }), mutate(c => { c.scenes[0].anchors = {}; }),
    mutate(c => { c.scenes[0].constraints = { noCuts: "yes" }; }), mutate(c => { c.scenes[0].camera.start.lookAt = 3; }),
    mutate(c => { c.duration = -1; }),
    mutate(c => { c.scenes[0].camera.moves = []; }), mutate(c => { c.scenes[0].extra = 1; }),
  ];
  docs.forEach((doc, i) => {
    const mine = validateSchema(irSchema, doc);
    assert.equal(mine.length === 0, ajvValidate(doc), `document ${i}: ${mine.join("; ")}`);
  });
  assert.equal(validateSchema(irSchema, good).length, 0);
});

test("spec consistency: presets.md rates and defaults match the compiler", () => {
  const presets = read("spec/presets.md");
  const rows = new Map([...presets.matchAll(/^\| ([a-z /()]+?) \| ([\d.]+) \| ([\d.]+) \| ([\d.]+) \|/gm)].map(m => [m[1], m.slice(2, 5).map(Number)]));
  const row: Record<string, string> = { push_pull: "push / pull", fly: "fly / rise / descend" };
  const all = [
    ...Object.entries(PRESETS).map(([name, p]) => [row[name] ?? name, p] as const),
    ...Object.entries(OBJECT_PRESETS).map(([name, p]) => [`${name} (object)`, p] as const),
  ];
  for (const [name, p] of all) assert.deepEqual(rows.get(name), [p.slowly, p.medium, p.fast], name);
  assert.equal(rows.size, all.length);
  assert.ok(presets.includes(`FOV if \`camera fov\` is omitted: ${DEFAULTS.FOV}.`));
  assert.ok(presets.includes(`FOV: ${DEFAULTS.FOV_MIN}–${DEFAULTS.FOV_MAX} degrees`));
  assert.ok(presets.includes(`before a relative move: ${DEFAULTS.MIN_DISTANCE} m`));
});

test("spec consistency: ease names and units in the schema match the compiler's output", () => {
  const mapped = [...read("spec/presets.md").matchAll(/\| `[a-z ]+` \| `"([a-z-]+)"` \|/g)].map(m => m[1]).sort();
  assert.deepEqual(mapped, [...irSchema.$defs.ease.enum].sort());
  const res = compile(read("conformance/all-statements.kinema"));
  for (const m of cam(res).moves as any[]) {
    const def = irSchema.$defs[m.type].allOf[1].properties;
    if (def.unit) assert.equal(m.unit, def.unit.const, m.id);
  }
});

test("spec consistency: errors.md documents exactly the codes the implementation emits", () => {
  const documented = [...read("spec/errors.md").matchAll(/^### ([KW]\d{3}) /gm)].map(m => m[1]).sort();
  const emitted = new Set<string>();
  for (const f of ["packages/parser/src/parser.ts", "packages/compiler/src/compiler.ts", "packages/compiler/src/camera.ts"]) {
    for (const m of read(f).matchAll(/"([KW]\d{3})"/g)) emitted.add(m[1]);
  }
  assert.deepEqual([...emitted].sort(), documented);
});

test("every expected IR is valid for both the built-in validator and Ajv", () => {
  let n = 0;
  for (const f of readdirSync(new URL("conformance/", root)).filter(x => x.endsWith(".expected.json"))) {
    const doc = JSON.parse(read(`conformance/${f}`));
    assert.equal(ajvValidate(doc), true, `${f}: ${ajv.errorsText(ajvValidate.errors)}`);
    assert.deepEqual(validateSchema(irSchema, doc), [], f);
    n++;
  }
  assert.ok(n >= 10);
});

test("spec consistency: both validators refuse the same broken objects, lights, sounds and transitions", () => {
  const base = () => JSON.parse(read("conformance/showroom.expected.json"));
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
    assert.equal(ajvValidate(d), false);
    assert.notDeepEqual(validateSchema(irSchema, d), []);
  }
});
