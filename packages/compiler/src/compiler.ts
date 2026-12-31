import { parse } from "@kinema/parser";
import type {
  Program, Statement, Vec3, Speed, Ease, Diagnostic,
} from "@kinema/parser";
import {
  IR, IRMove, CompileResult,
} from "./types.js";
import { DEFAULTS } from "./presets.js";
import { resolveCamera, err, r6, roundAnchors, roundMove } from "./camera.js";
import type { CameraState } from "./camera.js";
import { irSchema } from "./ir-schema.js";
import { validateSchema } from "./validate-schema.js";


// --- Main compiler ---

export function compile(source: string): CompileResult {
  const { program, diagnostics: parseDiags } = parse(source);
  const diagnostics: Diagnostic[] = [...parseDiags];

  if (diagnostics.some(d => d.severity === "error")) {
    return { ok: false, diagnostics };
  }

  const result = compileProgram(program, diagnostics);
  return result;
}

function compileProgram(program: Program, diagnostics: Diagnostic[]): CompileResult {
  // Stage 1: structural + anchors
  const anchors: Record<string, Vec3> = {};
  let sceneName: string | null = null;
  let sceneCount = 0;
  let worldPath: string | undefined;
  let fov = DEFAULTS.FOV;
  let noCuts = false;
  const cameraAtStmts: Extract<Statement, { kind: "camera_at" }>[] = [];

  for (const s of program.statements) {
    switch (s.kind) {
      case "scene":
        sceneName = s.name;
        sceneCount++;
        break;
      case "world":
        worldPath = s.path;
        break;
      case "anchor":
        if (anchors[s.name] !== undefined) {
          diagnostics.push(err("K011", s.line, s.column,
            `Anchor "${s.name}" is declared more than once.`,
            "Rename one of the anchors."));
        } else {
          anchors[s.name] = s.position;
        }
        break;
      case "camera_fov":
        if (s.value < DEFAULTS.FOV_MIN || s.value > DEFAULTS.FOV_MAX) {
          const clamped = Math.max(DEFAULTS.FOV_MIN, Math.min(DEFAULTS.FOV_MAX, s.value));
          diagnostics.push({
            code: "W001", severity: "warning",
            line: s.line, column: s.column,
            message: `FOV ${s.value} is outside [${DEFAULTS.FOV_MIN}, ${DEFAULTS.FOV_MAX}]; clamped to ${clamped}.`,
            suggestedFix: `Use a value between ${DEFAULTS.FOV_MIN} and ${DEFAULTS.FOV_MAX}, e.g. "camera fov ${clamped}".`,
          });
          fov = clamped;
        } else {
          fov = s.value;
        }
        break;
      case "camera_at":
        cameraAtStmts.push(s);
        break;
      case "no_cuts":
        noCuts = true;
        break;
    }
  }

  if (sceneCount !== 1) {
    diagnostics.push(err("K013", 1, 1,
      `A file must contain exactly one "scene" statement.`,
      `Add exactly one "scene \"<name>\"" statement.`));
  }
  if (cameraAtStmts.length === 0) {
    diagnostics.push(err("K003", 1, 1,
      `Missing required "camera at <anchor>" statement.`,
      `Add "camera at <anchor>" before the first move.`));
  }

  if (diagnostics.some(d => d.severity === "error")) {
    return { ok: false, diagnostics };
  }

  // First camera_at wins.
  const cameraAt = cameraAtStmts[0];
  const cameraAtAnchor = cameraAt.anchor;
  if (anchors[cameraAtAnchor] === undefined) {
    diagnostics.push(err("K001", cameraAt.line, cameraAt.column,
      `Unknown anchor "${cameraAtAnchor}".`,
      `Declare "anchor ${cameraAtAnchor} at <x> <y> <z>" or use a declared anchor.`));
  }

  // Initial lookAt: the last camera_look_at / keep_centered declared before
  // the first move. A look-at that appears later takes effect when reached.
  let initialLookAtAnchor: string | null = null;
  for (const s of program.statements) {
    if (s.kind === "camera_look_at" || s.kind === "keep_centered") {
      initialLookAtAnchor = s.anchor;
    } else if (isTimeline(s)) {
      break;
    }
  }
  if (initialLookAtAnchor !== null && anchors[initialLookAtAnchor] === undefined) {
    const s = program.statements.find(x =>
      (x.kind === "camera_look_at" || x.kind === "keep_centered") && x.anchor === initialLookAtAnchor)!;
    diagnostics.push(err("K001", s.line, s.column,
      `Unknown anchor "${initialLookAtAnchor}".`,
      `Declare "anchor ${initialLookAtAnchor} at <x> <y> <z>" or use a declared anchor.`));
  }

  if (diagnostics.some(d => d.severity === "error")) {
    return { ok: false, diagnostics };
  }

  // Stage 2: walk moves
  const state: CameraState = {
    anchors, noCuts,
    position: [...anchors[cameraAtAnchor]] as Vec3,
    lookAt: initialLookAtAnchor ? [...anchors[initialLookAtAnchor]] as Vec3 : null,
  };
  let timeline = 0;
  let moveId = 0;
  const moves: IRMove[] = [];

  for (const s of program.statements) {
    if (s.kind === "camera_look_at" || s.kind === "keep_centered") {
      if (anchors[s.anchor] === undefined) {
        diagnostics.push(err("K001", s.line, s.column,
          `Unknown anchor "${s.anchor}".`,
          `Declare "anchor ${s.anchor} at <x> <y> <z>" or use a declared anchor.`));
        continue;
      }
      if (moves.length > 0) {
        // An instant re-aim is a cut in disguise and has no IR representation.
        diagnostics.push(err("K014", s.line, s.column,
          `"${s.kind === "keep_centered" ? "keep ... centered" : "camera look at"}" must come before the first move.`,
          `Move this line above the first move, or re-aim with "cut to <anchor> look at ${s.anchor}".`));
        continue;
      }
      state.lookAt = [...anchors[s.anchor]] as Vec3;
      continue;
    }
    if (s.kind === "camera_at" || s.kind === "scene" || s.kind === "world"
        || s.kind === "anchor" || s.kind === "camera_fov" || s.kind === "no_cuts") {
      continue;
    }

    // Hold, cut or move: resolved by the camera module shared with the v1.0 compiler.
    const resolved = resolveCamera(s, state, timeline, () => `m${++moveId}`, diagnostics);
    if (resolved) {
      moves.push(resolved.move);
      timeline = resolved.end;
    }
  }

  if (diagnostics.some(d => d.severity === "error")) {
    return { ok: false, diagnostics };
  }

  if (moves.length === 0) {
    diagnostics.push(err("K014", 1, 1,
      `A script needs at least one move, hold or cut.`,
      `Add a move, e.g. "hold for 1s".`));
    return { ok: false, diagnostics };
  }

  const ir: IR = {
    language: "kinema",
    spec: "0.1.0",
    scene: sceneName!,
    ...(worldPath ? { world: worldPath } : {}),
    anchors: roundAnchors(anchors),
    camera: {
      fov,
      start: {
        position: cameraAtAnchor,
        ...(initialLookAtAnchor ? { lookAt: initialLookAtAnchor } : {}),
      },
      moves: moves.map(roundMove),
    },
    ...(noCuts ? { constraints: { noCuts: true } } : {}),
    duration: r6(timeline),
  };

  // The emitter validates its own output; a failure here is a compiler bug.
  const violations = validateSchema(irSchema, ir);
  if (violations.length > 0) {
    throw new Error(`Kinema compiler bug: emitted IR violates ir.schema.json:\n  ${violations.join("\n  ")}`);
  }

  return { ok: true, ir, diagnostics };
}

function isTimeline(s: Statement): boolean {
  return !(s.kind === "scene" || s.kind === "world" || s.kind === "anchor"
    || s.kind === "camera_fov" || s.kind === "camera_at" || s.kind === "camera_look_at"
    || s.kind === "keep_centered" || s.kind === "no_cuts");
}
