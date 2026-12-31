import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compile, compileV1, irSchema, irSchemaV1, scriptSchema, renderStructured } from "@kinema/compiler";
import Ajv2020 from "ajv/dist/2020.js";
import { handleMessage, TOOLS } from "../src/index.js";
// @ts-expect-error plain JS helper without types
import { render } from "../scripts/embed.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (p: string) => readFileSync(root + p, "utf8");
let nextId = 1;
const call = (name: string, args: unknown = {}) =>
  handleMessage({ jsonrpc: "2.0", id: nextId++, method: "tools/call", params: { name, arguments: args } })!;
const gallery = read("conformance/gallery.kinema");

test("embedded reference matches spec/ and examples/", () => {
  assert.equal(read("packages/mcp/src/reference.ts"), render(), 'out of date: run "npm run embed -w @kinema/mcp"');
});

test("initialize, ping, tools/list", () => {
  const init = handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } } })!;
  assert.equal(init.result.protocolVersion, "2025-03-26");
  assert.deepEqual(init.result.capabilities, { tools: {} });
  assert.equal(init.result.serverInfo.name, "kinema");
  assert.equal(handleMessage({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } })!.result.protocolVersion, "2025-06-18");
  assert.equal(handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  assert.deepEqual(handleMessage({ jsonrpc: "2.0", id: 3, method: "ping" })!.result, {});
  const list = handleMessage({ jsonrpc: "2.0", id: 4, method: "tools/list" })!.result.tools;
  assert.deepEqual(list.map((t: any) => t.name), ["kinema_describe", "kinema_validate", "kinema_compile", "kinema_examples", "kinema_format", "kinema_sample"]);
  for (const t of list) {
    assert.equal(t.inputSchema.type, "object");
    assert.ok(t.description.length > 20);
  }
});

test("kinema_describe returns the grammar, presets, errors and IR schema from the spec", () => {
  const res = call("kinema_describe").result;
  assert.equal(res.isError, false);
  const d = res.structuredContent;
  assert.deepEqual(JSON.parse(res.content[0].text), d);
  assert.equal(d.grammar, read("spec/grammar.ebnf"));
  assert.equal(d.presets, read("spec/presets.md"));
  assert.equal(d.errors, read("spec/errors.md"));
  assert.deepEqual(d.irSchema, irSchema);
  assert.equal(d.irVersion, compile(gallery).ir!.spec);
  assert.ok(d.rules.length >= 5);
});

test("kinema_validate reports diagnostics with fixes", () => {
  assert.deepEqual(call("kinema_validate", { script: gallery }).result.structuredContent, { ok: true, diagnostics: [] });
  const bad = call("kinema_validate", { script: read("conformance/error-unknown-anchor.kinema") }).result;
  assert.equal(bad.isError, false);
  assert.equal(bad.structuredContent.ok, false);
  const [d] = bad.structuredContent.diagnostics;
  assert.deepEqual([d.code, d.severity, d.line], ["K001", "error", 3]);
  assert.ok(d.suggestedFix.length > 0);
  const warned = call("kinema_validate", { script: read("conformance/warning-fov-clamped.kinema") }).result.structuredContent;
  assert.equal(warned.ok, true);
  assert.equal(warned.diagnostics[0].code, "W001");
});

test("kinema_compile returns the conformance IR, deterministically, and no IR on errors", () => {
  const a = call("kinema_compile", { script: gallery }).result.structuredContent;
  assert.equal(a.ok, true);
  assert.deepEqual(a.ir, JSON.parse(read("conformance/gallery.expected.json")));
  assert.deepEqual(call("kinema_compile", { script: gallery }).result.structuredContent, a);
  const bad = call("kinema_compile", { script: "scene \"x\"\nfrobnicate" }).result.structuredContent;
  assert.equal(bad.ok, false);
  assert.equal("ir" in bad, false);
  assert.ok(bad.diagnostics.length > 0);
});

test("kinema_examples returns scripts that all compile", () => {
  const { examples } = call("kinema_examples").result.structuredContent;
  assert.deepEqual(examples.map((e: any) => e.name), ["gallery", "orbit-tour", "product-reveal"]);
  for (const e of examples) {
    assert.equal(e.script, read(`examples/${e.name}.kinema`));
    assert.deepEqual(call("kinema_validate", { script: e.script }).result.structuredContent.diagnostics.filter((d: any) => d.severity === "error"), []);
  }
});

test("protocol errors", () => {
  assert.equal(call("kinema.nope").error.code, -32602);
  assert.equal(call("kinema_validate", {}).error.code, -32602);
  assert.equal(call("kinema_validate", { script: 42 }).error.code, -32602);
  assert.equal(handleMessage({ jsonrpc: "2.0", id: 9, method: "resources/list" })!.error.code, -32601);
  assert.equal(handleMessage({ jsonrpc: "2.0", method: "notifications/cancelled" }), null);
  assert.equal(handleMessage({ jsonrpc: "2.0", id: 1, result: {} }), null);
  assert.equal(handleMessage("nonsense")!.error.code, -32600);
  assert.equal(handleMessage([])!.error.code, -32600);
});

test("stdio transport: one JSON response per line, nothing else on stdout", async () => {
  const child = spawn(process.execPath, [root + "node_modules/tsx/dist/cli.mjs", root + "packages/mcp/src/bin.ts"], { stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", d => { out += d; });
  const send = (m: unknown) => child.stdin.write(JSON.stringify(m) + "\n");
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  child.stdin.write("{not json\n");
  send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "kinema_validate", arguments: { script: gallery } } });
  child.stdin.end();
  const code = await new Promise(resolve => child.on("close", resolve));
  assert.equal(code, 0);
  const messages = out.trim().split("\n").map(l => JSON.parse(l));
  assert.deepEqual(messages.map(m => m.id), [1, null, 2]);
  assert.equal(messages[1].error.code, -32700);
  assert.equal(messages[2].result.structuredContent.ok, true);
});

// ---------------------------------------------------------------- draft 1.0

const showroom = read("conformance/v1.0/showroom.kinema");
const V1 = { version: "1.0" };
/** The intro example in structured form. */
const structuredIntro = {
  scenes: [{
    name: "intro", world: null, transition: null,
    anchors: [{ name: "door", x: 0, y: 2, z: 8 }, { name: "statue", x: 0, y: 1, z: 0 }],
    objects: [], lights: [{ name: "key", percent: null }], sounds: [{ name: "theme", percent: 80 }],
    camera: { fov: null, at: "door", lookAt: "statue" }, noCuts: false,
    timeline: [
      { do: "push in", meanwhile: false, speed: "medium", seconds: 2, ease: null },
      { do: "dim", meanwhile: true, light: "key", percent: 40, seconds: 2, ease: null },
      { do: "play", meanwhile: true, sound: "theme" },
      { do: "cue", name: "reveal" },
      { do: "hold", seconds: 1 },
    ],
  }],
};

test("1.0: describe returns the draft grammar, errors, IR schema and the structured-script schema", () => {
  const d = call("kinema_describe", V1).result.structuredContent;
  assert.deepEqual([d.version, d.status, d.irVersion], ["1.0", "draft", "1.0.0"]);
  assert.equal(d.grammar, read("spec/v1.0/grammar.ebnf"));
  assert.equal(d.presets, read("spec/v1.0/presets.md"));
  assert.ok(d.errors.includes("### K001") && d.errors.includes("### K016") && d.errors.includes("### W004"));
  assert.deepEqual(d.irSchema, irSchemaV1);
  assert.deepEqual(d.scriptSchema, scriptSchema);
  assert.deepEqual(scriptSchema, JSON.parse(read("spec/v1.0/script.schema.json")));
  // Every new keyword of the grammar is mentioned in the rules a model reads first.
  const rules = d.rules.join(" ");
  for (const word of ["meanwhile", "object", "light", "sound", "move", "spin", "show", "hide", "dim", "brighten", "play", "stop", "fade", "cue", "wait", "transition"]) {
    assert.ok(new RegExp(`\\b${word}\\b`).test(rules), word);
  }
  // Without a version, everything stays 0.1.
  assert.equal(call("kinema_describe").result.structuredContent.scriptSchema, undefined);
});

test("1.0: validate, compile and examples follow the version", () => {
  assert.equal(call("kinema_validate", { script: showroom }).result.structuredContent.ok, false);
  assert.deepEqual(call("kinema_validate", { script: showroom, ...V1 }).result.structuredContent, { ok: true, diagnostics: [] });
  const compiled = call("kinema_compile", { script: showroom, ...V1 }).result.structuredContent;
  assert.deepEqual(compiled.ir, JSON.parse(read("conformance/v1.0/showroom.expected.json")));
  const bad = call("kinema_validate", { script: read("conformance/v1.0/error-overlap.kinema"), ...V1 }).result.structuredContent;
  assert.deepEqual(bad.diagnostics.map((d: any) => [d.code, d.line]), [["K016", 11], ["K016", 13], ["K016", 16]]);
  assert.match(bad.diagnostics[1].suggestedFix, /hold for 2s/);
  const examples = call("kinema_examples", V1).result.structuredContent.examples;
  assert.deepEqual(examples.map((e: any) => e.name), ["intro", "showroom", "playtime"]);
  for (const e of examples) assert.deepEqual(compileV1(e.script).diagnostics, [], e.name);
  assert.equal(call("kinema_validate", { script: showroom, version: "2.0" }).error.code, -32602);
});

test("1.0: a structured script renders to source that compiles to the same IR as the hand-written example", () => {
  const text = renderStructured(structuredIntro);
  assert.deepEqual(compileV1(text).ir, JSON.parse(read("conformance/v1.0/intro.expected.json")));
  const res = call("kinema_compile", { structured: structuredIntro }).result.structuredContent;
  assert.equal(res.ok, true);
  assert.equal(res.script, text);
  assert.deepEqual(res.ir, JSON.parse(read("conformance/v1.0/intro.expected.json")));
  // The rendered text is already canonical.
  assert.deepEqual(call("kinema_format", { script: text }).result.structuredContent, { script: text, changed: false });
  assert.equal(call("kinema_format", { structured: structuredIntro }).result.structuredContent.script, text);

  // Diagnostics for a structured script point into the rendered text, which is returned.
  const wrong = structuredClone(structuredIntro);
  wrong.scenes[0].timeline[1] = { do: "dim", meanwhile: true, light: "fill", percent: 40, seconds: 2, ease: null } as any;
  const v = call("kinema_validate", { structured: wrong }).result.structuredContent;
  assert.deepEqual(v.diagnostics.map((d: any) => d.code), ["K015"]);
  assert.match(v.script.split("\n")[v.diagnostics[0].line - 1], /^meanwhile dim fill to 40% for 2s$/);

  // JSON that does not fit the schema, or that would smuggle in extra statements, is refused.
  assert.equal(call("kinema_compile", { structured: { scenes: [{ name: "x" }] } }).error.code, -32602);
  const inject = structuredClone(structuredIntro);
  inject.scenes[0].anchors[0].name = "door at 0 0 0\nhide statue";
  assert.match(call("kinema_compile", { structured: inject }).error.message, /is not a name/);
  assert.equal(call("kinema_compile", { structured: structuredIntro, script: text }).error.code, -32602);
  assert.equal(call("kinema_compile", { structured: structuredIntro, version: "0.1" }).error.code, -32602);
});

test("1.0: the structured-script schema is a valid schema, strict enough for structured-output modes", () => {
  const ajv = new (Ajv2020 as any)({ allErrors: true, strict: false });
  const validate = ajv.compile(scriptSchema);
  assert.equal(validate(structuredIntro), true, JSON.stringify(validate.errors));
  assert.equal(validate({ scenes: [{ name: "x" }] }), false);
  // Every object closes its property set and requires all of them; nothing is optional, only nullable.
  const visit = (node: any, path: string) => {
    if (!node || typeof node !== "object") return;
    if (node.type === "object") {
      assert.equal(node.additionalProperties, false, path);
      assert.deepEqual(node.required, Object.keys(node.properties), path);
    }
    for (const key of ["minimum", "maximum", "pattern", "oneOf", "$ref"]) assert.equal(key in node, false, `${path}: ${key}`);
    for (const [k, v] of Object.entries(node)) visit(v, `${path}/${k}`);
  };
  visit(scriptSchema, "");
  // Every statement of the grammar that belongs on the timeline has a structured form.
  const verbs = scriptSchema.properties.scenes.items.properties.timeline.items.anyOf.flatMap((s: any) => s.properties.do.enum ?? [s.properties.do.const]);
  assert.deepEqual(verbs.sort(), ["bounce", "brighten", "cue", "cut", "descend to", "dim", "drop", "fade", "fall to", "fly to", "grow", "hide", "hold", "move", "orbit", "pan", "play", "pull out", "push in", "rise to", "shake", "show", "shrink", "slide", "spin", "stop", "tilt", "wait", "wobble", "zoom"]);
});

test("1.0: a structured script covering every statement renders to valid source", () => {
  const step = (o: object) => ({ meanwhile: false, ease: null, ...o });
  const doc = { scenes: [
    { name: "one", world: "./w.js", transition: null,
      anchors: [{ name: "a", x: 0, y: 2, z: 8 }, { name: "b", x: 0, y: 1, z: 0 }, { name: "c", x: 4, y: 1.5, z: 0 }],
      objects: [{ name: "lid", at: "b" }, { name: "prop", at: null }], lights: [{ name: "key", percent: 50 }], sounds: [{ name: "hum", percent: null }],
      camera: { fov: 60, at: "a", lookAt: "b" }, noCuts: false,
      timeline: [
        { do: "wait", event: "start" },
        step({ do: "orbit", around: "b", speed: "slowly", seconds: 2 }),
        { do: "play", meanwhile: true, sound: "hum" },
        step({ do: "zoom", meanwhile: true, direction: "in", speed: "fast", seconds: 1, ease: "ease out" }),
        step({ do: "move", meanwhile: true, object: "lid", to: "c", speed: "medium", seconds: null }),
        step({ do: "pan", direction: "left", speed: "slowly", seconds: 1 }),
        step({ do: "tilt", direction: "up", speed: "slowly", seconds: 1, ease: "linear" }),
        step({ do: "pull out", speed: "medium", seconds: 1, ease: "ease in" }),
        { do: "cut", meanwhile: false, to: "c", lookAt: "b" },
        { do: "hide", meanwhile: true, object: "prop" },
        step({ do: "fly to", to: "a", speed: null, seconds: 2, ease: "snap" }),
        step({ do: "spin", meanwhile: true, object: "lid", speed: "fast", seconds: 2 }),
        step({ do: "brighten", light: "key", percent: 120, seconds: 1 }),
        step({ do: "fade", meanwhile: true, sound: "hum", percent: 0, seconds: 1 }),
        { do: "stop", meanwhile: false, sound: "hum" },
        { do: "show", meanwhile: false, object: "prop" },
        { do: "fall to", meanwhile: false, to: "b", seconds: null },
        { do: "drop", meanwhile: true, object: "lid", to: "b", seconds: 0.3 },
        step({ do: "slide", direction: "right", speed: "medium", seconds: 1 }),
        { do: "shake", meanwhile: true, speed: "fast", seconds: 0.5 },
        { do: "bounce", meanwhile: false, object: "lid", seconds: 1 },
        { do: "wobble", meanwhile: true, object: "lid", seconds: 1 },
        step({ do: "grow", object: "prop", percent: 200, seconds: 1 }),
        step({ do: "shrink", meanwhile: true, object: "lid", percent: 50, seconds: 1, ease: "linear" }),
        { do: "cue", name: "done" },
      ] },
    { name: "two", world: null, transition: { type: "fade", seconds: 0.5 },
      anchors: [{ name: "a", x: 0, y: 2, z: 8 }, { name: "top", x: 0, y: 6, z: 8 }], objects: [], lights: [], sounds: [],
      camera: { fov: null, at: "a", lookAt: null }, noCuts: true,
      timeline: [step({ do: "rise to", to: "top", speed: "slowly", seconds: null }), { do: "hold", seconds: 1 }] },
  ] };
  const res = call("kinema_compile", { structured: doc }).result.structuredContent;
  assert.deepEqual(res.diagnostics, [], res.script);
  assert.equal(res.ir.scenes.length, 2);
  assert.deepEqual(res.ir.scenes[1].transition, { type: "fade", duration: 0.5 });
  assert.equal(call("kinema_format", { script: res.script }).result.structuredContent.changed, false);
});

test("kinema_format: canonical text, never a change of meaning", () => {
  const messy = '  scene   "x"\n\n\nanchor a   at 0 2 8   # start\ncamera at a\nhold   for 1s\n';
  const out = call("kinema_format", { script: messy }).result.structuredContent;
  assert.deepEqual(out, { script: 'scene "x"\n\nanchor a at 0 2 8 # start\ncamera at a\nhold for 1s\n', changed: true });
  assert.deepEqual(compile(out.script).ir, compile(messy).ir);
  assert.equal(call("kinema_format", {}).error.code, -32602);
});

test("kinema_sample: where everything is, for v0.1 and 1.0 scripts", () => {
  const g = call("kinema_sample", { script: gallery, count: 3 }).result.structuredContent;
  assert.equal(g.ok, true);
  const ir = compile(gallery).ir!;
  assert.equal(g.duration, ir.duration);
  assert.deepEqual(g.samples.map((s: any) => s.time), [0, ir.duration / 2, ir.duration]);
  assert.deepEqual(g.samples[0], { time: 0, scene: ir.scene, camera: { position: ir.anchors[ir.camera.start.position], target: ir.anchors[ir.camera.start.lookAt!], fov: ir.camera.fov } });
  assert.deepEqual(g.events, []);

  const s = call("kinema_sample", { script: showroom, ...V1, times: [0, 6, 13.5, 99] }).result.structuredContent;
  assert.deepEqual(s.scenes, [{ name: "arrival", start: 0, end: 13 }, { name: "detail", start: 13, end: 21 }]);
  assert.deepEqual(s.events, [{ type: "wait", name: "start", time: 0 }, { type: "cue", name: "lights_up", time: 6 }]);
  assert.deepEqual(s.samples[1].objects.door, { position: [3, 1.5, 6], rotation: 0, scale: 100, visible: true });
  assert.deepEqual(s.samples[1].lights, { key: { level: 100 }, rim: { level: 0 } });
  assert.equal(s.samples[1].objects.cover.visible, false);
  assert.deepEqual([s.samples[2].scene, s.samples[2].transition], ["detail", { type: "fade", progress: 0.5 }]);
  assert.equal(s.samples[3].time, 21);
  assert.deepEqual(s.samples[3].sounds.theme, { volume: 0, playing: false, startedAt: null });

  const bad = call("kinema_sample", { script: "scene \"x\"\n" }).result.structuredContent;
  assert.equal(bad.ok, false);
  assert.equal(call("kinema_sample", { script: gallery, count: 1 }).error.code, -32602);
  assert.equal(call("kinema_sample", { script: gallery, times: ["a"] }).error.code, -32602);
});

test("tool names are accepted by every model API (letters, digits, _ and - only)", async () => {
  const { TOOLS } = await import("../src/tools.js");
  for (const tool of TOOLS) assert.match(tool.name, /^[a-zA-Z0-9_-]{1,64}$/);
});

test("1.0: everyday words cover every move, and every statement they write is valid Kinema", () => {
  const words = call("kinema_describe", V1).result.structuredContent.everydayWords;
  assert.deepEqual(words, JSON.parse(read("spec/v1.0/everyday-words.json")));
  // One entry per timeline step of the structured form, so nothing a script can do lacks plain words.
  const verbs = scriptSchema.properties.scenes.items.properties.timeline.items.anyOf.flatMap((s: any) => s.properties.do.enum ?? [s.properties.do.const]);
  assert.deepEqual(words.moves.map((m: any) => m.move).sort(), verbs.sort());
  const head = 'scene "s"\nanchor here at 0 5 8\nanchor there at 0 1 0\nobject ball at here\nlight lamp\nsound song\ncamera at here\ncamera look at there\n';
  const fill = (t: string) => t.replace("<speed>", "slowly").replace("<seconds>", "2").replace("<percent>", "50").replace("<place>", "there")
    .replace("<thing>", "ball").replace("<light>", "lamp").replace("<sound>", "song").replace("<event>", "click").replace("<name>", "now")
    .replace("<left|right>", "left").replace("<up|down>", "down").replace("<in|out>", "in");
  for (const m of words.moves) {
    const line = fill(m.writes);
    assert.doesNotMatch(line, /[<>]/, m.move);
    const res = call("kinema_validate", { ...V1, script: head + line + "\n" }).result.structuredContent;
    assert.deepEqual(res.diagnostics.filter((d: any) => d.severity === "error"), [], line);
    // Plain language: a label, a sentence, several things people say, and none of the jargon the talk rules ban.
    assert.ok(m.label.length <= 32 && m.does.endsWith(".") && m.say.length >= 4, m.move);
    assert.doesNotMatch(`${m.label} ${m.does}`, /\b(IR|anchor|channel|easing|interpolat|keyframe)\b/i, m.move);
  }
  // No phrase leads to two different moves of the same kind.
  for (const kind of ["camera", "object", "light", "sound", "timing"]) {
    const seen = new Map<string, string>();
    for (const m of words.moves.filter((x: any) => x.kind === kind)) for (const phrase of m.say) {
      assert.equal(seen.has(phrase), false, `"${phrase}" is listed for both ${seen.get(phrase)} and ${m.move}`);
      seen.set(phrase, m.move);
    }
  }
  assert.deepEqual(words.speeds.map((s: any) => s.word), ["slowly", "medium", "fast"]);
  assert.ok(words.corrections[0].say.includes("nah") && /undo/i.test(words.corrections[0].means));
  // The request that started this: a fall is a fall.
  assert.equal(words.moves.find((m: any) => m.say.includes("balcony fall")).move, "fall to");
});
