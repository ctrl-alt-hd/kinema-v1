import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "@kinema/compiler";
import { formatSource } from "../src/format.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "kinema-cli-"));
const tsx = join(root, "node_modules/tsx/dist/cli.mjs");
const bin = join(root, "packages/cli/src/bin.ts");

// Runs the real binary, the way `npm run cli --` does.
function cli(...args: string[]) {
  const r = spawnSync(process.execPath, [tsx, bin, ...args], { encoding: "utf-8", cwd: root, env: { ...process.env, NO_COLOR: "1" } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const gallery = "conformance/gallery.kinema";
const broken = "conformance/error-unknown-anchor.kinema";
const warned = "conformance/warning-fov-clamped.kinema";

test("validate: silent exit 0 on a valid script; --verbose confirms", () => {
  assert.deepEqual(cli("validate", gallery), { code: 0, out: "", err: "" });
  const verbose = cli("validate", gallery, "--verbose");
  assert.equal(verbose.code, 0);
  assert.match(verbose.err, /✓ conformance\/gallery\.kinema: valid/);
});

test("validate: exit 1 with file:line:column, code, message and fix", () => {
  const bad = cli("validate", broken);
  assert.equal(bad.code, 1);
  assert.equal(bad.out, "");
  assert.match(bad.err, /^conformance\/error-unknown-anchor\.kinema:3:1: error K001: Unknown anchor "missing"\.$/m);
  assert.match(bad.err, /→ Declare "anchor missing at <x> <y> <z>" or use a declared anchor\./);
  assert.match(bad.err, /^1 error$/m);
});

test("validate: warnings are printed but do not fail", () => {
  const res = cli("validate", warned);
  assert.equal(res.code, 0);
  assert.match(res.err, /warning W001/);
  assert.match(res.err, /^1 warning$/m);
});

test("compile: IR on stdout, --compact, -o, --check, and no IR on errors", () => {
  const expected = JSON.parse(readFileSync(join(root, "conformance/gallery.expected.json"), "utf-8"));
  const printed = cli("compile", gallery);
  assert.equal(printed.code, 0);
  assert.equal(printed.err, "");
  assert.deepEqual(JSON.parse(printed.out), expected);
  assert.deepEqual(JSON.parse(cli("compile", gallery, "--json").out), expected);

  const compact = cli("compile", gallery, "--compact");
  assert.equal(compact.out.trim().includes("\n"), false);
  assert.deepEqual(JSON.parse(compact.out), expected);

  const outFile = join(tmp, "gallery.json");
  assert.deepEqual(cli("compile", gallery, "-o", outFile), { code: 0, out: "", err: "" });
  assert.deepEqual(JSON.parse(readFileSync(outFile, "utf-8")), expected);
  assert.deepEqual(cli("compile", gallery, "--check"), { code: 0, out: "", err: "" });

  const bad = cli("compile", broken);
  assert.equal(bad.code, 1);
  assert.equal(bad.out, "");
});

test("usage and IO errors exit 2; help and version exit 0", () => {
  assert.equal(cli("frobnicate").code, 2);
  assert.equal(cli("validate").code, 2);
  assert.equal(cli("compile", gallery, "-o").code, 2);
  assert.equal(cli("compile", gallery, "-o", join(tmp, "no/such/dir/out.json")).code, 2);
  const missing = cli("validate", "does-not-exist.kinema");
  assert.equal(missing.code, 2);
  assert.match(missing.err, /File not found: does-not-exist\.kinema/);
  const help = cli("help");
  assert.equal(help.code, 0);
  assert.match(help.out, /validate <file>/);
  assert.equal(cli("version").out, "0.1.0\n");
  assert.equal(cli("--version").out, "0.1.0\n");
});

test("formatSource: canonical output, comments and number spellings kept", () => {
  const messy = [
    "", "", '   scene   "demo"   # the scene', "\tanchor a at 0   2 8", "anchor   center at 0 1 0 # middle",
    "", "", "", '# a note with "quotes" and # hashes', "  camera at a", 'world "./w#1.js"', "keep center   centered",
    "push  in   fast for 2.50s   ease   in", "hold for 1s", "", "",
  ].join("\r\n");
  assert.equal(formatSource(messy), [
    'scene "demo" # the scene', "anchor a at 0 2 8", "anchor center at 0 1 0 # middle",
    "", '# a note with "quotes" and # hashes', "camera at a", 'world "./w#1.js"', "keep center centered",
    "push in fast for 2.50s ease in", "hold for 1s", "",
  ].join("\n"));
});

test("every example and fixture is canonically formatted, and formatting keeps its meaning", () => {
  let n = 0;
  for (const dir of ["examples", "conformance"]) {
    for (const f of readdirSync(join(root, dir)).filter(f => f.endsWith(".kinema"))) {
      const source = readFileSync(join(root, dir, f), "utf-8");
      const once = formatSource(source);
      assert.equal(once, source, `${f}: not canonically formatted; run "npm run cli -- fmt ${dir}/${f} --write"`);
      const strip = (r: ReturnType<typeof compile>) => ({ ok: r.ok, ir: r.ir, codes: r.diagnostics.map(d => [d.code, d.line]) });
      assert.deepEqual(strip(compile(once)).ok, strip(compile(source)).ok, `${f}: formatting changed validity`);
      assert.deepEqual(compile(once).ir, compile(source).ir, `${f}: formatting changed the IR`);
      n++;
    }
  }
  assert.ok(n >= 20);
});

test("fmt: stdout, --check, --write", () => {
  const file = join(tmp, "f.kinema");
  const canonical = 'scene "x"\nanchor a at 0 0 0\ncamera at a\nhold for 1s\n';
  writeFileSync(file, '  scene "x"\nanchor a   at 0 0 0\ncamera at a\nhold   for 1s\n');
  const check = cli("fmt", file, "--check");
  assert.equal(check.code, 1);
  assert.match(check.err, /not canonically formatted/);
  assert.equal(cli("fmt", file).out, canonical);
  assert.equal(cli("fmt", file, "--write").code, 0);
  assert.equal(readFileSync(file, "utf-8"), canonical);
  assert.deepEqual(cli("fmt", file, "--check"), { code: 0, out: "", err: "" });
  assert.equal(cli("fmt", file, file).code, 2);
  assert.equal(cli("fmt").code, 2);
});

test("--v1: validate and compile the draft 1.0 language", () => {
  const showroom = join(root, "conformance/v1.0/showroom.kinema");
  assert.equal(cli("validate", showroom).code, 1); // not valid v0.1
  assert.equal(cli("validate", "--v1", showroom).code, 0);
  const out = cli("compile", "--v1", showroom);
  assert.equal(out.code, 0);
  assert.deepEqual(JSON.parse(out.out), JSON.parse(readFileSync(join(root, "conformance/v1.0/showroom.expected.json"), "utf-8")));
  const bad = cli("validate", "--v1", join(root, "conformance/v1.0/error-overlap.kinema"));
  assert.equal(bad.code, 1);
  assert.match(bad.err, /error-overlap\.kinema:11:1: error K016/);
  assert.match(bad.err, /→ Add "hold for 2s" before this line/);
});

test("fmt: v1.0 files keep percentages and stay canonical", () => {
  assert.equal(formatSource("dim   key to 40%   for 2s\nmeanwhile  fade theme to 0% for 1.5s ease out\n"), "dim key to 40% for 2s\nmeanwhile fade theme to 0% for 1.5s ease out\n");
  let n = 0;
  for (const dir of ["conformance/v1.0", "spec/v1.0/examples"]) {
    for (const f of readdirSync(join(root, dir)).filter(f => f.endsWith(".kinema"))) {
      const source = readFileSync(join(root, dir, f), "utf-8");
      assert.equal(formatSource(source), source, `${dir}/${f}: not canonically formatted`);
      n++;
    }
  }
  assert.ok(n >= 15);
});

test("bake: per-frame tracks as JSON; errors and bad --fps are refused", () => {
  const out = cli("bake", join(root, "conformance/v1.0/intro.kinema"), "--fps", "2");
  assert.equal(out.code, 0);
  const baked = JSON.parse(out.out);
  assert.deepEqual([baked.format, baked.fps, baked.duration], ["kinema-baked", 2, 3]);
  assert.deepEqual(baked.scenes[0].times, [0, 0.5, 1, 1.5, 2, 2.5, 3]);
  assert.deepEqual(baked.scenes[0].lights.key.level, [100, 90.625, 70, 49.375, 40, 40, 40]);
  // A v0.1 script bakes too.
  assert.equal(JSON.parse(cli("bake", join(root, "examples/gallery.kinema")).out).fps, 30);
  const file = join(tmp, "baked.json");
  assert.equal(cli("bake", join(root, "conformance/v1.0/intro.kinema"), "-o", file).code, 0);
  assert.equal(JSON.parse(readFileSync(file, "utf-8")).scenes[0].name, "intro");
  assert.equal(cli("bake", join(root, "conformance/v1.0/error-overlap.kinema")).code, 1);
  assert.equal(cli("bake", join(root, "examples/gallery.kinema"), "--fps", "0").code, 2);
  assert.equal(cli("bake").code, 2);
});
