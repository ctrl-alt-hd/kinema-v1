// The builder's model: a short list of steps, each a move picked with buttons, and the Kinema script
// that list stands for. No DOM here, so it is tested on its own.
//
// The moves, their labels and the statement each one writes come from spec/everyday-words.json:
// the same list AI tools use to understand people. A step fills in the blanks of a statement.

import { PRESETS } from "@kinema/compiler";

export type Speed = "slowly" | "medium" | "fast";

export interface Move {
  kind: "camera" | "object" | "light" | "sound" | "timing";
  move: string;
  /** The statement, with blanks: "drop <thing> to <place>". */
  writes: string;
  label: string;
  does: string;
  say: string[];
}
export interface Words {
  moves: Move[];
  speeds: { word: Speed; label: string; say: string[] }[];
  together: { label: string };
}

/** What the playground's world offers, under names a script can use. */
export interface Choice { id: string; label: string }
export interface Place extends Choice { at: [number, number, number]; /** Seen from here the picture is at an angle: only for a camera, and one that looks at a point of it. */ turned?: true }
export interface Thing extends Choice { home: string }
export interface World {
  places: Place[]; things: Thing[]; lights: Choice[]; sounds: Choice[];
  /** Only these moves are offered. Default: all of them. */
  moves?: string[];
  /** What the camera can look at, where that is not simply the places. For a flat picture: first straight ahead, then points on the picture. */
  lookAts?: Place[];
  /** Named points a script needs but nobody picks: where each thing starts, for a flat picture. */
  hidden?: Place[];
  /** Where a thing goes when it is sent to a place, and what the camera goes around. For a flat picture: the point on the picture, not the camera's viewpoint of it. For cutouts: at the height the thing is at. */
  thingPlace?: (place: Place, step: Step, move: Move) => Place;
  /** Where the camera starts in a new build, and what it looks at. */
  start: { cameraAt: string; lookAt: string };
  /** A flat picture: the camera can only go part of the way around it. */
  flat?: true;
  /** Settings a new step of a given move starts with. */
  defaults: Record<string, Partial<Step>>;
}

export const WORLD: World = {
  places: [
    { id: "front", label: "the front", at: [0, 1.6, 8] },
    { id: "middle", label: "the statue", at: [0, 1.6, 0] },
    { id: "leftside", label: "the left side", at: [-8, 1.6, 0] },
    { id: "rightside", label: "the right side", at: [8, 1.6, 0] },
    { id: "behind", label: "behind the statue", at: [0, 1.6, -8] },
    { id: "balcony", label: "the balcony (up high)", at: [0, 6, 8] },
    { id: "street", label: "the ground below the balcony", at: [0, 0.5, 8] },
    { id: "sky", label: "high above", at: [0, 11, 3] },
    { id: "shelf", label: "the shelf (up high)", at: [2.5, 3, 2] },
    { id: "cratespot", label: "where the crate sits", at: [2.5, 0.4, 2] },
    { id: "ballspot", label: "where the ball floats", at: [-2.5, 1, 2] },
    { id: "low", label: "the floor under the ball", at: [-2.5, 0.35, 2] },
    { id: "doorspot", label: "where the door stands", at: [-4, 1.5, 5] },
    { id: "doorway", label: "next to the door", at: [-1.5, 1.5, 5] },
    { id: "base", label: "under the statue", at: [0, 0, 0] },
  ],
  things: [
    { id: "crate", label: "the crate", home: "cratespot" },
    { id: "orb", label: "the ball", home: "ballspot" },
    { id: "door", label: "the door", home: "doorspot" },
    { id: "statue", label: "the statue", home: "base" },
  ],
  lights: [{ id: "key", label: "the sun" }, { id: "spot", label: "the spotlight" }, { id: "fill", label: "the sky light" }],
  sounds: [{ id: "theme", label: "the music" }, { id: "hum", label: "the hum" }, { id: "chime", label: "the chime" }],
  start: { cameraAt: "front", lookAt: "middle" },
  defaults: {
    "fall to": { place: "street" }, "descend to": { place: "street" }, "rise to": { place: "sky" }, "fly to": { place: "rightside" },
    cut: { place: "leftside" }, orbit: { place: "middle" },
    move: { place: "shelf" }, drop: { place: "cratespot" },
    grow: { percent: 200 }, shrink: { percent: 50 }, brighten: { percent: 200 }, dim: { percent: 20 }, fade: { percent: 0 },
  },
};

export interface Step {
  id: number;
  move: string;
  /** Start together with the step before. */
  together: boolean;
  place: string;
  thing: string;
  light: string;
  sound: string;
  speed: Speed;
  seconds: number;
  percent: number;
  /** left | right | up | down | in | out, for moves that have a direction. */
  direction: string;
  /** How far to go around. Missing on steps saved before there was a choice: then speed and seconds decide. */
  degrees?: number;
  /** Degrees gained in height while going around sideways; negative goes down. */
  rise?: number;
  /** What the camera turns to on the way to a place. Missing or empty: it keeps looking at the same thing. */
  look?: string;
}
export interface Build { cameraAt: string; lookAt: string; steps: Step[] }

export const blanksOf = (writes: string): string[] => [...writes.matchAll(/<([^>]+)>/g)].map(m => m[1]);
/** The directions a move chooses between, or null. */
export const directionsOf = (writes: string): string[] | null => blanksOf(writes).find(b => b.includes("|"))?.split("|") ?? null;

export interface Turn { degrees: number; label: string }
const upright = (direction: string) => direction === "up" || direction === "down";
/** How far around the camera can be sent, in plain words. */
export function turnsOf(direction: string, world: World = WORLD): Turn[] {
  if (world.flat) return [{ degrees: 15, label: "A little" }, { degrees: 30, label: "Some" }, { degrees: 45, label: "As far as a flat video goes" }];
  return upright(direction)
    ? [{ degrees: 30, label: "A little" }, { degrees: 60, label: "A lot" }, { degrees: 90, label: direction === "up" ? "Right to the top" : "Right underneath" }]
    : [{ degrees: 90, label: "A quarter" }, { degrees: 180, label: "Half way" }, { degrees: 360, label: "All the way around" }];
}
export const degreesOf = (step: Step): number => step.degrees ?? PRESETS.orbit[step.speed] * step.seconds;
/** Sends an orbit another way. Sideways and up have different distances to choose from, so the distance follows. */
export function turnTo(step: Step, direction: string, world: World = WORLD): void {
  step.direction = direction;
  const turns = turnsOf(direction, world);
  if (!turns.some(t => t.degrees === step.degrees)) step.degrees = turns[1].degrees;
  if (upright(direction)) step.rise = 0;
}
/** Steps that only mark or pause time cannot run "at the same time". */
export const canBeTogether = (move: Move) => move.kind !== "timing";

export function newStep(move: Move, id: number, world: World = WORLD): Step {
  const directions = directionsOf(move.writes);
  return {
    id, move: move.move, together: false,
    place: "middle", thing: world.things[0]?.id ?? "", light: world.lights[0]?.id ?? "", sound: world.sounds[0]?.id ?? "",
    speed: "medium", seconds: 2, percent: 100,
    direction: directions ? directions[0] : "",
    ...(move.move === "orbit" ? { degrees: turnsOf("right", world)[world.flat ? 1 : 2].degrees, rise: 0 } : {}),
    ...(move.move === "loop" ? { seconds: 8 } : {}),
    ...world.defaults[move.move],
  };
}

export const emptyBuild = (world: World = WORLD): Build => ({ ...world.start, steps: [] });

/** Whether the camera can turn to something else on the way. On a flat picture it looks straight ahead. */
export const canLook = (move: Move, world: World = WORLD) => !world.flat && ["fly to", "rise to", "descend to", "cut"].includes(move.move);

/** The statement a step writes, without "meanwhile". */
export function lineOf(step: Step, move: Move, world: World = WORLD): string {
  return move.writes
    .replace(/<([^>]+)>/g, (_whole, blank: string) => {
      if (blank.includes("|")) return step.direction || blank.split("|")[0];
      switch (blank) {
        case "place": return thingPlaceOf(step, move, world)?.id ?? step.place;
        case "thing": return step.thing;
        case "light": return step.light;
        case "sound": return step.sound;
        case "speed": return step.speed;
        case "seconds": return String(step.seconds);
        case "percent": return String(step.percent);
        case "degrees": return String(degreesOf(step));
        case "event": return "click";
        case "name": return `moment${step.id}`;
        default: throw new Error(`Kinema builder: no control for the blank <${blank}> of "${move.move}".`);
      }
    })
    // A spiral: height gained or lost on the way around.
    .replace(/(?<= degrees)(?= )/, step.rise && !upright(step.direction) ? ` ${step.rise > 0 ? "rising" : "lowering"} ${Math.abs(step.rise)} degrees` : "")
    .replace(/^.* to \S+/, to => (step.look && canLook(move, world) ? `${to} look at ${step.look}` : to));
}

/** Whether a step's place is a point in the picture or scene itself, and not somewhere for the camera to be. */
export const isSpot = (move: Move) => move.kind === "object" || CIRCLES.includes(move.move);
/** The moves that go around a place. */
const CIRCLES = ["orbit", "loop"];

/**
 * On a flat picture the camera looks straight ahead until something needs it to turn: going around a
 * place, or standing off to one side. Then it has to look at a point of the picture. Returns what it
 * now looks at, or null when nothing had to change.
 */
export function aim(build: Build, words: Words, world: World): Place | null {
  const [straight, middle] = world.lookAts ?? [];
  if (!straight || build.lookAt !== straight.id) return null;
  const aside = (id: string) => world.places.some(p => p.id === id && p.turned);
  const orbit = build.steps.find(s => s.move === "orbit");
  const target = orbit ? thingPlaceOf(orbit, words.moves.find(m => m.move === "orbit")!, world)
    : aside(build.cameraAt) || build.steps.some(s => { const m = words.moves.find(w => w.move === s.move)!; return !isSpot(m) && blanksOf(m.writes).includes("place") && aside(s.place); }) ? middle : null;
  if (target) build.lookAt = target.id;
  return target && (world.lookAts!.find(p => p.id === target.id) ?? target);
}

/** The point a thing travels to in this step, or the camera goes around, when the world gives those their own. */
function thingPlaceOf(step: Step, move: Move, world: World): Place | null {
  const place = isSpot(move) && world.thingPlace ? world.places.find(p => p.id === step.place) : undefined;
  return place ? world.thingPlace!(place, step, move) : null;
}

export interface Written {
  script: string;
  /** For each step, in order, the line of the script it is on (1-based). */
  lines: number[];
}

/** The Kinema script a build stands for. It declares every place, and only the things, lights and sounds the steps use. */
export function toScript(build: Build, words: Words, world: World = WORLD): Written {
  const find = (name: string) => {
    const move = words.moves.find(m => m.move === name);
    if (!move) throw new Error(`Kinema builder: unknown move "${name}".`);
    return move;
  };
  const used = (blank: string, pick: (s: Step) => string) =>
    new Set(build.steps.filter(s => blanksOf(find(s.move).writes).includes(blank)).map(pick));
  const things = used("thing", s => s.thing), lights = used("light", s => s.light), sounds = used("sound", s => s.sound);

  const out: string[] = ['scene "my scene"', ""];
  for (const p of world.places) out.push(`anchor ${p.id} at ${p.at.join(" ")}`);
  // Of the points nobody picks, only the ones this script uses.
  const extra = new Map<string, Place>();
  const looked = world.lookAts?.find(p => p.id === build.lookAt) ?? world.lookAts?.[0];
  if (looked) extra.set(looked.id, looked);
  for (const t of world.things) { const home = world.hidden?.find(p => p.id === t.home); if (home && things.has(t.id)) extra.set(home.id, home); }
  for (const s of build.steps) { const to = blanksOf(find(s.move).writes).includes("place") ? thingPlaceOf(s, find(s.move), world) : null; if (to && !world.places.some(p => p.id === to.id)) extra.set(to.id, to); }
  for (const p of extra.values()) out.push(`anchor ${p.id} at ${p.at.join(" ")}`);
  out.push("");
  for (const t of world.things) if (things.has(t.id)) out.push(`object ${t.id} at ${t.home}`);
  for (const l of world.lights) if (lights.has(l.id)) out.push(`light ${l.id}`);
  for (const s of world.sounds) if (sounds.has(s.id)) out.push(`sound ${s.id}`);
  if (things.size + lights.size + sounds.size > 0) out.push("");
  out.push(`camera at ${build.cameraAt}`, `camera look at ${looked?.id ?? build.lookAt}`, "");

  const lines: number[] = [];
  if (build.steps.length === 0) out.push("hold for 1s");
  build.steps.forEach((step, i) => {
    const move = find(step.move);
    const lead = step.together && i > 0 && canBeTogether(move) ? "meanwhile " : "";
    out.push(lead + lineOf(step, move, world));
    lines.push(out.length);
  });
  return { script: out.join("\n") + "\n", lines };
}

/** One plain sentence for a step, for the step list and for screen readers. */
export function sentenceOf(step: Step, move: Move, words: Words, world: World = WORLD): string {
  const label = (list: Choice[], id: string) => list.find(x => x.id === id)?.label ?? id;
  const blanks = blanksOf(move.writes);
  if (move.move === "orbit") {
    const degrees = degreesOf(step), direction = step.direction || "right";
    const far = turnsOf(direction, world).find(t => t.degrees === degrees)?.label.toLowerCase() ?? `${degrees}°`;
    const way = direction === "up" ? "up and over" : direction === "down" ? "down and under" : `to the ${direction}`;
    const spiral = step.rise && !upright(direction) ? `, ending ${step.rise > 0 ? "higher" : "lower"}` : "";
    const seconds = Number((degrees / PRESETS.orbit[step.speed]).toFixed(1));
    return `${move.label} ${label(world.places, step.place)}, ${way}, ${far}${spiral}, ${words.speeds.find(s => s.word === step.speed)!.label.toLowerCase()} (${seconds} seconds)`;
  }
  // "Go to a place" with a place chosen reads "Go to the middle".
  const names = blanks.includes("place") && / a place$/.test(move.label);
  const parts: string[] = [names ? move.label.replace(/ a place$/, "") : move.label];
  if (blanks.includes("thing")) parts.push(`: ${label(world.things, step.thing)}`);
  if (blanks.includes("light")) parts.push(`: ${label(world.lights, step.light)}`);
  if (blanks.includes("sound")) parts.push(`: ${label(world.sounds, step.sound)}`);
  if (move.move === "loop") return `${move.label} ${step.direction === "down" ? "under" : "over"} ${label(world.places, step.place)}, for ${step.seconds} second${step.seconds === 1 ? "" : "s"}`;
  if (directionsOf(move.writes)) parts.push(` ${step.direction}`);
  if (blanks.includes("place")) parts.push(`${names ? "" : " to"} ${label(world.places, step.place)}`);
  if (step.look && canLook(move, world)) parts.push(`, looking at ${label(world.places, step.look)}`);
  if (blanks.includes("percent")) parts.push(` to ${step.percent}%`);
  if (blanks.includes("speed")) parts.push(`, ${words.speeds.find(s => s.word === step.speed)!.label.toLowerCase()}`);
  if (blanks.includes("seconds")) parts.push(`, for ${step.seconds} second${step.seconds === 1 ? "" : "s"}`);
  return parts.join("").replace(/^([^:]+): /, "$1 — ");
}

/** Moves that match what someone typed: "fall", "go around", "boing". Everything, for an empty search. */
export function search(words: Words, typed: string, world: World = WORLD): Move[] {
  const q = typed.trim().toLowerCase();
  const offered = world.moves ? words.moves.filter(m => world.moves!.includes(m.move)) : words.moves;
  if (!q) return offered;
  const score = (m: Move) => {
    const hay = [m.label.toLowerCase(), m.move, ...m.say];
    if (hay.some(h => h === q)) return 3;
    if (hay.some(h => h.startsWith(q) || q.startsWith(h))) return 2;
    if (hay.some(h => h.includes(q) || q.includes(h)) || m.does.toLowerCase().includes(q)) return 1;
    return 0;
  };
  return offered.map(m => ({ m, s: score(m) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).map(x => x.m);
}

/** Undo and redo over whole builds. */
export class History {
  private past: string[] = [];
  private future: string[] = [];
  constructor(private now: Build) {}
  get current(): Build { return this.now; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  /** Records a change. `change` receives a copy it may edit freely. */
  apply(change: (draft: Build) => void): Build {
    const draft: Build = JSON.parse(JSON.stringify(this.now));
    change(draft);
    if (JSON.stringify(draft) === JSON.stringify(this.now)) return this.now;
    this.past.push(JSON.stringify(this.now));
    this.future = [];
    return (this.now = draft);
  }
  undo(): Build {
    const last = this.past.pop();
    if (last === undefined) return this.now;
    this.future.push(JSON.stringify(this.now));
    return (this.now = JSON.parse(last));
  }
  redo(): Build {
    const next = this.future.pop();
    if (next === undefined) return this.now;
    this.past.push(JSON.stringify(this.now));
    return (this.now = JSON.parse(next));
  }
}

/** Moves a step to a new position, keeping "at the same time" only where there is still a step before it. */
export function reorder(build: Build, from: number, to: number): void {
  if (from === to || from < 0 || to < 0 || from >= build.steps.length || to >= build.steps.length) return;
  const [step] = build.steps.splice(from, 1);
  build.steps.splice(to, 0, step);
  if (build.steps[0]) build.steps[0].together = false;
}
