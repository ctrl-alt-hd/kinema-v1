#!/usr/bin/env node
// Consistency gate for the specification in spec/.
//
// It deliberately does NOT use the Kinema parser or compiler: it reads the normative files directly, so
// it can also show that the reference implementation and the specification agree.
//
//   1. grammar.ebnf is well formed.
//   2. It accepts every statement of the examples and of every fixture that compiles, and rejects
//      known-invalid lines.
//   3. ir.schema.json is a valid schema; every expected IR validates against it and satisfies the
//      timeline rules of SPEC.md §7 and §11.
//   4. SPEC.md, errors.md, presets.md, the grammar and the schema agree with each other.
//
// Exit code 0 when everything passes, 1 otherwise.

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
const rules = parseEbnf(read('spec/grammar.ebnf'));
const refs = new Set();
for (const body of rules.values()) collectRefs(body, refs);
for (const r of refs) check(rules.has(r), `grammar: nonterminal "${r}" is used but never defined`);
const accepts = makeMatcher(rules);
for (const r of ['program', 'statement']) check(rules.has(r), `grammar: missing rule "${r}"`);
const acceptsLine = (matcher, line) => { const t = tokenizeLine(line); return t !== null && (t.length === 0 || matcher('statement', t)); };

// ------------------------------------------------------ 2. sources vs grammar
const linesOf = (p) => read(p).split(/\r?\n/).map((text, i) => ({ text, n: i + 1 }));
const examples = readdirSync(join(root, 'spec/examples')).filter((f) => f.endsWith('.kinema')).map((f) => `spec/examples/${f}`);
check(examples.length >= 2, 'spec/examples has example scripts');
const used = new Set();
for (const f of examples) {
  for (const { text, n } of linesOf(f)) {
    check(acceptsLine(accepts, text), `${f}:${n} is not accepted by the grammar: ${text}`);
    const first = text.trim().split(/\s+/);
    used.add(first[0]);
    if (first[0] === 'meanwhile') { used.add(first[1]); used.add(`meanwhile ${first[1]}`); }
  }
}
// The examples must exercise every new statement.
for (const verb of ['object', 'light', 'sound', 'transition', 'cue', 'wait', 'move', 'spin', 'hide', 'dim', 'brighten', 'play', 'stop', 'fade', 'meanwhile zoom',
  'fall', 'slide', 'shake', 'bounce', 'wobble', 'meanwhile drop', 'meanwhile grow', 'meanwhile shrink', 'meanwhile shake']) {
  check(used.has(verb), `no example uses "${verb}"`);
}

const valid = [
  'loop up around center for 6s', 'loop down around center slowly ease in',
  'orbit left around center by 360 degrees for 20s linear', 'orbit up around center slowly for 3s', 'orbit down around center by 45 degrees fast', 'orbit around center by 90 degrees rising 30 degrees slowly ease out', 'orbit right around center lowering 20 degrees medium for 4s',
  'pan left medium for 2s ease in',
  'tilt down fast for 0.5s ease out',
  'zoom out slowly for 3s snap',
  'pull out medium for 2s linear',
  'rise to balcony medium',
  'descend to floor for 2.5s ease',
  'cut to altar',
  'cut to altar look at center',
  'camera look at center',
  'anchor a-1 at -1 0.5 2',
  'fall to floor', 'fall to floor for 2s', 'drop ball to floor', 'meanwhile drop ball to floor for 1.5s', 'slide left slowly for 2s ease in', 'shake fast for 0.5s',
  'bounce ball for 2s', 'wobble ball for 1s', 'grow ball to 200% for 1s', 'shrink ball to 50% for 1s linear', 'show cover', 'transition cut', 'object door', 'light key at 0%', 'meanwhile cut to door', 'move door to open for 2.5s ease out', 'meanwhile hide cover'];
const invalid = [
  'push in fast',                 // K009
  'fly to altar fast for 3s',     // K007
  'fly to altar',                 // K012
  'cut to altar for 2s',          // K010
  'cut to altar fast',            // K010
  'dolly in fast for 2s',         // K008
  'hold for 2',                   // duration needs the s suffix
  'anchor a at 1 2',              // three coordinates required
  'loop around center for 6s', 'loop up around center', 'loop up around center fast for 3s', 'loop left around center fast', 'loop up around center by 90 degrees fast', 'anchor loop at 0 0 0',
  'orbit around center for 6s slowly', 'orbit around center for 6s', 'orbit around center by 90 degrees', 'orbit around center by 90 slowly', 'orbit around center by 90 degrees slowly for 3s', 'orbit up around center rising 10 degrees slowly for 3s',
  'orbit in around center slowly for 3s', 'orbit around center rising 10 degrees by 90 degrees slowly', 'anchor rising at 0 0 0',
  'fall to floor slowly', 'fall floor', 'drop ball to floor fast', 'drop to floor', 'slide up slowly for 1s', 'slide left for 1s', 'shake for 1s', 'shake slowly',
  'bounce ball', 'bounce ball slowly for 1s', 'wobble for 1s', 'grow ball to 200 for 1s', 'grow ball for 1s', 'shrink ball to 50%', 'fall to floor ease in', 'anchor drop at 0 0 0', 'object shake',
  'meanwhile hold for 1s', 'meanwhile cue x', 'meanwhile wait for x', 'dim key to 40 for 2s', 'dim key for 2s', 'brighten key to 40%',
  'fade theme to 0%', 'play', 'spin door for 2s', 'move door open slowly', 'transition fade', 'transition wipe for 1s', 'object', 'light key at 40',
  'sound theme at 40% 2', 'wait click', 'cue', 'anchor move at 0 0 0', 'object light', 'meanwhile meanwhile play x', 'meanwhile scene "x"', 'hold for 40%',
];
for (const l of valid) check(acceptsLine(accepts, l), `valid line rejected: ${l}`);
for (const l of invalid) check(!acceptsLine(accepts, l), `invalid line accepted: ${l}`);

// Every statement of every script that is meant to compile is grammatical.
const dirs = ['examples', 'conformance', 'spec/examples'];
let sources = 0;
for (const dir of dirs) {
  for (const f of readdirSync(join(root, dir)).filter((x) => x.endsWith('.kinema')).sort()) {
    if (dir === 'conformance' && !existsSync(join(root, dir, f.replace('.kinema', '.expected.json')))) continue;
    sources++;
    for (const { text, n } of linesOf(`${dir}/${f}`)) check(acceptsLine(accepts, text), `${dir}/${f}:${n} is not accepted by the grammar: ${text}`);
  }
}
check(existsSync(join(root, 'examples/gallery.kinema')) && existsSync(join(root, 'conformance/gallery.expected.json')), 'the gallery example and fixture exist');

// ----------------------------------------------------------------- 3. schema
const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false });
const schema = JSON.parse(read('spec/ir.schema.json'));
check(schema.$schema === 'https://json-schema.org/draft/2020-12/schema', 'ir.schema.json declares draft 2020-12');
const validate = ajv.compile(schema);
const r6 = (x) => Math.round(x * 1e6) / 1e6;

const presets = read('spec/presets.md');
const presetRates = new Map([...presets.matchAll(/^\| ([a-z /()]+?) \| ([\d.]+) \| ([\d.]+) \| ([\d.]+) \|/gm)].map((m) => [m[1], m.slice(2, 5).map(Number)]));
const presetRow = { push_in: 'push / pull', pull_out: 'push / pull', orbit: 'orbit', loop: 'orbit', pan: 'pan', tilt: 'tilt', zoom: 'zoom', fly_to: 'fly / rise / descend',
  rise_to: 'fly / rise / descend', descend_to: 'fly / rise / descend', slide: 'slide', shake: 'shake' };
const speedIndex = { slowly: 0, medium: 1, fast: 2 };
for (const row of [...Object.values(presetRow), 'move (object)', 'spin (object)']) check(presetRates.has(row), `presets.md has no row "${row}"`);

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
    const named = (name, what) => { if (name !== undefined) check(names.has(name), `${label}: ${what} names a declared anchor`); };
    named(scene.camera.start.position, 'camera.start.position');
    named(scene.camera.start.lookAt, 'camera.start.lookAt');
    for (const [name, o] of Object.entries(scene.objects ?? {})) {
      named(o.at, `object ${name}`);
      for (const a of o.actions) named(a.target, a.id);
    }
    scene.camera.moves.forEach((m, i) => {
      check(m.id === `m${i + 1}`, `${label}: camera move ${i} should have id m${i + 1}, has ${m.id}`);
      for (const k of ['around', 'target', 'lookAt']) named(m[k], m.id);
      if (m.type === 'cut') check(!scene.constraints?.noCuts, `${label}: ${m.id} is a cut in a scene with no cuts`);
      if (m.type === 'orbit') check(m.angle !== undefined || m.rate !== undefined, `${label}: ${m.id} has an angle or a rate`);
      if (['fly_to', 'rise_to', 'descend_to', 'orbit', 'loop'].includes(m.type)) check((m.speed === undefined) === (m.rate === undefined), `${label}: ${m.id} carries speed and rate together`);
      // Every rate is one of the published presets.
      if (m.type === 'loop' && m.rate !== undefined) check(Math.abs(360 / m.rate - m.duration) < 1.5e-6, `${label}: ${m.id} takes 360 / rate seconds`);
      if (m.type === 'orbit' && m.angle !== undefined && m.rate !== undefined) check(Math.abs(m.angle / m.rate - m.duration) < 1.5e-6, `${label}: ${m.id} takes angle / rate seconds`);
      if (m.speed !== undefined && presetRow[m.type]) check((m.rate ?? m.amplitude) === presetRates.get(presetRow[m.type])[speedIndex[m.speed]], `${label}: ${m.id} does not use the "${m.speed}" preset for ${m.type}`);
    });
    let previous = 0;
    for (const e of scene.events ?? []) {
      check(e.time <= scene.duration && e.time >= previous, `${label}: events lie inside their scene, in order`);
      previous = e.time;
    }
    if (scene.transition.type === 'fade') check(scene !== ir.scenes[0] && scene.transition.duration <= scene.duration, `${label}: fade fits its scene`);
  }
  check(ir.duration === r6(t), `${label}: duration is the sum of scene durations`);
}

for (const dir of ['spec/examples', 'conformance']) {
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
  check(read(`spec/examples/${f}`) === read(`conformance/${f}`), `conformance/${f} differs from the spec example`);
}
// Negative schema cases.
const base = () => JSON.parse(read('spec/examples/intro.expected.json'));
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
const spec = read('spec/SPEC.md'), errors = read('spec/errors.md');
const documented = new Set([...errors.matchAll(/^### ([KW]\d{3}) /gm)].map((m) => m[1]));
const mentioned = new Set();
// A range such as "K001–K022" mentions every code inside it.
for (const m of spec.matchAll(/\b([KW])(\d{3})(?:–\1(\d{3}))?/g)) {
  for (let i = Number(m[2]); i <= Number(m[3] ?? m[2]); i++) mentioned.add(`${m[1]}${String(i).padStart(3, '0')}`);
}
for (const code of mentioned) check(documented.has(code), `SPEC.md mentions ${code}, which errors.md does not document`);
for (const code of documented) check(mentioned.has(code), `errors.md documents ${code}, which SPEC.md never mentions`);
const range = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${String(i + 1).padStart(3, '0')}`);
for (const code of [...range('K', 23), ...range('W', 5)]) check(documented.has(code), `errors.md is missing ${code}`);
// Ease names: the same in SPEC.md, presets.md and the schema.
const eases = (text) => JSON.stringify([...text.matchAll(/^\| `[a-z ]+`[^|]* \| `"([a-z-]+)"` \|/gm)].map((m) => m[1]).sort());
const schemaEases = JSON.stringify([...schema.$defs.ease.enum].sort());
check(eases(presets) === schemaEases, 'ease names differ between presets.md and ir.schema.json');
check(eases(spec) === schemaEases, 'ease names differ between SPEC.md and ir.schema.json');
// The reserved words listed in SPEC.md §4 are exactly the keywords of the grammar.
const keywords = [...new Set([...read('spec/grammar.ebnf').matchAll(/"([a-z]{2,})"/g)].map((m) => m[1]))].sort();
const listed = /cannot be used as names:\s+```\n([^`]+)```/.exec(spec)?.[1].trim().split(/\s+/).sort() ?? [];
check(JSON.stringify(keywords) === JSON.stringify(listed), `SPEC.md §4 reserved words ${JSON.stringify(listed)} != grammar keywords ${JSON.stringify(keywords)}`);

if (failures.length) {
  console.error(`spec-check: ${failures.length} failed, ${passed} passed`);
  for (const f of failures) console.error(`  FAIL ${f}`);
  process.exit(1);
}
console.log(`spec-check: ${passed} checks passed (${sources} source files)`);
