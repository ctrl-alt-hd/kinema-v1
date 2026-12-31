#!/usr/bin/env node
// Build Order step 1 gate: the spec must validate against the examples.
//
// This check deliberately does NOT use the Kinema parser or compiler. It reads
// the normative files in spec/ directly, so it can also be used later to prove
// that the reference implementation and the spec agree.
//
//   1. spec/grammar.ebnf is well formed and every nonterminal is defined.
//   2. Every statement in examples/*.kinema and conformance/*.kinema is
//      accepted by the grammar; known-invalid statements are rejected.
//   3. Every conformance/*.expected.json validates against spec/ir.schema.json
//      and satisfies the IR invariants of SPEC.md §11.
//   4. errors.md documents every code SPEC.md references, and the preset
//      tables in SPEC.md §7 and presets.md agree.
//
// Exit code 0 when everything passes, 1 otherwise.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { parseEbnf, collectRefs, tokenizeLine, makeMatcher } from './lib/ebnf.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const failures = [];
let passed = 0;
const check = (ok, label) => {
  if (ok) passed++;
  else failures.push(label);
};

// --------------------------------------------------------------- 1. grammar

let accepts = null;
try {
  const rules = parseEbnf(read('spec/grammar.ebnf'));
  check(true, 'grammar.ebnf parses');
  const refs = new Set();
  for (const body of rules.values()) collectRefs(body, refs);
  for (const r of refs) check(rules.has(r), `grammar.ebnf: nonterminal "${r}" is used but never defined`);
  for (const r of ['program', 'statement']) check(rules.has(r), `grammar.ebnf: missing rule "${r}"`);
  accepts = makeMatcher(rules);
} catch (e) {
  check(false, e.message);
}

// ------------------------------------------------- 2. sources vs the grammar

const kinemaFiles = [];
for (const dir of ['examples', 'conformance']) {
  for (const f of readdirSync(join(root, dir)).sort()) {
    if (f.endsWith('.kinema')) kinemaFiles.push(`${dir}/${f}`);
  }
}
check(kinemaFiles.includes('examples/gallery.kinema'), 'examples/gallery.kinema exists');

// Only fixtures that are expected to compile must match the grammar; fixtures
// paired with *.expected-errors.json are allowed to be syntactically invalid.
const mustParse = kinemaFiles.filter((f) => {
  if (!f.startsWith('conformance/')) return true;
  try { read(f.replace(/\.kinema$/, '.expected.json')); return true; } catch { return false; }
});

if (accepts) {
  for (const file of mustParse) {
    read(file).split(/\r?\n/).forEach((line, n) => {
      const toks = tokenizeLine(line);
      if (toks && toks.length === 0) return; // blank or comment
      check(toks !== null && accepts('statement', toks), `${file}:${n + 1}: not accepted by grammar.ebnf: ${line.trim()}`);
    });
  }
  const valid = [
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
  ];
  for (const s of valid) check(accepts('statement', tokenizeLine(s)), `grammar.ebnf should accept: ${s}`);
  const invalid = [
    'push in fast',                 // K009
    'fly to altar fast for 3s',     // K007
    'fly to altar',                 // K012
    'cut to altar for 2s',          // K010
    'cut to altar fast',            // K010
    'dolly in fast for 2s',         // K008
    'hold for 2',                   // duration needs the s suffix
    'anchor a at 1 2',              // three coordinates required
    'orbit around center for 6s slowly',
  ];
  for (const s of invalid) check(!accepts('statement', tokenizeLine(s) ?? []), `grammar.ebnf should reject: ${s}`);
}

// ------------------------------------------------------ 3. IR vs the schema

const schema = JSON.parse(read('spec/ir.schema.json'));
check(schema.$schema === 'https://json-schema.org/draft/2020-12/schema', 'ir.schema.json declares draft 2020-12');
const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false });
let validate = null;
try {
  validate = ajv.compile(schema);
  check(true, 'ir.schema.json compiles');
} catch (e) {
  check(false, `ir.schema.json does not compile: ${e.message}`);
}

const irFiles = readdirSync(join(root, 'conformance')).filter((f) => f.endsWith('.expected.json')).sort();
check(irFiles.includes('gallery.expected.json'), 'conformance/gallery.expected.json exists');
const eq = (a, b) => Math.abs(a - b) <= 1e-9;

for (const f of irFiles) {
  const where = `conformance/${f}`;
  const ir = JSON.parse(read(where));
  if (validate) {
    const ok = validate(ir);
    check(ok, `${where}: schema violation: ${ajv.errorsText(validate.errors)}`);
    if (!ok) continue;
  }
  const moves = ir.camera.moves;
  const anchor = (name, what) => check(name === undefined || name in ir.anchors, `${where}: ${what} references undeclared anchor "${name}"`);
  anchor(ir.camera.start.position, 'camera.start.position');
  anchor(ir.camera.start.lookAt, 'camera.start.lookAt');
  check(eq(moves[0].start, 0), `${where}: moves[0].start must be 0`);
  moves.forEach((m, i) => {
    check(m.id === `m${i + 1}`, `${where}: move ${i} should have id m${i + 1}, has ${m.id}`);
    // start, end and duration are each rounded to 6 decimals, so allow one unit of rounding.
    check(Math.abs(m.end - m.start - m.duration) <= 1.5e-6, `${where}: ${m.id} end - start != duration`);
    if (i > 0) check(eq(m.start, moves[i - 1].end), `${where}: ${m.id} is not contiguous with ${moves[i - 1].id}`);
    anchor(m.around, `${m.id}.around`);
    anchor(m.target, `${m.id}.target`);
    anchor(m.lookAt, `${m.id}.lookAt`);
    check((m.speed === undefined) === (m.rate === undefined), `${where}: ${m.id} must carry speed and rate together`);
    if (m.type === 'cut') check(!ir.constraints?.noCuts, `${where}: ${m.id} is a cut but constraints.noCuts is set`);
  });
  check(eq(ir.duration, moves[moves.length - 1].end), `${where}: root duration != end of last move`);
}

// ------------------------------------------- 4. cross-document consistency

const spec = read('spec/SPEC.md');
const errors = read('spec/errors.md');
const presets = read('spec/presets.md');

const specCodes = new Set(spec.match(/\b[KW]\d{3}\b/g));
// A range such as "K001–K013" references every code inside it.
for (const m of spec.matchAll(/\b([KW])(\d{3})\*{0,2}[–-]\*{0,2}\1(\d{3})\b/g)) {
  for (let n = +m[2]; n <= +m[3]; n++) specCodes.add(m[1] + String(n).padStart(3, '0'));
}
const documented = new Set([...errors.matchAll(/^### ([KW]\d{3}) /gm)].map((m) => m[1]));
for (const c of specCodes) check(documented.has(c), `errors.md has no section for ${c}, which SPEC.md references`);
for (const c of documented) check(specCodes.has(c), `SPEC.md never references ${c}, which errors.md documents`);
const range = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${String(i + 1).padStart(3, '0')}`);
for (const c of [...range('K', 10), 'W001', 'W002']) check(documented.has(c), `errors.md is missing required code ${c}`);

// Preset tables: SPEC.md §7 (percent for push/pull) vs presets.md (fractions).
const tableRows = (text) => {
  const rows = new Map();
  for (const line of text.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 5 || !/^(push|orbit|pan|tilt|zoom|fly)/.test(cells[1])) continue;
    const key = cells[1].split(/[\s/]/)[0];
    if (rows.has(key)) continue;
    rows.set(key, cells.slice(2, 5).map((c) => {
      const n = parseFloat(c);
      return c.includes('%') ? n / 100 : n;
    }));
  }
  return rows;
};
const a = tableRows(spec);
const b = tableRows(presets);
for (const key of ['push', 'orbit', 'pan', 'tilt', 'zoom', 'fly']) {
  const ok = a.has(key) && b.has(key) && a.get(key).every((v, i) => eq(v, b.get(key)[i]));
  check(ok, `preset rates for "${key}" differ between SPEC.md §7 and presets.md`);
}
// Every rate in a fixture must be one of the published preset rates.
const presetKey = { push_in: 'push', pull_out: 'push', orbit: 'orbit', pan: 'pan', tilt: 'tilt', zoom: 'zoom', fly_to: 'fly', rise_to: 'fly', descend_to: 'fly' };
const speedIndex = { slowly: 0, medium: 1, fast: 2 };
for (const f of irFiles) {
  for (const m of JSON.parse(read(`conformance/${f}`)).camera?.moves ?? []) {
    if (m.speed === undefined || !b.has(presetKey[m.type])) continue;
    check(eq(m.rate, b.get(presetKey[m.type])[speedIndex[m.speed]]), `conformance/${f}: ${m.id} rate ${m.rate} is not the "${m.speed}" preset for ${m.type}`);
  }
}
// Ease names in the schema must be exactly the ones presets.md maps to.
const irEases = [...presets.matchAll(/\| `[a-z ]+` \| `"([a-z-]+)"` \|/g)].map((m) => m[1]).sort();
check(JSON.stringify(irEases) === JSON.stringify([...schema.$defs.ease.enum].sort()), 'ease names differ between presets.md and ir.schema.json');

// -------------------------------------------------------------------- report

if (failures.length) {
  console.error(`spec-check: ${failures.length} failed, ${passed} passed`);
  for (const f of failures) console.error(`  FAIL ${f}`);
  process.exit(1);
}
console.log(`spec-check: ${passed} checks passed (${mustParse.length} source files, ${irFiles.length} IR fixtures)`);
