// The Kinema tools. Pure functions of their arguments: no file system, no
// network, no state.
//
// Every tool that reads a script takes an optional "version": "0.1" (the
// default, the released language) or "1.0" (the draft in spec/v1.0).

import { compile, compileV1, irSchema, irSchemaV1, scriptSchema, renderStructured, StructuredScriptError } from "@kinema/compiler";
import { formatSource } from "@kinema/parser";
import { createSamplerV1 } from "@kinema/runtime";
import { REFERENCE, REFERENCE_V1, EVERYDAY_WORDS } from "./reference.js";

export const LANGUAGE_VERSION = "0.1";
export const IR_VERSION = "0.1.0";
export const DRAFT_LANGUAGE_VERSION = "1.0";
export const DRAFT_IR_VERSION = "1.0.0";

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run(args: Record<string, unknown>): unknown;
}

export class InvalidArguments extends Error {}

const version = {
  type: "string", enum: ["0.1", "1.0"],
  description: 'Language version. "0.1" (default): camera only. "1.0" (draft): adds objects, lights, audio, meanwhile, cues, waits and scenes.',
};
const script = { type: "string", description: "Kinema source text." };
const structured = {
  type: "object",
  description: 'A script in structured (JSON) form, as an alternative to "script". Its schema is kinema_describe({version: "1.0"}).scriptSchema. Always 1.0.',
};
const scriptInput = {
  type: "object",
  properties: { script, structured, version },
  additionalProperties: false,
};
const versionInput = { type: "object", properties: { version }, additionalProperties: false };

type Version = "0.1" | "1.0";
function versionOf(args: Record<string, unknown>): Version {
  if (args.version === undefined) return args.structured !== undefined ? "1.0" : "0.1";
  if (args.version !== "0.1" && args.version !== "1.0") throw new InvalidArguments('"version" must be "0.1" or "1.0".');
  if (args.structured !== undefined && args.version !== "1.0") throw new InvalidArguments('"structured" scripts are always version "1.0".');
  return args.version;
}
/** The script to work on, as source text: given directly, or rendered from the structured form. */
function sourceOf(args: Record<string, unknown>): string {
  if (args.structured !== undefined) {
    if (args.script !== undefined) throw new InvalidArguments('Give "script" or "structured", not both.');
    try {
      return renderStructured(args.structured);
    } catch (e) {
      if (e instanceof StructuredScriptError) throw new InvalidArguments(e.message);
      throw e;
    }
  }
  if (typeof args.script !== "string") throw new InvalidArguments('"script" must be a string of Kinema source.');
  return args.script;
}
const compileFor = (v: Version, source: string) => (v === "1.0" ? compileV1(source) : compile(source));
/** When the script arrived in structured form, diagnostics refer to lines of this rendered text. */
const rendered = (args: Record<string, unknown>, source: string) => (args.structured !== undefined ? { script: source } : {});

const RULES = [
  "One statement per line. # starts a comment.",
  "Start with: scene \"<name>\". Declare every anchor before using it: anchor <name> at <x> <y> <z>.",
  "Set the camera before the first move: camera at <anchor>, then camera look at <anchor> (or keep <anchor> centered).",
  "Relative moves (push in, pull out, orbit around, pan, tilt, zoom) need a speed (slowly | medium | fast) and a duration: for <N>s.",
  "Absolute moves (fly to, rise to, descend to) take a speed or a duration, never both.",
  "hold for <N>s waits. cut to <anchor> [look at <anchor>] is instantaneous and takes no duration.",
  "The look-at target can only change through cut ... look at, pan and tilt once the first move has run.",
  "Never write coordinates, angles or timestamps in moves. Name anchors and let the compiler do the math.",
  "After writing a script, call kinema_validate and apply each suggestedFix until there are no errors.",
];
const RULES_V1 = [
  ...RULES.slice(0, 8),
  "Statements run one after another. Start a line with meanwhile to run it together with the action above it; it starts when that action starts.",
  "Two actions on the same thing must not overlap: the camera's position and aim, the camera's zoom, one object's position, its rotation, one light's level, one sound's volume.",
  "Declare what you direct before the timeline: object <name> [at <anchor>], light <name> [at <N>%], sound <name> [at <N>%]. Kinema does not create them; the world provides them by name.",
  "Objects: move <object> to <anchor> <speed> | for <N>s, spin <object> <speed> for <N>s, show <object>, hide <object>.",
  "Falls: fall to <anchor> (camera) and drop <object> to <anchor> go to a LOWER anchor and are timed by gravity; add for <N>s to set the length. They take no speed and no ease.",
  "More camera: slide left|right <speed> for <N>s moves sideways without turning. shake <speed> for <N>s shakes and settles back; it may run meanwhile with any camera move.",
  "More objects: bounce <object> for <N>s, wobble <object> for <N>s, grow | shrink <object> to <N>% for <N>s (100% is its normal size).",
  "Lights: dim | brighten <light> to <N>% for <N>s. Sounds: play <sound>, stop <sound>, fade <sound> to <N>% for <N>s.",
  "cue <name> marks a moment for the host application. wait for <event> stops until the host signals that event.",
  "A file may hold several scenes. Each needs its own anchors, declarations and camera at. A scene after the first may begin with transition cut or transition fade for <N>s.",
  "The new words (object, light, sound, move, spin, show, hide, dim, brighten, play, stop, fade, meanwhile, cue, wait, transition, fall, slide, shake, drop, bounce, wobble, grow, shrink) cannot be used as names.",
  "When a person asks in their own words, use everydayWords: match what they say to a move, never ask them to use a Kinema word, and follow its talk rules.",
  "After writing a script, call kinema_validate with version \"1.0\" and apply each suggestedFix until there are no errors.",
];

export const TOOLS: ToolDefinition[] = [
  {
    name: "kinema_describe",
    description: "Describe the Kinema language: authoring rules, the full grammar (EBNF), speed presets, " +
      "every diagnostic code, and the IR JSON Schema. Call this once before writing Kinema.",
    inputSchema: versionInput,
    run: args => (versionOf(args) === "1.0" ? {
      language: "kinema",
      version: DRAFT_LANGUAGE_VERSION,
      status: "draft",
      irVersion: DRAFT_IR_VERSION,
      summary: "Kinema describes how a scene unfolds in space and time as readable directions: camera, objects, lights and " +
        "sound, with cues and waits for interaction. It compiles to a deterministic IR that a runtime plays back.",
      rules: RULES_V1,
      grammar: REFERENCE_V1.grammar,
      presets: REFERENCE_V1.presets,
      errors: REFERENCE_V1.errors,
      irSchema: irSchemaV1,
      scriptSchema,
      everydayWords: EVERYDAY_WORDS,
    } : {
      language: "kinema",
      version: LANGUAGE_VERSION,
      irVersion: IR_VERSION,
      summary: "Kinema describes camera choreography for a 3D scene as readable shot directions. " +
        "It compiles to a deterministic IR that a runtime plays back.",
      rules: RULES,
      grammar: REFERENCE.grammar,
      presets: REFERENCE.presets,
      errors: REFERENCE.errors,
      irSchema,
    }),
  },
  {
    name: "kinema_validate",
    description: "Check a Kinema script. Returns ok plus diagnostics, each with code, severity, line, column, " +
      "message and a suggestedFix. Warnings do not make a script invalid.",
    inputSchema: scriptInput,
    run: args => {
      const v = versionOf(args);
      const source = sourceOf(args);
      const result = compileFor(v, source);
      return { ok: result.ok, diagnostics: result.diagnostics, ...rendered(args, source) };
    },
  },
  {
    name: "kinema_compile",
    description: "Compile a Kinema script to its IR (JSON). Returns ok, the IR when ok is true, and diagnostics. " +
      "The same script always compiles to the same IR.",
    inputSchema: scriptInput,
    run: args => {
      const v = versionOf(args);
      const source = sourceOf(args);
      const result = compileFor(v, source);
      return result.ok
        ? { ok: true, ir: result.ir, diagnostics: result.diagnostics, ...rendered(args, source) }
        : { ok: false, diagnostics: result.diagnostics, ...rendered(args, source) };
    },
  },
  {
    name: "kinema_examples",
    description: "Return complete, valid Kinema scripts to learn the style from.",
    inputSchema: versionInput,
    run: args => ({ examples: (versionOf(args) === "1.0" ? REFERENCE_V1 : REFERENCE).examples }),
  },
  {
    name: "kinema_format",
    description: "Return a script as canonical Kinema source text: one statement per line, single spaces. " +
      "Also converts a structured (JSON) script to source text. Formatting never changes what a script means.",
    inputSchema: { type: "object", properties: { script, structured }, additionalProperties: false },
    run: args => {
      const source = sourceOf(args);
      const formatted = formatSource(source);
      return { script: formatted, changed: args.structured !== undefined || formatted !== source };
    },
  },
  {
    name: "kinema_sample",
    description: "Play a script in your head: returns where everything is at the times you ask for " +
      "(camera position, target and field of view; each object, light and sound). " +
      "Use it to check that a script does what was asked before handing it over.",
    inputSchema: {
      type: "object",
      properties: {
        script, structured, version,
        times: { type: "array", items: { type: "number" }, maxItems: 200, description: "Times in seconds from the start. Omit to get `count` evenly spaced samples." },
        count: { type: "integer", minimum: 2, maximum: 200, description: "Number of evenly spaced samples from start to end when `times` is omitted. Default 9." },
      },
      additionalProperties: false,
    },
    run: args => {
      const v = versionOf(args);
      const source = sourceOf(args);
      const result = compileFor(v, source);
      if (!result.ok) return { ok: false, diagnostics: result.diagnostics, ...rendered(args, source) };
      const sampler = createSamplerV1(result.ir!);
      let times: number[];
      if (args.times !== undefined) {
        if (!Array.isArray(args.times) || args.times.length > 200 || !args.times.every(t => typeof t === "number" && Number.isFinite(t))) {
          throw new InvalidArguments('"times" must be an array of at most 200 numbers.');
        }
        times = args.times as number[];
      } else {
        const count = args.count ?? 9;
        if (typeof count !== "number" || !Number.isInteger(count) || count < 2 || count > 200) throw new InvalidArguments('"count" must be a whole number from 2 to 200.');
        times = Array.from({ length: count }, (_, i) => round((sampler.duration * i) / (count - 1)));
      }
      return {
        ok: true,
        duration: sampler.duration,
        scenes: sampler.scenes,
        events: [...sampler.cues.map(c => ({ type: "cue", name: c.name, time: c.time, order: c.order })),
          ...sampler.waits.map(w => ({ type: "wait", name: w.name, time: w.time, order: w.order }))]
          .sort((a, b) => a.order - b.order).map(({ order: _order, ...e }) => e),
        samples: times.map(time => {
          const s = sampler.sampleAt(time);
          return roundAll({
            time: Math.min(Math.max(time, 0), sampler.duration), scene: s.scene, camera: s.camera,
            ...(Object.keys(s.objects).length ? { objects: s.objects } : {}),
            ...(Object.keys(s.lights).length ? { lights: s.lights } : {}),
            ...(Object.keys(s.sounds).length ? { sounds: s.sounds } : {}),
            ...(s.transition ? { transition: s.transition } : {}),
          });
        }),
        diagnostics: result.diagnostics,
        ...rendered(args, source),
      };
    },
  },
];

const round = (n: number) => Math.round(n * 1e6) / 1e6;
/** Six decimals throughout, so samples are short and stable to read. */
function roundAll<T>(value: T): T {
  if (typeof value === "number") return round(value) as T;
  if (Array.isArray(value)) return value.map(roundAll) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, roundAll(v)])) as T;
  return value;
}
