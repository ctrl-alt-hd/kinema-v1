// The structured form of a Kinema script (spec/script.schema.json):
// JSON a model can produce under a structured-output constraint. It converts
// to source text line for line; the compiler then checks it like any script.

import { scriptSchema } from "./script-schema.js";
import { validateSchema } from "./validate-schema.js";

export class StructuredScriptError extends Error {
  constructor(public violations: string[]) {
    super(`Not a structured Kinema script:\n  ${violations.join("\n  ")}`);
    this.name = "StructuredScriptError";
  }
}

const IDENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

/** Renders a structured script as canonical Kinema source text. Throws StructuredScriptError when the JSON does not fit the schema. */
export function renderStructured(doc: unknown): string {
  const violations = validateSchema(scriptSchema, doc);
  if (violations.length) throw new StructuredScriptError(violations);
  const bad: string[] = [];
  const id = (value: string, where: string) => {
    if (!IDENT.test(value)) bad.push(`${where}: "${value}" is not a name (letters, digits, _ and -, not starting with a digit or -)`);
    return value;
  };
  const num = (value: number, where: string) => {
    if (!Number.isFinite(value)) bad.push(`${where}: not a finite number`);
    return String(value);
  };
  const text = (value: string, where: string) => {
    if (/[\n\r]/.test(value)) bad.push(`${where}: must be on one line`);
    return `"${value.replace(/"/g, '\\"')}"`;
  };
  const tail = (s: any, where: string) => (s.ease ? ` ${s.ease}` : "");
  const pace = (s: any, where: string) =>
    `${s.speed ? ` ${s.speed}` : ""}${s.seconds !== null && s.seconds !== undefined ? ` for ${num(s.seconds, `${where}/seconds`)}s` : ""}`;

  const lines: string[] = [];
  (doc as any).scenes.forEach((scene: any, i: number) => {
    const at = `/scenes/${i}`;
    if (i > 0) lines.push("");
    lines.push(`scene ${text(scene.name, `${at}/name`)}`);
    if (scene.transition) {
      lines.push(scene.transition.type === "fade"
        ? `transition fade for ${num(scene.transition.seconds ?? NaN, `${at}/transition/seconds`)}s` : "transition cut");
    }
    if (scene.world !== null) lines.push(`world ${text(scene.world, `${at}/world`)}`);
    lines.push("");
    scene.anchors.forEach((a: any, j: number) => {
      const w = `${at}/anchors/${j}`;
      lines.push(`anchor ${id(a.name, `${w}/name`)} at ${num(a.x, `${w}/x`)} ${num(a.y, `${w}/y`)} ${num(a.z, `${w}/z`)}`);
    });
    const subjects: string[] = [];
    scene.objects.forEach((o: any, j: number) => subjects.push(`object ${id(o.name, `${at}/objects/${j}/name`)}${o.at !== null ? ` at ${id(o.at, `${at}/objects/${j}/at`)}` : ""}`));
    scene.lights.forEach((l: any, j: number) => subjects.push(`light ${id(l.name, `${at}/lights/${j}/name`)}${l.percent !== null ? ` at ${num(l.percent, `${at}/lights/${j}/percent`)}%` : ""}`));
    scene.sounds.forEach((s: any, j: number) => subjects.push(`sound ${id(s.name, `${at}/sounds/${j}/name`)}${s.percent !== null ? ` at ${num(s.percent, `${at}/sounds/${j}/percent`)}%` : ""}`));
    if (subjects.length) lines.push("", ...subjects);
    lines.push("");
    if (scene.camera.fov !== null) lines.push(`camera fov ${num(scene.camera.fov, `${at}/camera/fov`)}`);
    lines.push(`camera at ${id(scene.camera.at, `${at}/camera/at`)}`);
    if (scene.camera.lookAt !== null) lines.push(`camera look at ${id(scene.camera.lookAt, `${at}/camera/lookAt`)}`);
    if (scene.noCuts) lines.push("no cuts");
    lines.push("");
    scene.timeline.forEach((s: any, j: number) => {
      const w = `${at}/timeline/${j}`;
      const lead = s.meanwhile ? "meanwhile " : "";
      switch (s.do) {
        case "hold": lines.push(`hold for ${num(s.seconds, `${w}/seconds`)}s`); break;
        case "cue": lines.push(`cue ${id(s.name, `${w}/name`)}`); break;
        case "wait": lines.push(`wait for ${id(s.event, `${w}/event`)}`); break;
        case "cut": lines.push(`${lead}cut to ${id(s.to, `${w}/to`)}${s.lookAt !== null ? ` look at ${id(s.lookAt, `${w}/lookAt`)}` : ""}`); break;
        case "push in": case "pull out": lines.push(`${lead}${s.do}${pace(s, w)}${tail(s, w)}`); break;
        case "orbit": {
          const degrees = s.degrees !== null ? ` by ${num(s.degrees, `${w}/degrees`)} degrees` : "";
          const rising = s.rising ? ` ${s.rising > 0 ? "rising" : "lowering"} ${num(Math.abs(s.rising), `${w}/rising`)} degrees` : "";
          // "right" is what "orbit around" means, so it goes without saying.
          lines.push(`${lead}orbit ${s.direction === "right" ? "" : `${s.direction} `}around ${id(s.around, `${w}/around`)}${degrees}${rising}${pace(s, w)}${tail(s, w)}`);
          break;
        }
        case "loop": lines.push(`${lead}loop ${s.direction} around ${id(s.around, `${w}/around`)}${pace(s, w)}${tail(s, w)}`); break;
        case "pan": case "tilt": case "zoom": lines.push(`${lead}${s.do} ${s.direction}${pace(s, w)}${tail(s, w)}`); break;
        case "fly to": case "rise to": case "descend to": lines.push(`${lead}${s.do} ${id(s.to, `${w}/to`)}${s.lookAt !== null ? ` look at ${id(s.lookAt, `${w}/lookAt`)}` : ""}${pace(s, w)}${tail(s, w)}`); break;
        case "move": lines.push(`${lead}move ${id(s.object, `${w}/object`)} to ${id(s.to, `${w}/to`)}${pace(s, w)}${tail(s, w)}`); break;
        case "spin": lines.push(`${lead}spin ${id(s.object, `${w}/object`)}${pace(s, w)}${tail(s, w)}`); break;
        case "fall to": lines.push(`${lead}fall to ${id(s.to, `${w}/to`)}${pace(s, w)}`); break;
        case "slide": lines.push(`${lead}slide ${s.direction}${pace(s, w)}${tail(s, w)}`); break;
        case "shake": lines.push(`${lead}shake${pace(s, w)}`); break;
        case "drop": lines.push(`${lead}drop ${id(s.object, `${w}/object`)} to ${id(s.to, `${w}/to`)}${pace(s, w)}`); break;
        case "bounce": case "wobble": lines.push(`${lead}${s.do} ${id(s.object, `${w}/object`)}${pace(s, w)}`); break;
        case "grow": case "shrink": lines.push(`${lead}${s.do} ${id(s.object, `${w}/object`)} to ${num(s.percent, `${w}/percent`)}%${pace(s, w)}${tail(s, w)}`); break;
        case "show": case "hide": lines.push(`${lead}${s.do} ${id(s.object, `${w}/object`)}`); break;
        case "dim": case "brighten": lines.push(`${lead}${s.do} ${id(s.light, `${w}/light`)} to ${num(s.percent, `${w}/percent`)}%${pace(s, w)}${tail(s, w)}`); break;
        case "play": case "stop": lines.push(`${lead}${s.do} ${id(s.sound, `${w}/sound`)}`); break;
        case "fade": lines.push(`${lead}fade ${id(s.sound, `${w}/sound`)} to ${num(s.percent, `${w}/percent`)}%${pace(s, w)}${tail(s, w)}`); break;
      }
    });
  });
  if (bad.length) throw new StructuredScriptError(bad);
  // Collapse the blank lines left by empty sections.
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/\n+$/, "") + "\n";
}
