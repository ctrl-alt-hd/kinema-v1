// Kinema 1.0 compiler (draft spec in spec/v1.0). Camera statements are resolved
// by the same module as v0.1, so a v0.1 script directs the camera identically.

import { parseV1 } from "@kinema/parser";
import type { StatementV1, Statement, Vec3, Diagnostic, Ease, Speed } from "@kinema/parser";
import type { IRMove, IRCommon } from "./types.js";
import { PRESETS, DEFAULTS } from "./presets.js";
import { dist, fallDuration, GRAVITY } from "./geometry.js";
import { resolveCamera, isCameraStatement, cameraChannel, notBelow, err, r6, roundAnchors, roundMove } from "./camera.js";
import type { CameraState } from "./camera.js";
import { irSchemaV1 } from "./ir-schema-v1.js";
import { validateSchema } from "./validate-schema.js";

export const PRESETS_V1 = {
  move: { slowly: 0.5, medium: 1.0, fast: 2.0 } as Record<Speed, number>,
  spin: { slowly: 30, medium: 60, fast: 120 } as Record<Speed, number>,
};
export const LIMITS_V1 = { LEVEL_MAX: 400, VOLUME_MAX: 100, SIZE_MAX: 1000 };
/** Fixed shapes of "bounce" and "wobble": the first hop's height, the first swing's angle, and how long one hop or swing takes. */
export const SHAPES_V1 = { BOUNCE_HEIGHT: 0.3, WOBBLE_ANGLE: 15, BEAT: 0.5 };

export interface IRMoveTo extends IRCommon { type: "move_to"; target: string; speed?: Speed; rate?: number; unit: "m/s"; ease: Ease }
export interface IRSpin extends IRCommon { type: "spin"; speed: Speed; rate: number; unit: "deg/s"; ease: Ease }
export interface IRInstant<T extends string> extends IRCommon { type: T; duration: 0 }
export interface IRLevel extends IRCommon { type: "level"; verb: "dim" | "brighten"; from: number; to: number; unit: "%"; ease: Ease }
export interface IRVolume extends IRCommon { type: "volume"; from: number; to: number; unit: "%"; ease: Ease }
export interface IRDrop extends IRCommon { type: "drop_to"; target: string; rate?: number; unit: "m/s2" }
export interface IRBounce extends IRCommon { type: "bounce"; height: number; hops: number; unit: "m" }
export interface IRWobble extends IRCommon { type: "wobble"; angle: number; swings: number; unit: "deg" }
export interface IRScale extends IRCommon { type: "scale"; verb: "grow" | "shrink"; from: number; to: number; unit: "%"; ease: Ease }
export type IRObjectAction = IRMoveTo | IRSpin | IRInstant<"show"> | IRInstant<"hide"> | IRDrop | IRBounce | IRWobble | IRScale;
export type IRLightAction = IRLevel;
export type IRSoundAction = IRInstant<"play"> | IRInstant<"stop"> | IRVolume;

export interface IRScene {
  name: string;
  world?: string;
  start: number;
  end: number;
  duration: number;
  transition: { type: "cut"; duration: 0 } | { type: "fade"; duration: number };
  anchors: Record<string, Vec3>;
  camera: { fov: number; start: { position: string; lookAt?: string }; moves: IRMove[] };
  objects?: Record<string, { at?: string; visible: boolean; actions: IRObjectAction[] }>;
  lights?: Record<string, { level: number; actions: IRLightAction[] }>;
  sounds?: Record<string, { volume: number; actions: IRSoundAction[] }>;
  /** Cues and gates, in source order. */
  events?: { type: "cue" | "wait"; name: string; time: number }[];
  constraints?: { noCuts?: boolean };
}

export interface IRV1 {
  language: "kinema";
  spec: "1.0.0";
  duration: number;
  scenes: IRScene[];
}

export interface CompileResultV1 {
  ok: boolean;
  ir?: IRV1;
  diagnostics: Diagnostic[];
}

type S<K extends StatementV1["kind"]> = Extract<StatementV1, { kind: K }>;
const EPS = 1e-9;
const hasErrors = (d: Diagnostic[]) => d.some(x => x.severity === "error");
const warn = (code: string, s: { line: number; column: number }, message: string, suggestedFix: string): Diagnostic =>
  ({ code, severity: "warning", line: s.line, column: s.column, message, suggestedFix });
const unknownAnchor = (name: string, s: { line: number; column: number }) => err("K001", s.line, s.column,
  `Unknown anchor "${name}".`,
  `Declare "anchor ${name} at <x> <y> <z>" or use a declared anchor.`);

const DECLARATIONS = new Set(["scene", "world", "transition", "anchor", "object", "light", "sound", "camera_fov", "camera_at", "camera_look_at", "keep_centered", "no_cuts"]);
const isTimeline = (s: StatementV1) => !DECLARATIONS.has(s.kind);

export function compileV1(source: string): CompileResultV1 {
  const { program, diagnostics: parseDiags } = parseV1(source);
  const diagnostics: Diagnostic[] = [...parseDiags];
  if (hasErrors(diagnostics)) return { ok: false, diagnostics };

  // Split into scenes.
  const groups: StatementV1[][] = [];
  const stray: StatementV1[] = [];
  for (const s of program.statements) {
    if (s.kind === "scene") groups.push([s]);
    else if (groups.length === 0) stray.push(s);
    else groups[groups.length - 1].push(s);
  }
  if (groups.length === 0 || stray.length > 0) {
    const at = stray[0] ?? { line: 1, column: 1 };
    diagnostics.push(err("K013", groups.length === 0 ? 1 : at.line, groups.length === 0 ? 1 : at.column,
      `A file must begin with a "scene" statement.`,
      `Add "scene \"<name>\"" as the first statement.`));
  }
  const seen = new Set<string>();
  for (const g of groups) {
    const s = g[0] as S<"scene">;
    if (seen.has(s.name)) {
      diagnostics.push(err("K021", s.line, s.column, `Scene "${s.name}" is declared more than once.`, `Rename one of the scenes.`));
    }
    seen.add(s.name);
  }

  const scenes: IRScene[] = [];
  let t = 0;
  groups.forEach((g, i) => {
    const scene = compileScene(g, i, diagnostics);
    if (!scene) return;
    scene.start = r6(t);
    t += scene.duration;
    scene.end = r6(t);
    scenes.push(scene);
  });

  if (hasErrors(diagnostics)) return { ok: false, diagnostics };

  const ir: IRV1 = { language: "kinema", spec: "1.0.0", duration: r6(t), scenes };
  // The emitter validates its own output; a failure here is a compiler bug.
  const violations = validateSchema(irSchemaV1, ir);
  if (violations.length > 0) {
    throw new Error(`Kinema compiler bug: emitted IR violates spec/v1.0/ir.schema.json:\n  ${violations.join("\n  ")}`);
  }
  return { ok: true, ir, diagnostics };
}

type Kind = "object" | "light" | "sound" | "cue";

function compileScene(stmts: StatementV1[], index: number, diagnostics: Diagnostic[]): IRScene | null {
  const errorsBefore = diagnostics.filter(d => d.severity === "error").length;
  const failed = () => diagnostics.filter(d => d.severity === "error").length > errorsBefore;
  const sceneStmt = stmts[0] as S<"scene">;
  // Diagnostics about a scene as a whole point at its "scene" line; in the
  // first scene they keep the v0.1 position (1:1).
  const whole = index === 0 ? { line: 1, column: 1 } : sceneStmt;

  // ---- Stage 1: declarations
  const anchors: Record<string, Vec3> = {};
  let world: string | undefined;
  let fov = DEFAULTS.FOV;
  let noCuts = false;
  let transition: IRScene["transition"] = { type: "cut", duration: 0 };
  let transitionStmt: S<"transition"> | undefined;
  const cameraAts: S<"camera_at">[] = [];
  const names = new Map<string, Kind>();
  const objects = new Map<string, { at?: string; position: Vec3 | null; size: number; actions: IRObjectAction[]; decl: S<"object"> }>();
  const lights = new Map<string, { initial: number; level: number; actions: IRLightAction[] }>();
  const sounds = new Map<string, { initial: number; volume: number; actions: IRSoundAction[] }>();

  const declare = (name: string, kind: Kind, s: { line: number; column: number }): boolean => {
    const existing = names.get(name);
    if (existing) {
      diagnostics.push(err("K018", s.line, s.column,
        existing === kind ? `${cap(kind)} "${name}" is declared more than once.` : `"${name}" is already the name of ${article(existing)} ${existing}.`,
        `Rename one of them.`));
      return false;
    }
    names.set(name, kind);
    return true;
  };
  const clamp = (value: number, max: number, what: string, s: { line: number; column: number }): number => {
    const c = Math.max(0, Math.min(max, value));
    if (c !== value) diagnostics.push(warn("W003", s, `${what} ${value}% is outside [0, ${max}]; clamped to ${c}%.`, `Use a value between 0% and ${max}%.`));
    return c;
  };

  stmts.forEach((s, i) => {
    switch (s.kind) {
      case "world": world = s.path; break;
      case "anchor":
        if (anchors[s.name] !== undefined) {
          diagnostics.push(err("K011", s.line, s.column, `Anchor "${s.name}" is declared more than once.`, "Rename one of the anchors."));
        } else anchors[s.name] = s.position;
        break;
      case "camera_fov":
        if (s.value < DEFAULTS.FOV_MIN || s.value > DEFAULTS.FOV_MAX) {
          const clamped = Math.max(DEFAULTS.FOV_MIN, Math.min(DEFAULTS.FOV_MAX, s.value));
          diagnostics.push(warn("W001", s,
            `FOV ${s.value} is outside [${DEFAULTS.FOV_MIN}, ${DEFAULTS.FOV_MAX}]; clamped to ${clamped}.`,
            `Use a value between ${DEFAULTS.FOV_MIN} and ${DEFAULTS.FOV_MAX}, e.g. "camera fov ${clamped}".`));
          fov = clamped;
        } else fov = s.value;
        break;
      case "camera_at": cameraAts.push(s); break;
      case "no_cuts": noCuts = true; break;
      case "transition":
        if (index === 0) {
          diagnostics.push(err("K020", s.line, s.column, `The first scene cannot have a transition.`, `Remove this line, or move it into a later scene.`));
        } else if (i !== 1 || transitionStmt) {
          diagnostics.push(err("K020", s.line, s.column, `"transition" must directly follow the "scene" line.`, `Move this line to directly after scene "${sceneStmt.name}".`));
        } else if (s.type === "fade" && (s.duration ?? 0) <= 0) {
          diagnostics.push(err("K006", s.line, s.column, `Duration must be greater than zero.`, `Use a positive duration such as "transition fade for 1s", or "transition cut".`));
        } else {
          transitionStmt = s;
          transition = s.type === "fade" ? { type: "fade", duration: r6(s.duration!) } : { type: "cut", duration: 0 };
        }
        break;
      case "object":
        if (declare(s.name, "object", s)) objects.set(s.name, { at: s.at, position: null, size: 100, actions: [], decl: s });
        break;
      case "light":
        if (declare(s.name, "light", s)) {
          const level = clamp(s.level ?? 100, LIMITS_V1.LEVEL_MAX, "Light level", s);
          lights.set(s.name, { initial: level, level, actions: [] });
        }
        break;
      case "sound":
        if (declare(s.name, "sound", s)) {
          const volume = clamp(s.volume ?? 100, LIMITS_V1.VOLUME_MAX, "Volume", s);
          sounds.set(s.name, { initial: volume, volume, actions: [] });
        }
        break;
      case "cue": declare(s.name, "cue", s); break;
    }
  });

  if (cameraAts.length === 0) {
    diagnostics.push(err("K003", whole.line, whole.column,
      index === 0 ? `Missing required "camera at <anchor>" statement.` : `Scene "${sceneStmt.name}" is missing its "camera at <anchor>" statement.`,
      `Add "camera at <anchor>" before the first move.`));
    return null;
  }
  const cameraAt = cameraAts[0];
  if (anchors[cameraAt.anchor] === undefined) diagnostics.push(unknownAnchor(cameraAt.anchor, cameraAt));

  let initialLookAt: string | null = null;
  let initialLookAtStmt: StatementV1 | undefined;
  for (const s of stmts) {
    if (s.kind === "camera_look_at" || s.kind === "keep_centered") { initialLookAt = s.anchor; initialLookAtStmt = s; }
    else if (isTimeline(s)) break;
  }
  if (initialLookAt !== null && anchors[initialLookAt] === undefined) diagnostics.push(unknownAnchor(initialLookAt, initialLookAtStmt!));
  for (const o of objects.values()) {
    if (o.at === undefined) continue;
    if (anchors[o.at] === undefined) diagnostics.push(unknownAnchor(o.at, o.decl));
    else o.position = [...anchors[o.at]] as Vec3;
  }
  if (failed()) return null;

  // ---- Stage 2: the timeline
  const camera: CameraState = {
    anchors, noCuts,
    position: [...anchors[cameraAt.anchor]] as Vec3,
    lookAt: initialLookAt ? [...anchors[initialLookAt]] as Vec3 : null,
  };
  const moves: IRMove[] = [];
  const events: NonNullable<IRScene["events"]> = [];
  const busyUntil = new Map<string, number>();
  let cursor = 0;
  let latest = 0;
  let lead: { start: number } | null = null;
  let moveId = 0;
  let actionId = 0;
  let emitted = 0;

  const subject = <T>(map: Map<string, T>, kind: Kind, name: string, s: StatementV1): T | null => {
    const found = map.get(name);
    if (found) return found;
    const other = names.get(name);
    diagnostics.push(err("K015", s.line, s.column,
      other ? `"${name}" is ${article(other)} ${other}, not ${article(kind)} ${kind}.` : `Unknown ${kind} "${name}".`,
      `Declare "${kind} ${name}" in this scene, or use a declared ${kind}.`));
    return null;
  };
  const positive = (duration: number | undefined, s: StatementV1): boolean => {
    if (duration === undefined || duration > 0) return true;
    diagnostics.push(err("K006", s.line, s.column, `Duration must be greater than zero.`, `Use a positive duration such as "for 1s".`));
    return false;
  };

  for (const s of stmts) {
    if (s.kind === "camera_look_at" || s.kind === "keep_centered") {
      if (anchors[s.anchor] === undefined) { diagnostics.push(unknownAnchor(s.anchor, s)); continue; }
      if (emitted > 0) {
        // An instant re-aim is a cut in disguise and has no IR representation.
        diagnostics.push(err("K014", s.line, s.column,
          `"${s.kind === "keep_centered" ? "keep ... centered" : "camera look at"}" must come before the first move.`,
          `Move this line above the first move, or re-aim with "cut to <anchor> look at ${s.anchor}".`));
        continue;
      }
      camera.lookAt = [...anchors[s.anchor]] as Vec3;
      continue;
    }
    if (!isTimeline(s)) continue;

    if (s.kind === "cue") { events.push({ type: "cue", name: s.name, time: r6(cursor) }); lead = null; emitted++; continue; }
    if (s.kind === "wait") { events.push({ type: "wait", name: s.event, time: r6(cursor) }); lead = null; emitted++; continue; }
    if (s.kind === "hold") {
      const r = resolveCamera(s as Statement, camera, cursor, () => `m${++moveId}`, diagnostics);
      if (r) { moves.push(r.move); cursor = r.end; latest = Math.max(latest, cursor); emitted++; }
      lead = null;
      continue;
    }

    // An action. Where does it start?
    const meanwhile = "meanwhile" in s && s.meanwhile === true;
    if (meanwhile && !lead) {
      diagnostics.push(err("K017", s.line, s.column,
        `"meanwhile" has no action to accompany.`,
        `Put this line directly after the action it should run alongside, or remove "meanwhile".`));
      continue;
    }
    const start = meanwhile ? lead!.start : cursor;
    // Actions reach each channel in start order, so one comparison detects an overlap.
    const free = (channel: string, what: string): boolean => {
      const until = busyUntil.get(channel) ?? 0;
      if (start >= until - EPS) return true;
      diagnostics.push(err("K016", s.line, s.column,
        `${what} is still busy until ${r6(until)}s; this action would start at ${r6(start)}s.`,
        meanwhile ? `Remove "meanwhile" so the actions run one after the other, or shorten the earlier action.`
          : `Add "hold for ${r6(until - start)}s" before this line, or shorten the earlier action.`));
      return false;
    };
    const done = (channel: string, end: number) => {
      busyUntil.set(channel, Math.max(busyUntil.get(channel) ?? 0, end));
      latest = Math.max(latest, end);
      emitted++;
      if (!meanwhile) { cursor = end; lead = { start }; }
    };
    const common = (duration: number) => ({ start, end: start + duration });

    if (isCameraStatement(s)) {
      const channel = `camera:${cameraChannel(s.kind)}`;
      if (!free(channel, s.kind === "zoom" ? "The camera's zoom" : s.kind === "shake" ? "The camera's shake" : "The camera")) continue;
      const r = resolveCamera(s, camera, start, () => `m${++moveId}`, diagnostics);
      if (r) { moves.push(r.move); done(channel, r.end); }
      continue;
    }

    switch (s.kind) {
      case "move_object": {
        const o = subject(objects, "object", s.object, s);
        if (!o) break;
        if (anchors[s.target] === undefined) { diagnostics.push(unknownAnchor(s.target, s)); break; }
        if (s.speed !== undefined && s.duration !== undefined) {
          diagnostics.push(err("K007", s.line, s.column, `"move" takes either a speed or "for <duration>", not both.`, `Remove one of the speed or duration.`));
          break;
        }
        if (!positive(s.duration, s)) break;
        const channel = `object:${s.object}:position`;
        if (!free(channel, `Object "${s.object}"`)) break;
        let duration: number;
        let rate: number | undefined;
        if (s.duration !== undefined) duration = s.duration;
        else {
          if (!o.position) {
            diagnostics.push(err("K019", s.line, s.column,
              `The position of object "${s.object}" is not known, so a speed cannot give a duration.`,
              `Declare "object ${s.object} at <anchor>", or give the move a duration, e.g. "move ${s.object} to ${s.target} for 2s".`));
            break;
          }
          rate = PRESETS_V1.move[s.speed!];
          duration = dist(o.position, anchors[s.target]) / rate;
          if (duration < EPS) {
            diagnostics.push(err("K006", s.line, s.column, `Duration must be greater than zero.`, `Object "${s.object}" is already at "${s.target}"; remove this move.`));
            break;
          }
        }
        o.position = [...anchors[s.target]] as Vec3;
        o.actions.push(roundMove({
          id: `a${++actionId}`, type: "move_to", target: s.target,
          ...(rate !== undefined ? { speed: s.speed!, rate } : {}),
          unit: "m/s", duration, ease: s.ease, ...common(duration),
        }));
        done(channel, start + duration);
        break;
      }
      case "spin": {
        const o = subject(objects, "object", s.object, s);
        if (!o || !positive(s.duration, s)) break;
        const channel = `object:${s.object}:rotation`;
        if (!free(channel, `The rotation of object "${s.object}"`)) break;
        o.actions.push(roundMove({
          id: `a${++actionId}`, type: "spin", speed: s.speed, rate: PRESETS_V1.spin[s.speed],
          unit: "deg/s", duration: s.duration, ease: s.ease, ...common(s.duration),
        }));
        done(channel, start + s.duration);
        break;
      }
      case "drop_object": {
        const o = subject(objects, "object", s.object, s);
        if (!o) break;
        if (anchors[s.target] === undefined) { diagnostics.push(unknownAnchor(s.target, s)); break; }
        if (!positive(s.duration, s)) break;
        const channel = `object:${s.object}:position`;
        if (!free(channel, `Object "${s.object}"`)) break;
        if (o.position && o.position[1] - anchors[s.target][1] < EPS) { diagnostics.push(notBelow("drop", `Object "${s.object}"`, s.target, s)); break; }
        if (!o.position && s.duration === undefined) {
          diagnostics.push(err("K019", s.line, s.column,
            `The position of object "${s.object}" is not known, so gravity cannot give the drop a duration.`,
            `Declare "object ${s.object} at <anchor>", or give the drop a duration, e.g. "drop ${s.object} to ${s.target} for 1s".`));
          break;
        }
        const duration = s.duration ?? fallDuration(o.position![1] - anchors[s.target][1]);
        o.position = [...anchors[s.target]] as Vec3;
        o.actions.push(roundMove({
          id: `a${++actionId}`, type: "drop_to", target: s.target,
          ...(s.duration === undefined ? { rate: GRAVITY } : {}),
          unit: "m/s2", duration, ...common(duration),
        }));
        done(channel, start + duration);
        break;
      }
      case "bounce":
      case "wobble": {
        const o = subject(objects, "object", s.object, s);
        if (!o || !positive(s.duration, s)) break;
        const bounce = s.kind === "bounce";
        const channel = `object:${s.object}:${bounce ? "position" : "rotation"}`;
        if (!free(channel, bounce ? `Object "${s.object}"` : `The rotation of object "${s.object}"`)) break;
        // One hop or swing per beat, and at least one.
        const count = Math.max(1, Math.round(s.duration / SHAPES_V1.BEAT));
        o.actions.push(roundMove(bounce
          ? { id: `a${++actionId}`, type: "bounce", height: SHAPES_V1.BOUNCE_HEIGHT, hops: count, unit: "m", duration: s.duration, ...common(s.duration) }
          : { id: `a${++actionId}`, type: "wobble", angle: SHAPES_V1.WOBBLE_ANGLE, swings: count, unit: "deg", duration: s.duration, ...common(s.duration) }));
        done(channel, start + s.duration);
        break;
      }
      case "scale_object": {
        const o = subject(objects, "object", s.object, s);
        if (!o || !positive(s.duration, s)) break;
        const channel = `object:${s.object}:size`;
        if (!free(channel, `The size of object "${s.object}"`)) break;
        const to = clamp(s.to, LIMITS_V1.SIZE_MAX, "Size", s);
        if ((s.verb === "shrink" && to > o.size) || (s.verb === "grow" && to < o.size)) {
          const other = s.verb === "grow" ? "shrink" : "grow";
          diagnostics.push(warn("W004", s,
            `"${s.verb}" makes object "${s.object}" ${s.verb === "grow" ? "smaller" : "bigger"}: from ${o.size}% to ${to}%.`,
            `Use "${other} ${s.object} to ${to}% for ${s.duration}s".`));
        }
        o.actions.push(roundMove({
          id: `a${++actionId}`, type: "scale", verb: s.verb, from: o.size, to,
          unit: "%", duration: s.duration, ease: s.ease, ...common(s.duration),
        }));
        o.size = to;
        done(channel, start + s.duration);
        break;
      }
      case "show":
      case "hide": {
        const o = subject(objects, "object", s.object, s);
        if (!o) break;
        const channel = `object:${s.object}:visibility`;
        if (!free(channel, `The visibility of object "${s.object}"`)) break;
        o.actions.push(roundMove({ id: `a${++actionId}`, type: s.kind, duration: 0, ...common(0) }));
        done(channel, start);
        break;
      }
      case "light_level": {
        const l = subject(lights, "light", s.light, s);
        if (!l || !positive(s.duration, s)) break;
        const channel = `light:${s.light}:level`;
        if (!free(channel, `Light "${s.light}"`)) break;
        const to = clamp(s.to, LIMITS_V1.LEVEL_MAX, "Light level", s);
        if ((s.verb === "dim" && to > l.level) || (s.verb === "brighten" && to < l.level)) {
          const other = s.verb === "dim" ? "brighten" : "dim";
          diagnostics.push(warn("W004", s,
            `"${s.verb}" ${s.verb === "dim" ? "raises" : "lowers"} light "${s.light}" from ${l.level}% to ${to}%.`,
            `Use "${other} ${s.light} to ${to}% for ${s.duration}s".`));
        }
        l.actions.push(roundMove({
          id: `a${++actionId}`, type: "level", verb: s.verb, from: l.level, to,
          unit: "%", duration: s.duration, ease: s.ease, ...common(s.duration),
        }));
        l.level = to;
        done(channel, start + s.duration);
        break;
      }
      case "play":
      case "stop": {
        const snd = subject(sounds, "sound", s.sound, s);
        if (!snd) break;
        const channel = `sound:${s.sound}:playback`;
        if (!free(channel, `Sound "${s.sound}"`)) break;
        snd.actions.push(roundMove({ id: `a${++actionId}`, type: s.kind, duration: 0, ...common(0) }));
        done(channel, start);
        break;
      }
      case "fade_sound": {
        const snd = subject(sounds, "sound", s.sound, s);
        if (!snd || !positive(s.duration, s)) break;
        const channel = `sound:${s.sound}:volume`;
        if (!free(channel, `The volume of sound "${s.sound}"`)) break;
        const to = clamp(s.to, LIMITS_V1.VOLUME_MAX, "Volume", s);
        snd.actions.push(roundMove({
          id: `a${++actionId}`, type: "volume", from: snd.volume, to,
          unit: "%", duration: s.duration, ease: s.ease, ...common(s.duration),
        }));
        snd.volume = to;
        done(channel, start + s.duration);
        break;
      }
    }
  }

  if (failed()) return null;
  if (emitted === 0) {
    diagnostics.push(err("K014", whole.line, whole.column,
      index === 0 ? `A script needs at least one move, hold or cut.` : `Scene "${sceneStmt.name}" needs at least one action or hold.`,
      `Add a move, e.g. "hold for 1s".`));
    return null;
  }
  const duration = r6(Math.max(cursor, latest));
  // Read back through a widened reference: the assignments above happen inside a callback.
  const fade = (transition as IRScene["transition"]).duration;
  if (fade > duration + EPS) {
    diagnostics.push(err("K020", transitionStmt!.line, transitionStmt!.column,
      `The fade (${fade}s) is longer than scene "${sceneStmt.name}" (${duration}s).`,
      `Use "transition fade for ${duration}s" or shorter, or make the scene longer.`));
    return null;
  }

  const mapOf = <T, U>(m: Map<string, T>, f: (v: T) => U) => Object.fromEntries([...m].map(([k, v]) => [k, f(v)]));
  return {
    name: sceneStmt.name,
    ...(world ? { world } : {}),
    start: 0, end: 0, duration,
    transition,
    anchors: roundAnchors(anchors),
    camera: {
      fov,
      start: { position: cameraAt.anchor, ...(initialLookAt ? { lookAt: initialLookAt } : {}) },
      moves: moves.map(roundMove),
    },
    ...(objects.size ? { objects: mapOf(objects, o => ({ ...(o.at ? { at: o.at } : {}), visible: true, actions: o.actions })) } : {}),
    ...(lights.size ? { lights: mapOf(lights, l => ({ level: l.initial, actions: l.actions })) } : {}),
    ...(sounds.size ? { sounds: mapOf(sounds, x => ({ volume: x.initial, actions: x.actions })) } : {}),
    ...(events.length ? { events } : {}),
    ...(noCuts ? { constraints: { noCuts: true } } : {}),
  };
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const article = (kind: string) => (kind === "object" ? "an" : "a");
