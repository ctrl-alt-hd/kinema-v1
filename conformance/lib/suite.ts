// The comparison rules of the conformance suite, shared by the repository's own run (run.ts) and by
// the checker other implementations use (certify.ts).

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

export type Diagnostic = { code: string; severity: string; line: number; column: number; message?: string };
export type CompileResult = { ok: boolean; ir?: unknown; diagnostics: Diagnostic[] };
export type Outcome = { fixture: string; pass: boolean; reason?: string };
type Expected = { code: string; severity?: string; line?: number; column?: number };

// Every expected entry must be matched by a distinct actual diagnostic, and nothing may be left over.
// `line`, `column` and `severity` are compared when the fixture states them.
function sameDiagnostics(expected: Expected[], actual: Diagnostic[]): boolean {
  if (expected.length !== actual.length) return false;
  const left = [...actual];
  for (const exp of expected) {
    const i = left.findIndex(a => a.code === exp.code
      && (exp.severity === undefined || a.severity === exp.severity)
      && (exp.line === undefined || a.line === exp.line)
      && (exp.column === undefined || a.column === exp.column));
    if (i === -1) return false;
    left.splice(i, 1);
  }
  return true;
}
const brief = (ds: Diagnostic[]) => JSON.stringify(ds.map(d => ({ code: d.code, severity: d.severity, line: d.line, column: d.column })));

/** Runs every `.kinema` fixture in `dir` through `compileFn`. */
export function runCompilerSuite(dir: string, compileFn: (source: string, path: string) => CompileResult): Outcome[] {
  const outcomes: Outcome[] = [];
  for (const name of readdirSync(dir).filter(f => f.endsWith(".kinema")).sort()) {
    const fixture = name;
    const base = join(dir, name.replace(/\.kinema$/, ""));
    const hasIR = existsSync(`${base}.expected.json`);
    const hasErrors = existsSync(`${base}.expected-errors.json`);
    const expectedDiagnostics: Expected[] = hasErrors ? JSON.parse(readFileSync(`${base}.expected-errors.json`, "utf-8")) : [];
    const fail = (reason: string) => outcomes.push({ fixture, pass: false, reason });

    let result: CompileResult;
    try {
      result = compileFn(readFileSync(join(dir, name), "utf-8"), join(dir, name));
    } catch (e: any) {
      fail(`the compiler failed to run: ${e.message}`);
      continue;
    }
    const diagnostics = Array.isArray(result.diagnostics) ? result.diagnostics : [];

    if (hasIR) {
      // A fixture that compiles may also list the warnings it must produce.
      if (!result.ok) fail(`expected success, got ${brief(diagnostics)}`);
      else if (!sameDiagnostics(expectedDiagnostics, diagnostics)) fail(`diagnostics: expected ${JSON.stringify(expectedDiagnostics)}, got ${brief(diagnostics)}`);
      else if (!isDeepStrictEqual(result.ir, JSON.parse(readFileSync(`${base}.expected.json`, "utf-8")))) fail("the IR differs from the expected IR");
      else outcomes.push({ fixture, pass: true });
    } else if (hasErrors) {
      const errors = diagnostics.filter(d => d.severity === "error");
      if (result.ok) fail("expected errors, got success");
      else if (!sameDiagnostics(expectedDiagnostics, errors)) fail(`errors: expected ${JSON.stringify(expectedDiagnostics)}, got ${brief(errors)}`);
      else outcomes.push({ fixture, pass: true });
    } else {
      fail("the fixture has no expected file");
    }
  }
  return outcomes;
}

// ---------------------------------------------------------------------------
// Runtime conformance: sampled state against the reference tracks.
// ---------------------------------------------------------------------------

/** How far a runtime's sampled state may be from the reference (conformance/README.md). */
export const TOLERANCE = {
  /** Camera and object positions, meters. */
  position: 1e-4,
  /** Angle between the reference and actual viewing directions, degrees. */
  direction: 0.01,
  /** Turn of the picture about the line of sight, degrees. Checked in scenes whose tracks say what is up. */
  up: 0.1,
  /** Field of view and object rotation, degrees; object size, light level and sound volume, percent. */
  value: 1e-3,
};

/** Subject kinds a runtime may leave out, if it says so (SPEC §12). */
export type SubjectKind = "objects" | "lights" | "sounds";

/** The scripts the runtime suite samples, and the frame rate it samples them at. */
export const RUNTIME_FPS = 10;
export const RUNTIME_SCRIPTS = [
  "conformance/intro.kinema", "conformance/showroom.kinema", "conformance/timeline.kinema",
  "conformance/warning-levels.kinema", "conformance/gallery.kinema", "conformance/all-statements.kinema",
  "conformance/playtime.kinema", "conformance/orbits.kinema", "conformance/looking.kinema", "conformance/loops.kinema",
];

/** Compares one file of sampled tracks with the reference. Returns the first few differences. */
export function compareBaked(reference: any, actual: any, without: ReadonlySet<SubjectKind> = new Set()): string[] {
  const problems: string[] = [];
  const say = (text: string) => { if (problems.length < 12) problems.push(text); };
  if (actual?.format !== "kinema-baked") return ["not a baked-tracks file (format must be \"kinema-baked\")"];
  if (!Array.isArray(actual.scenes) || actual.scenes.length !== reference.scenes.length) return [`expected ${reference.scenes.length} scene(s)`];
  const near = (label: string, a: unknown, b: number, tolerance: number) => {
    if (typeof a !== "number" || !(Math.abs(a - b) <= tolerance)) say(`${label}: ${a}, expected ${b}`);
  };

  reference.scenes.forEach((ref: any, s: number) => {
    const act = actual.scenes[s];
    const where = (k: number) => `scene "${ref.name}" t=${ref.times[k]}`;
    if (act.name !== ref.name) say(`scene ${s} is named "${act.name}", expected "${ref.name}"`);
    if (!Array.isArray(act.times) || act.times.length !== ref.times.length) { say(`scene "${ref.name}": expected ${ref.times.length} rows`); return; }
    ref.times.forEach((t: number, k: number) => {
      // A scene owns [start, end): the last row of a scene that another follows is never shown.
      if (k === ref.times.length - 1 && k > 0 && s < reference.scenes.length - 1) return;
      near(`${where(k)} time`, act.times[k], t, 1e-6);
      const rp = ref.camera.position[k], ap = act.camera?.position?.[k] ?? [];
      for (let i = 0; i < 3; i++) near(`${where(k)} camera position[${i}]`, ap[i], rp[i], TOLERANCE.position);
      // Viewing direction, so a runtime may report any point along its line of sight as the target.
      const rd = [0, 1, 2].map(i => ref.camera.target[k][i] - rp[i]);
      const ad = [0, 1, 2].map(i => (act.camera?.target?.[k]?.[i] ?? NaN) - ap[i]);
      const rl = Math.hypot(...rd), al = Math.hypot(...ad);
      if (rl > 1e-9) {
        const cos = (rd[0] * ad[0] + rd[1] * ad[1] + rd[2] * ad[2]) / (rl * al);
        const angle = (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
        if (!(angle <= TOLERANCE.direction)) say(`${where(k)} camera direction is ${angle}° off`);
      }
      // Which way up the picture is, wherever the view is not straight along that direction.
      const level = (up: number[], d: number[], l: number) => { const k = (up[0] * d[0] + up[1] * d[1] + up[2] * d[2]) / l ** 2; const v = up.map((n, i) => n - d[i] * k); const m = Math.hypot(...v); return m > 1e-3 ? v.map(n => n / m) : null; };
      const ru = rl > 1e-9 && ref.camera.up ? level(ref.camera.up[k], rd, rl) : null, au = ru && level(act.camera?.up?.[k] ?? [0, 1, 0], ad, al);
      if (ru) {
        const tilt = au ? (Math.acos(Math.min(1, Math.max(-1, ru[0] * au[0] + ru[1] * au[1] + ru[2] * au[2]))) * 180) / Math.PI : NaN;
        if (!(tilt <= TOLERANCE.up)) say(`${where(k)} camera is turned ${tilt}° about its line of sight`);
      }
      near(`${where(k)} fov`, act.camera?.fov?.[k], ref.camera.fov[k], TOLERANCE.value);

      for (const [name, o] of Object.entries<any>(without.has("objects") ? {} : ref.objects)) {
        const mine = act.objects?.[name];
        if (!mine) { if (k === 0) say(`scene "${ref.name}": object ${name} is missing`); continue; }
        const at = o.position[k], got = mine.position?.[k];
        if (at === null) { if (got !== null) say(`${where(k)} ${name} position: expected null (the world's own)`); }
        else for (let i = 0; i < 3; i++) near(`${where(k)} ${name} position[${i}]`, got?.[i], at[i], TOLERANCE.position);
        near(`${where(k)} ${name} rotation`, mine.rotation?.[k], o.rotation[k], TOLERANCE.value);
        near(`${where(k)} ${name} scale`, mine.scale?.[k], o.scale[k], TOLERANCE.value);
        if (mine.visible?.[k] !== o.visible[k]) say(`${where(k)} ${name} visible: ${mine.visible?.[k]}, expected ${o.visible[k]}`);
      }
      for (const [name, l] of Object.entries<any>(without.has("lights") ? {} : ref.lights)) {
        if (!act.lights?.[name]) { if (k === 0) say(`scene "${ref.name}": light ${name} is missing`); continue; }
        near(`${where(k)} light ${name}`, act.lights[name].level?.[k], l.level[k], TOLERANCE.value);
      }
      for (const [name, snd] of Object.entries<any>(without.has("sounds") ? {} : ref.sounds)) {
        if (!act.sounds?.[name]) { if (k === 0) say(`scene "${ref.name}": sound ${name} is missing`); continue; }
        near(`${where(k)} sound ${name} volume`, act.sounds[name].volume?.[k], snd.volume[k], TOLERANCE.value);
      }
    });
    for (const [name, snd] of Object.entries<any>(without.has("sounds") ? {} : ref.sounds)) {
      const plays = act.sounds?.[name]?.plays;
      const same = Array.isArray(plays) && plays.length === snd.plays.length && snd.plays.every((p: any, i: number) =>
        Math.abs(plays[i].start - p.start) <= 1e-6 && (p.end === null ? plays[i].end === null : Math.abs(plays[i].end - p.end) <= 1e-6));
      if (act.sounds?.[name] && !same) say(`scene "${ref.name}": sound ${name} plays ${JSON.stringify(plays)}, expected ${JSON.stringify(snd.plays)}`);
    }
  });

  const events = (b: any) => JSON.stringify((b.events ?? []).map((e: any) => [e.type, e.name, e.scene, Math.round(e.time * 1e6) / 1e6]));
  if (events(actual) !== events(reference)) say(`events: ${events(actual)}, expected ${events(reference)}`);
  return problems;
}

/** Compares a directory of sampled tracks, one `<name>.baked.json` per reference file. */
export function runRuntimeSuite(referenceDir: string, read: (name: string) => unknown, without: ReadonlySet<SubjectKind> = new Set()): Outcome[] {
  return readdirSync(referenceDir).filter(f => f.endsWith(".baked.json")).sort().map(name => {
    let actual: unknown;
    try { actual = read(name); } catch (e: any) { return { fixture: `runtime/${name}`, pass: false, reason: `cannot read: ${e.message}` }; }
    const problems = compareBaked(JSON.parse(readFileSync(join(referenceDir, name), "utf-8")), actual, without);
    return { fixture: `runtime/${name}`, pass: problems.length === 0, ...(problems.length ? { reason: problems.join("; ") } : {}) };
  });
}
