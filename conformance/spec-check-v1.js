#!/usr/bin/env node
// Consistency gate for the DRAFT v1.0 specification in spec/v1.0/.
// Like spec-check.js, it uses no Kinema parser or compiler: it reads the spec files directly.
//
//   1. grammar.ebnf is well formed.
//   2. It accepts the v1.0 examples, rejects known-invalid lines, and accepts every statement of every
//      valid v0.1 script (the compatibility promise of SPEC.md §2).
//   3. ir.schema.json is a valid schema; the expected IR examples validate against it and satisfy the
//      timeline rules of SPEC.md §7; a v0.1 IR converted per §11.3 validates.
//   4. Every code SPEC.md mentions is documented, and preset tables agree with v0.1 for the camera.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { parseEbnf, collectRefs, tokenizeLine, makeMatcher } from './lib/ebnf.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const failures = [];
let passed = 0;
const check = (ok, label) => { if (ok) passed++; else failures.push(label); };

// ---------------------------------------------------------------- 1. grammar
const rules = parseEbnf(read('spec/v1.0/grammar.ebnf'));
const refs = new Set();
for (const body of rules.values()) collectRefs(body, refs);
for (const r of refs) check(rules.has(r), `grammar: nonterminal "${r}" is used but never defined`);
const accepts = makeMatcher(rules);
const v01Accepts = makeMatcher(parseEbnf(read('spec/grammar.ebnf')));
const acceptsLine = (matcher, line) => { const t = tokenizeLine(line); return t !== null && (t.length === 0 || matcher('statement', t)); };

// ------------------------------------------------------ 2. sources vs grammar
const linesOf = (p) => read(p).split(/\r?\n/).map((text, i) => ({ text, n: i + 1 }));
const examples = readdirSync(join(root, 'spec/v1.0/examples')).filter((f) => f.endsWith('.kinema')).map((f) => `spec/v1.0/examples/${f}`);
check(examples.length >= 2, 'spec/v1.0/examples has example scripts');
const used = new Set();
for (const f of examples) {
  for (const { text, n } of linesOf(f)) {
    check(acceptsLine(accepts, text), `${f}:${n} is not accepted by the v1.0 grammar: ${text}`);
    const first = text.trim().split(/\s+/);
    used.add(first[0]);
    if (first[0] === 'meanwhile') { used.add(first[1]); used.add(`meanwhile ${first[1]}`); }
  }
}
// The examples must exercise every new statement.
for (const verb of ['object', 'light', 'sound', 'transition', 'cue', 'wait', 'move', 'spin', 'hide', 'dim', 'brighten', 'play', 'stop', 'fade', 'meanwhile zoom',
  'fall', 'slide', 'shake', 'bounce', 'wobble', 'meanwhile drop', 'meanwhile grow', 'meanwhile shrink', 'meanwhile shake']) {
  check(used.has(verb), `no v1.0 example uses "${verb}"`);
}

const valid = ['fall to floor', 'fall to floor for 2s', 'drop ball to floor', 'meanwhile drop ball to floor for 1.5s', 'slide left slowly for 2s ease in', 'shake fast for 0.5s',
  'bounce ball for 2s', 'wobble ball for 1s', 'grow ball to 200% for 1s', 'shrink ball to 50% for 1s linear', 'show cover', 'transition cut', 'object door', 'light key at 0%', 'meanwhile cut to door', 'move door to open for 2.5s ease out', 'meanwhile hide cover'];
const invalid = [
  'fall to floor slowly', 'fall floor', 'drop ball to floor fast', 'drop to floor', 'slide up slowly for 1s', 'slide left for 1s', 'shake for 1s', 'shake slowly',
  'bounce ball', 'bounce ball slowly for 1s', 'wobble for 1s', 'grow ball to 200 for 1s', 'grow ball for 1s', 'shrink ball to 50%', 'fall to floor ease in', 'anchor drop at 0 0 0', 'object shake',
  'meanwhile hold for 1s', 'meanwhile cue x', 'meanwhile wait for x', 'dim key to 40 for 2s', 'dim key for 2s', 'brighten key to 40%',
  'fade theme to 0%', 'play', 'spin door for 2s', 'move door open slowly', 'transition fade', 'transition wipe for 1s', 'object', 'light key at 40',
  'sound theme at 40% 2', 'wait click', 'cue', 'anchor move at 0 0 0', 'object light', 'meanwhile meanwhile play x', 'meanwhile scene "x"', 'hold for 40%',
];
for (const l of valid) check(acceptsLine(accepts, l), `valid line rejected: ${l}`);
for (const l of invalid) check(!acceptsLine(accepts, l), `invalid line accepted: ${l}`);

// Compatibility: every statement of every v0.1 script that is valid in v0.1 is valid in v1.0.
let compat = 0;
for (const dir of ['examples', 'conformance']) {
  for (const f of readdirSync(join(root, dir)).filter((x) => x.endsWith('.kinema')).sort()) {
    for (const { text, n } of linesOf(`${dir}/${f}`)) {
      if (!acceptsLine(v01Accepts, text)) continue;
      compat++;
      check(acceptsLine(accepts, text), `${dir}/${f}:${n} is valid in v0.1 but not in v1.0: ${text}`);
    }
  }
}
check(compat > 200, 'compatibility check covered the v0.1 corpus');
// And the v0.1 grammar rejects the new statements, so the examples really test new syntax.
check(!acceptsLine(v01Accepts, 'meanwhile play theme') && !acceptsLine(v01Accepts, 'light key'), 'new statements are new');

// ----------------------------------------------------------------- 3. schema
const ajv = new Ajv2020({ allErrors: true, strictTypes: false });
const validate = ajv.compile(JSON.parse(read('spec/v1.0/ir.schema.json')));
const r6 = (x) => Math.round(x * 1e6) / 1e6;

function invariants(ir, label) {
  let t = 0;
  for (const scene of ir.scenes) {
    check(scene.start === r6(t) && r6(scene.end - scene.start) === scene.duration, `${label}: scene "${scene.name}" start/end/duration`);
    t = scene.end;
    const lanes = [scene.camera.moves, ...['objects', 'lights', 'sounds'].flatMap((k) => Object.values(scene[k] ?? {}).map((s) => s.actions))];
    const ids = lanes.flat().map((a) => a.id);
    check(new Set(ids).size === ids.length, `${label}: action ids unique in scene "${scene.name}"`);
    let latest = 0;
    for (const a of lanes.flat()) {
      check(Math.abs(a.end - a.start - a.duration) < 1.5e-6, `${label}: ${a.id} end - start = duration`);
      check(a.end <= scene.duration + 1e-9, `${label}: ${a.id} ends inside its scene`);
      latest = Math.max(latest, a.end);
    }
    check(Math.abs(latest - scene.duration) < 1e-9, `${label}: scene "${scene.name}" duration is the latest action end`);
    const names = new Set(Object.keys(scene.anchors));
    for (const m of scene.camera.moves) for (const k of ['around', 'target', 'lookAt']) if (m[k]) check(names.has(m[k]), `${label}: ${m.id} names a declared anchor`);
    let previous = 0;
    for (const e of scene.events ?? []) {
      check(e.time <= scene.duration && e.time >= previous, `${label}: events lie inside their scene, in order`);
      previous = e.time;
    }
    if (scene.transition.type === 'fade') check(scene !== ir.scenes[0] && scene.transition.duration <= scene.duration, `${label}: fade fits its scene`);
  }
  check(ir.duration === r6(t), `${label}: duration is the sum of scene durations`);
}

for (const dir of ['spec/v1.0/examples', 'conformance/v1.0']) {
  for (const f of readdirSync(join(root, dir)).filter((x) => x.endsWith('.expected.json'))) {
    const ir = JSON.parse(read(`${dir}/${f}`));
    const ok = validate(ir);
    check(ok, `${dir}/${f} does not validate: ${JSON.stringify(validate.errors?.slice(0, 3))}`);
    check(existsSync(join(root, dir, f.replace('.expected.json', '.kinema'))), `${dir}/${f} has a source script`);
    if (ok) invariants(ir, `${dir}/${f}`);
  }
}
// The spec's examples and the conformance copies must not drift apart.
for (const f of ['intro.kinema', 'intro.expected.json', 'showroom.kinema']) {
  check(read(`spec/v1.0/examples/${f}`) === read(`conformance/v1.0/${f}`), `conformance/v1.0/${f} differs from the spec example`);
}
// Every statement of every v1.0 fixture that has an expected IR is grammatical.
for (const f of readdirSync(join(root, 'conformance/v1.0')).filter((x) => x.endsWith('.expected.json'))) {
  const src = `conformance/v1.0/${f.replace('.expected.json', '.kinema')}`;
  for (const { text, n } of linesOf(src)) check(acceptsLine(accepts, text), `${src}:${n} is not accepted by the v1.0 grammar: ${text}`);
}

// §11.3: a v0.1 IR wrapped as one scene is a valid 1.0.0 document.
for (const f of readdirSync(join(root, 'conformance')).filter((x) => x.endsWith('.expected.json'))) {
  const old = JSON.parse(read(`conformance/${f}`));
  const ir = {
    language: 'kinema', spec: '1.0.0', duration: old.duration,
    scenes: [{ name: old.scene, ...(old.world ? { world: old.world } : {}), start: 0, end: old.duration, duration: old.duration,
      transition: { type: 'cut', duration: 0 }, anchors: old.anchors, camera: old.camera, ...(old.constraints ? { constraints: old.constraints } : {}) }],
  };
  const ok = validate(ir);
  check(ok, `converted conformance/${f} does not validate: ${JSON.stringify(validate.errors?.slice(0, 3))}`);
  if (ok) invariants(ir, `converted ${f}`);
}

// Negative schema cases.
const base = () => JSON.parse(read('spec/v1.0/examples/intro.expected.json'));
const broken = [
  ['spec version', (d) => { d.spec = '0.1.0'; }],
  ['no scenes', (d) => { d.scenes = []; }],
  ['unknown scene field', (d) => { d.scenes[0].extra = 1; }],
  ['level above 400', (d) => { d.scenes[0].lights.key.actions[0].to = 500; }],
  ['volume above 100', (d) => { d.scenes[0].sounds.theme.volume = 120; }],
  ['play with duration', (d) => { d.scenes[0].sounds.theme.actions[0].duration = 1; }],
  ['camera move in a light lane', (d) => { d.scenes[0].lights.key.actions[0] = d.scenes[0].camera.moves[0]; }],
  ['missing transition', (d) => { delete d.scenes[0].transition; }],
];
for (const [name, mutate] of broken) { const d = base(); mutate(d); check(!validate(d), `schema accepts an invalid document: ${name}`); }

// ------------------------------------------------------------ 4. cross-refs
const spec = read('spec/v1.0/SPEC.md'), errors = read('spec/v1.0/errors.md'), oldErrors = read('spec/errors.md');
const documented = new Set([...(errors + oldErrors).matchAll(/^### ([KW]\d{3})/gm)].map((m) => m[1]));
for (const m of spec.matchAll(/\b([KW])(\d{3})(?:–\1(\d{3}))?/g)) {
  for (let i = Number(m[2]); i <= Number(m[3] ?? m[2]); i++) {
    const code = `${m[1]}${String(i).padStart(3, '0')}`;
    check(documented.has(code), `SPEC.md mentions ${code}, which errors.md does not document`);
  }
}
for (const code of ['K015', 'K016', 'K017', 'K018', 'K019', 'K020', 'K021', 'K022', 'W003', 'W004']) {
  check(new RegExp(`\\b${code}\\b`).test(spec), `errors.md defines ${code}, which SPEC.md never references`);
}
const rows = (text) => new Map([...text.matchAll(/^\| ([a-z /()]+?) \| ([\d.]+) \| ([\d.]+) \| ([\d.]+) \|/gm)].map((m) => [m[1], m.slice(2, 5).join(' ')]));
const oldRows = rows(read('spec/presets.md')), newRows = rows(read('spec/v1.0/presets.md'));
for (const [name, values] of oldRows) check(newRows.get(name) === values, `preset "${name}" differs from v0.1`);
check(newRows.has('move (object)') && newRows.has('spin (object)'), 'presets.md has the object rows');
// Reserved words listed in SPEC.md §4 are exactly the new keywords of the grammar.
const keywords = (g) => new Set([...g.matchAll(/"([a-z]{2,})"/g)].map((m) => m[1]));
const added = [...keywords(read('spec/v1.0/grammar.ebnf'))].filter((k) => !keywords(read('spec/grammar.ebnf')).has(k)).sort();
const listed = /reserved and cannot be used as names: `([^`]+)`/.exec(spec)?.[1].split(/\s+/).sort() ?? [];
check(JSON.stringify(added) === JSON.stringify(listed), `SPEC.md §4 reserved words ${JSON.stringify(listed)} != new grammar keywords ${JSON.stringify(added)}`);

if (failures.length) {
  console.error(`spec-check-v1: ${failures.length} failed, ${passed} passed`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log(`spec-check-v1: ${passed} checks passed (draft v1.0 spec, ${examples.length} examples, ${compat} v0.1 statements still valid)`);
