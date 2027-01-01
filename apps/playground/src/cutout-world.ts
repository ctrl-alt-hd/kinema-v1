// What a cutout world offers the builder, and how pieces are added to it. No DOM and no Three.js here,
// so it is tested on its own.

import { LIGHTS, boundsOf } from "@kinema/adapter-cutout/world";
import type { CutoutWorld, Piece, Stands } from "@kinema/adapter-cutout/world";
import type { Move, Place, Step, Thing, World } from "./builder.js";
import { scenePlaces } from "./scene-world.js";

type V3 = [number, number, number];
const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0;
const point = (x: number, y: number, z: number): V3 => [r3(x), r3(y), r3(z)];

export const HOME = (id: string) => `home-${id}`;
/** Every place the camera can go, go around or look at: around the whole world, and by each piece. */
export function cutoutPlaces(world: CutoutWorld): Place[] {
  const { min, max } = boundsOf(world.pieces);
  const around = scenePlaces(point(...min), point(...max), world.width / world.height).map(p => p.id === "middle" ? { ...p, label: "the middle of the world" } : p);
  const standing = world.pieces.filter(p => p.stands !== "lies"), wide = world.width > world.height ? 1 : world.height / world.width;
  const count = new Map<string, number>();
  for (const p of standing) count.set(p.drawing, (count.get(p.drawing) ?? 0) + 1);
  return [
    ...around,
    ...standing.map(p => ({ id: `at-${p.id}`, label: p.label, at: point(p.at[0], p.at[1] + p.height / 2, p.at[2]) })),
    // Standing in front of a thing, and under one that is up in the air. Not for each of a wood full of trees.
    ...standing.filter(p => count.get(p.drawing) === 1).flatMap(p => {
      const front = (p.turn * Math.PI) / 180, back = p.height * 1.7 * wide;
      const near = { id: `near-${p.id}`, label: `close to ${p.label}`, at: point(p.at[0] + Math.sin(front) * back, p.at[1] + p.height * 0.55, p.at[2] + Math.cos(front) * back) };
      const under = { id: `under-${p.id}`, label: `down under ${p.label}`, at: point(p.at[0] + Math.sin(front) * p.at[1] * 0.4, 0.5, p.at[2] + Math.cos(front) * p.at[1] * 0.4) };
      return p.at[1] > p.height / 2 && p.at[1] > 1 ? [near, under] : [near];
    }),
  ];
}
export const cutoutThings = (world: CutoutWorld): Thing[] => world.pieces.map(p => ({ id: p.id, label: p.label, home: HOME(p.id) }));
export const cutoutHomes = (world: CutoutWorld): Place[] => world.pieces.map(p => ({ id: HOME(p.id), label: "", at: point(...p.at) }));

/** The moves that make sense for drawings. */
export const MOVES = ["push in", "pull out", "orbit", "loop", "pan", "tilt", "zoom", "fly to", "rise to", "descend to", "fall to", "slide", "shake", "cut",
  "move", "drop", "bounce", "wobble", "spin", "grow", "shrink", "show", "hide", "brighten", "dim", "hold"];
/** Everything the builder can choose from in a cutout world. `spots` are places the person picked. */
export const builderWorld = (world: CutoutWorld, spots: Place[] = []): World => ({
  places: [...cutoutPlaces(world), ...spots], things: cutoutThings(world), hidden: cutoutHomes(world), lights: LIGHTS, sounds: [], moves: MOVES,
  start: { cameraAt: "front", lookAt: "middle" },
  thingPlace: (place, step, move) => cutoutThingPlace(world, place, step, move),
  defaults: { "fly to": { place: "corner" }, cut: { place: "leftside" }, "rise to": { place: "top" }, "descend to": { place: "lowfront" }, "fall to": { place: "lowfront" },
    orbit: { place: "middle" }, move: { place: "floorfront" }, drop: { place: "floor" }, grow: { percent: 150 }, shrink: { percent: 50 }, dim: { percent: 0, seconds: 3 }, brighten: { percent: 100, seconds: 3 } },
});

/** Where a thing goes when it is sent to a place: it stays at its own height, lands when it is dropped, and rises only to a place up high. */
export function cutoutThingPlace(world: CutoutWorld, place: Place, step: Step, move: Move): Place {
  if (move.move === "orbit" || move.move === "loop") return place;
  const own = world.pieces.find(p => p.id === step.thing)?.at[1] ?? 0;
  const y = move.move === "drop" ? 0 : ["top", "highfront", "corner"].includes(place.id) ? place.at[1] : own;
  return { id: `${move.move}-${place.id}-${step.thing}`, label: place.label, at: point(place.at[0], y, place.at[2]) };
}

const GUESS: [RegExp, Stands, number][] = [
  [/(?<![a-z])(island|ground|grass|floor|road|path|street|pier|dock|sand|beach|sea|lake|river|water|carpet|rug|shadow)/, "lies", 8],
  [/(?<![a-z])(house|hut|barn|shop|store|home|building|shed|cabin)/, "box", 3],
  [/(?<![a-z])(wall|fence|gate|sign)/, "wall", 2],
];
/** A new piece of a drawing, standing where there is a place for it. Everything about it can be changed after. */
export function newPiece(world: CutoutWorld, drawing: string, at: V3 = [0, 0, 0]): Piece {
  const base = drawing.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "") || "piece";
  let n = 1;
  while (world.pieces.some(p => p.id === `${base}${n}`)) n++;
  const [, stands, height] = GUESS.find(([words]) => words.test(drawing.toLowerCase())) ?? [null, "turns" as Stands, 2];
  const name = drawing.replace(/[-_]+/g, " "), named = /^(the|my|our|a|an) /i.test(name) ? name : `the ${name}`;
  // Not inside something that already stands there.
  const taken = (x: number) => stands !== "lies" && world.pieces.some(p => p.stands !== "lies" && Math.hypot(p.at[0] - x, p.at[2] - at[2]) < 0.5);
  let x = at[0];
  while (taken(x)) x += 1;
  return { id: `${base}${n}`, label: n === 1 ? named : `${name} ${n}`, drawing, at: [x, at[1], at[2]], height, turn: 0, stands };
}

/** Whether the camera moves need this piece: it moves, or the camera goes to it, around it, or looks at it. */
export const usesPiece = (script: string, id: string): boolean =>
  script.split("\n").some(line => !line.startsWith("anchor ") && line.split(/\s+/).some(word => word === id || new RegExp(`(^|-)(at|near|under|home)-${id}(-|$)`).test(word)));
