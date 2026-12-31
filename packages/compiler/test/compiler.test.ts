import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { compile, irSchema, validateSchema, PRESETS, DEFAULTS } from "../src/index.js";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const ajv = new (Ajv2020 as any)({ allErrors: true, strictTypes: false });
const ajvValidate = ajv.compile(JSON.parse(read("spec/ir.schema.json")));

const HEAD = 'scene "t"\nanchor a at 0 2 8\nanchor c at 0 1 0\nanchor b at 3 2 4\ncamera at a\n';
const LOOK = `${HEAD}camera look at c\n`;
const codes = (src: string) => compile(src).diagnostics.map(d => [d.code, d.line]);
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
    const moves = res.ir!.camera.moves;
    assert.equal(moves[0].start, 0);
    moves.forEach((m, i) => { if (i) assert.equal(m.start, moves[i - 1].end, `${f} ${m.id}`); });
    assert.equal(res.ir!.duration, moves[moves.length - 1].end);
  }
});

test("absolute move duration comes from distance and preset rate", () => {
  // presets.md worked example: (0,2,8) → altar (0,1.5,-3) at 1 m/s.
  const { ir } = compile('scene "t"\nanchor a at 0 2 8\nanchor altar at 0 1.5 -3\ncamera at a\nfly to altar medium\nrise to a fast linear');
  const [m1, m2] = ir!.camera.moves as any[];
  near(m1.duration, Math.sqrt(121.25));
  assert.deepEqual([m1.speed, m1.rate, m1.unit], ["medium", 1, "m/s"]);
  near(m2.duration, Math.sqrt(121.25) / 2);
});

test("resolver tracks position through orbit and push", () => {
  // Canonical example: orbit 60° at radius 8, push to 60% of the distance, rise to (0,5,0).
  const { ir } = compile(read("examples/gallery.kinema"));
  near(ir!.camera.moves[2].duration, Math.hypot(4.8, 3.4));
  // A quarter orbit takes the camera from +Z to +X of the pivot (counter-clockwise from above).
  assert.deepEqual(codes(`${LOOK}anchor east at 8 2 0\norbit around c slowly for 9s\nfly to east fast`), [["K006", 9]]);
});

test("start look-at is the last one declared before the first move", () => {
  assert.equal(compile(`${HEAD}hold for 1s`).ir!.camera.start.lookAt, undefined);
  assert.equal(compile(`${HEAD}keep c centered\ncamera look at b\nhold for 1s`).ir!.camera.start.lookAt, "b");
  // After the first move a look-at statement is an error, not a silent re-aim.
  assert.deepEqual(codes(`${HEAD}keep c centered\nhold for 1s\nkeep a centered`), [["K014", 8]]);
  assert.deepEqual(codes(`${HEAD}hold for 1s\ncamera look at c`), [["K014", 7]]);
});

test("every diagnostic code is reachable", () => {
  const cases: Record<string, [string, number][]> = {
    K001: [[`${HEAD}camera look at nope\nhold for 1s`, 6], [`${HEAD}fly to nope fast`, 6], [`${HEAD}cut to a look at zip`, 6],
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
    K013: [["anchor a at 0 0 0\ncamera at a\nhold for 1s", 1], [`${HEAD}scene "again"\nhold for 1s`, 1]],
    K014: [[`${HEAD}hold for 1`, 6], [HEAD, 1]],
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
  assert.equal(w1.ir!.camera.fov, 120);
  assert.equal(compile(`${HEAD}camera fov 5\nhold for 1s`).ir!.camera.fov, 10);
  // Overshoot: 120% of the distance would pass through the target; the camera stops 0.1 m short.
  const w2 = compile(`${LOOK}push in fast for 6s\nfly to c medium`);
  assert.deepEqual(w2.diagnostics.map(d => [d.code, d.line]), [["W002", 7]]);
  near(w2.ir!.camera.moves[1].duration, 0.1);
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
    mutate(c => { c.spec = "0.2.0"; }), mutate(c => { c.extra = 1; }), mutate(c => { delete c.scene; }),
    mutate(c => { c.camera.fov = 5; }), mutate(c => { c.camera.moves = []; }),
    mutate(c => { c.camera.moves[0].ease = "smoothstep"; }), mutate(c => { c.camera.moves[1].rate = 0; }),
    mutate(c => { c.camera.moves[1].unit = "deg/s"; }), mutate(c => { delete c.camera.moves[1].speed; }),
    mutate(c => { c.camera.moves.find((m: any) => m.type === "cut").duration = 1; }),
    mutate(c => { c.camera.moves.find((m: any) => m.type === "pan").direction = "up"; }),
    mutate(c => { c.camera.moves[2].id = "x3"; }), mutate(c => { c.camera.moves[2].type = "dolly"; }),
    mutate(c => { c.anchors.subject = [0, 1]; }), mutate(c => { c.anchors = {}; }),
    mutate(c => { c.constraints = { noCuts: "yes" }; }), mutate(c => { c.camera.start.lookAt = 3; }),
    mutate(c => { c.duration = -1; }),
  ];
  docs.forEach((doc, i) => {
    const mine = validateSchema(irSchema, doc);
    assert.equal(mine.length === 0, ajvValidate(doc), `document ${i}: ${mine.join("; ")}`);
  });
  assert.equal(validateSchema(irSchema, good).length, 0);
});

test("spec consistency: presets.md and SPEC.md rates and defaults match the compiler", () => {
  const rows = (text: string) => {
    const out: Record<string, number[]> = {};
    for (const line of text.split("\n")) {
      const c = line.split("|").map(x => x.trim());
      if (c.length < 5 || !/^(push|orbit|pan|tilt|zoom|fly)/.test(c[1])) continue;
      out[c[1].split(/[\s/]/)[0]] ??= c.slice(2, 5).map(x => (x.includes("%") ? parseFloat(x) / 100 : parseFloat(x)));
    }
    return out;
  };
  const key: Record<string, string> = { push_pull: "push", orbit: "orbit", pan: "pan", tilt: "tilt", zoom: "zoom", fly: "fly" };
  for (const doc of ["spec/presets.md", "spec/SPEC.md"]) {
    const table = rows(read(doc));
    // PRESETS also holds the Kinema 1.0 rows, which spec/v1.0/presets.md documents.
    for (const [name, doc] of Object.entries(key)) {
      const p = PRESETS[name as keyof typeof PRESETS];
      [p.slowly, p.medium, p.fast].forEach((v, i) => near(v, table[doc][i]));
    }
  }
  const presets = read("spec/presets.md");
  assert.ok(presets.includes(`Default FOV if \`camera fov\` is omitted: ${DEFAULTS.FOV}.`));
  assert.ok(presets.includes(`FOV range: ${DEFAULTS.FOV_MIN}–${DEFAULTS.FOV_MAX} degrees`));
  assert.ok(presets.includes(`${DEFAULTS.MIN_DISTANCE} m`));
});

test("spec consistency: ease names and units in the schema match the compiler's output", () => {
  const mapped = [...read("spec/presets.md").matchAll(/\| `[a-z ]+` \| `"([a-z-]+)"` \|/g)].map(m => m[1]).sort();
  assert.deepEqual(mapped, [...irSchema.$defs.ease.enum].sort());
  const { ir } = compile(read("conformance/all-statements.kinema"));
  for (const m of ir!.camera.moves as any[]) {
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
  // camera.ts also resolves the Kinema 1.0 camera moves; their codes are documented in spec/v1.0/errors.md.
  const later = new Set([...read("spec/v1.0/errors.md").matchAll(/^### ([KW]\d{3}) /gm)].map(m => m[1]).filter(c => !documented.includes(c)));
  assert.deepEqual([...emitted].filter(c => !later.has(c)).sort(), documented);
});
