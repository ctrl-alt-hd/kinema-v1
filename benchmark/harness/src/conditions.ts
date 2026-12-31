// The two conditions every prompt is run under, and the instructions for each.
//   kinema: the model writes a Kinema script.
//   three:  the model writes raw Three.js code.
// Both get the same scene, the same shot description and the same conventions.

import { readFileSync } from "node:fs";
import type { BenchPrompt, PromptSet } from "./prompts.js";

export type Condition = "kinema" | "three";
export const CONDITIONS: Condition[] = ["three", "kinema"];

// The published drop-in prompts, read from the docs so the benchmark tests what users are told to use.
const aiUsage = readFileSync(new URL("../../../docs/ai-usage.md", import.meta.url), "utf8");
function dropIn(heading: string): string {
  const at = aiUsage.indexOf(`\n${heading}\n`);
  const m = at === -1 ? null : /```text\n([\s\S]*?)```/.exec(aiUsage.slice(at));
  if (!m) throw new Error(`docs/ai-usage.md: "${heading}" not found`);
  return m[1].trim();
}
export const KINEMA_SYSTEM = dropIn("## Drop-in system prompt");
export const KINEMA_SYSTEM_V1 = dropIn("## Drop-in system prompt (draft 1.0)");

const CAMERA_CONVENTIONS = `- Units are meters, seconds and degrees. Y is up. The default field of view is 50 degrees.
- Speeds: "slowly" / "medium" / "fast" mean
    push in, pull out: 0.05 / 0.10 / 0.20 of the camera-to-target distance per second
    orbit: 10 / 20 / 40 degrees per second      pan: 7.5 / 15 / 30 degrees per second
    tilt: 5 / 10 / 20 degrees per second        zoom: 2.5 / 5 / 10 degrees of FOV per second
    fly, rise, descend: 0.5 / 1.0 / 2.0 meters per second
- Easing: every move uses smoothstep, p = u*u*(3 - 2*u) for u from 0 to 1, unless the description says
  linear (p = u), easing in (p = u^3), easing out (p = 1 - (1-u)^3) or snap (p = 1 for u > 0).
- The camera always looks at its current look-at target.
- push in / pull out: move along the line to the look-at target by rate * seconds of the distance at the
  start of the move.
- orbit: rotate the camera position about the vertical axis through the named anchor, counter-clockwise
  seen from above, keeping its height. Total angle is rate * seconds.
- pan / tilt: the camera stays in place and the look-at target rotates around it, keeping its distance.
  Pan left turns the view to the camera's left (about the vertical axis); tilt up raises it.
- zoom in / out: decrease / increase the FOV by rate * seconds, kept within 10 to 120 degrees.
- fly to, rise to, descend to: move in a straight line to the anchor. With a speed and no duration, the
  duration is distance / speed.
- hold: nothing changes. cut: the camera jumps instantly to the anchor (and to a new look-at target if
  one is given); a cut takes no time.`;

export const THREE_SYSTEM = `You write camera animation code for Three.js. Output only JavaScript in one code block.

Define exactly this function, with no imports and no other top-level side effects:

function createShot(THREE, anchors) {
  // anchors: object mapping anchor name -> THREE.Vector3
  return {
    duration,                 // total length of the shot in seconds
    update(camera, t) { }     // pose a THREE.PerspectiveCamera for time t (0 <= t <= duration)
  };
}

update must set camera.position, the camera orientation (for example with camera.lookAt) and camera.fov.
It must be a pure function of t: it can be called with any t, in any order.

Conventions for shot descriptions:
${CAMERA_CONVENTIONS}
- Moves run one after another, each starting where the previous one ended.`;

export const THREE_SYSTEM_V1 = `You write scene animation code for Three.js. Output only JavaScript in one code block.

Define exactly this function, with no imports and no other top-level side effects:

function createShot(THREE, world) {
  // world.camera:  THREE.PerspectiveCamera
  // world.anchors: anchor name -> THREE.Vector3
  // world.objects: object name -> THREE.Object3D   (animate position, rotation.y and visible)
  // world.lights:  light name  -> THREE.Light      (animate intensity; 1 means 100%)
  // world.sounds:  sound name  -> { playing: boolean, volume: number }   (volume 1 means 100%)
  return {
    duration,                 // total length of the shot in seconds
    update(t) { },            // put the whole world in its state for time t (0 <= t <= duration)
    events: []                // [{ type: "cue" | "wait", name, time }], times in seconds from the start
  };
}

Before every call to update, each object is put back at its starting anchor, unrotated and visible, each
light at intensity 1, and each sound not playing at volume 1. update must then set everything that differs
from that at time t, and must always set world.camera's position, orientation (for example with lookAt)
and fov. It must be a pure function of t: it can be called with any t, in any order.

Conventions for shot descriptions:
${CAMERA_CONVENTIONS}
- Objects: "move <object> to <anchor>" is a straight line to the anchor; "slowly" / "medium" / "fast" mean
  0.5 / 1.0 / 2.0 meters per second, and the duration is then distance / speed. "spin" turns the object
  about the vertical axis, counter-clockwise seen from above (increasing rotation.y), at 30 / 60 / 120
  degrees per second. "hide" and "show" set visible instantly.
- Lights: "dim" / "brighten <light> to N% over S seconds" changes intensity from its current value to
  N / 100. A light "starts at N%" when its intensity is N / 100 from the start of the scene.
- Sounds: "start" sets playing to true and "stop" sets it to false, instantly. "fade <sound> to N%" changes
  volume to N / 100; it does not stop the sound. A sound "set to N% volume" has that volume from the start
  of the scene.
- Object moves, spins, light changes and volume fades are eased like camera moves: smoothstep unless the
  description says otherwise.
- Steps run one after another, each starting when the previous one ended and continuing from the state it
  left. A step introduced by "At the same time," instead starts when the most recent step NOT introduced
  that way started, and does not delay the steps after it. Instant steps (hide, show, start, stop, cut)
  take no time. The shot lasts until every step has finished.
- "Mark a cue named X" adds { type: "cue", name: "X", time } to events, and "Wait for the event X" adds
  { type: "wait", name: "X", time }; the time is the point the sequence has reached, that is, when the
  most recent step not introduced by "At the same time," ended. Neither takes any time.
- A shot of several scenes plays them in order, joined by cuts, and t runs over the whole shot. Every
  scene starts with the camera as its description says and with every object, light and sound in its
  starting state; a sound stops when its scene ends. Event times count from the start of the shot.`;

export function systemPrompt(condition: Condition, set: PromptSet): string {
  if (condition === "kinema") return set === "1.0" ? KINEMA_SYSTEM_V1 : KINEMA_SYSTEM;
  return set === "1.0" ? THREE_SYSTEM_V1 : THREE_SYSTEM;
}

export function userPrompt(condition: Condition, prompt: BenchPrompt): string {
  const anchors = prompt.anchorLines.join("\n");
  if (prompt.set === "0.1") {
    return condition === "kinema"
      ? `Scene anchors (declare exactly these):\n${anchors}\n\nShot: ${prompt.text}`
      : `Scene anchors (name at x y z):\n${anchors}\n\nShot: ${prompt.text}`;
  }
  const subjects = prompt.subjectLines.join("\n");
  return condition === "kinema"
    ? `Scene anchors (declare exactly these, in every scene):\n${anchors}\n\nThe world has these objects, lights and sounds (declare the ones a scene uses, with the starting level or volume the shot gives):\n${subjects}\n\nShot: ${prompt.text}`
    : `Scene anchors (name at x y z):\n${anchors}\n\nThe world has these objects (with their starting anchor), lights and sounds:\n${subjects}\n\nShot: ${prompt.text}`;
}

/** The first fenced code block of a reply, or the whole reply when there is none. */
export function extractCode(reply: string): string {
  const m = /```[a-zA-Z]*\n([\s\S]*?)```/.exec(reply);
  return (m ? m[1] : reply).trim() + "\n";
}
