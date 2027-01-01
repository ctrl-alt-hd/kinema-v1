// The add-on for Claude Code is installed straight from git, so what is in git has to be up to date and
// has to run with nothing around it.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MOVES } from "../../apps/playground/src/cutout-world.js";

const root = fileURLToPath(new URL("../../", import.meta.url)), plugin = join(root, "plugins/kinema");
const tmp = mkdtempSync(join(tmpdir(), "kinema-plugin-"));
const filesIn = (dir: string) => (readdirSync(dir, { recursive: true, withFileTypes: true })).filter(f => f.isFile()).map(f => join(f.parentPath, f.name).slice(dir.length + 1)).sort();

test("the built add-on is up to date", () => {
  const fresh = join(tmp, "app"), kept = join(plugin, "app");
  execFileSync(process.execPath, ["--input-type=module", "-e", `import { buildPlugin } from ${JSON.stringify(new URL("../../scripts/build-plugin.js", import.meta.url).href)}; await buildPlugin(${JSON.stringify(fresh)});`], { cwd: root });
  assert.deepEqual(filesIn(kept), filesIn(fresh), "out of date: run npm run plugin:build");
  for (const f of filesIn(fresh)) assert.ok(readFileSync(join(kept, f)).equals(readFileSync(join(fresh, f))), `${f} is out of date: run npm run plugin:build`);
});

test("it works from a folder of its own: checks a world, films it, and answers as a tool server", () => {
  const alone = join(tmp, "installed"), island = join(tmp, "island");
  cpSync(plugin, alone, { recursive: true });
  for (const part of ["art", "world.json"]) cpSync(join(root, "examples/island", part), join(island, part), { recursive: true });
  const run = (...args: string[]) => spawnSync(process.execPath, [join(alone, "app/kinema.mjs"), ...args], { encoding: "utf8", cwd: tmp });
  assert.match(run("world", "check", island).stdout, /^The world can be shown\./);
  const made = run("world", "make", island);
  assert.equal(made.status, 0, made.stderr);
  assert.match(made.stdout, /all the way around/);
  assert.match(readFileSync(join(island, "kinema/cutout.js"), "utf8"), /KinemaCutout\.play\(/);
  const tools = spawnSync(process.execPath, [join(alone, "app/mcp.mjs")], { encoding: "utf8", input: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n' });
  assert.ok(JSON.parse(tools.stdout).result.tools.some((t: { name: string }) => t.name === "kinema_describe"));
});

test("the instructions name only moves, commands and files that exist", () => {
  const skill = readFileSync(join(plugin, "skills/world/SKILL.md"), "utf8");
  for (const [, move] of skill.matchAll(/"move": "([^"]+)"/g)) assert.ok(MOVES.includes(move), move);
  for (const [, command] of skill.matchAll(/KINEMA world (\w+)/g)) assert.ok(["check", "places", "make", "look"].includes(command), command);
  const { plugins } = JSON.parse(readFileSync(join(root, ".claude-plugin/marketplace.json"), "utf8"));
  for (const p of plugins) assert.equal(JSON.parse(readFileSync(join(root, p.source, ".claude-plugin/plugin.json"), "utf8")).name, p.name);
});
