// What a 3D scene offers the builder, worked out from how big the scene is. No DOM and no Three.js
// here, so it is tested on its own.

import type { Place } from "./builder.js";

type V3 = [number, number, number];

/**
 * Kinema meters per scene unit. Kinema's speeds are in meters ("medium" flies one meter a second), so
 * a scene far from room-sized is measured as if it were about eight meters across. A scene that is
 * already between four and sixteen meters across keeps its own units.
 */
export function sceneScale(radius: number): number {
  if (!(radius > 0)) return 1;
  if (radius >= 2 && radius <= 8) return 1;
  return Number((4 / radius).toPrecision(3));
}

/** Places around a scene whose corners, in Kinema meters, are `min` and `max`, for a picture `aspect` times as wide as it is high. */
export function scenePlaces(min: V3, max: V3, aspect = 16 / 9): Place[] {
  const c: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const r = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
  // Far enough to see the whole scene with the starting lens (50 degrees up and down), with a little air.
  const half = Math.tan((25 * Math.PI) / 180), wide = Math.max(max[0] - min[0], max[2] - min[2]);
  const d = (Math.max((max[1] - min[1]) / 2 / half, wide / 2 / (half * aspect)) + wide / 2) * 1.1;
  const at = (x: number, y: number, z: number): V3 => [c[0] + x, c[1] + y, c[2] + z].map(n => Math.round(n * 1000) / 1000) as V3;
  const low = min[1] - c[1] + 0.1 * r;
  return [
    { id: "front", label: "the front", at: at(0, 0.15 * r, d) },
    { id: "middle", label: "the middle of the scene", at: at(0, 0, 0) },
    { id: "frontclose", label: "the front, close", at: at(0, 0.1 * r, d * 0.5) },
    { id: "leftside", label: "the left side", at: at(-d, 0.15 * r, 0) },
    { id: "rightside", label: "the right side", at: at(d, 0.15 * r, 0) },
    { id: "behind", label: "behind", at: at(0, 0.15 * r, -d) },
    { id: "corner", label: "the front right corner, up high", at: at(d * 0.6, r * 0.7, d * 0.6) },
    { id: "top", label: "right above", at: at(0, d, 0) },
    { id: "highfront", label: "high up, in front", at: at(0, d * 0.6, d * 0.7) },
    { id: "lowfront", label: "low down, in front", at: at(0, low, d * 0.8) },
    { id: "floor", label: "the floor, in the middle", at: at(0, min[1] - c[1], 0) },
    { id: "floorfront", label: "the floor, at the front", at: at(0, min[1] - c[1], d * 0.35) },
    { id: "floorleft", label: "the floor, on the left", at: at(-d * 0.35, min[1] - c[1], 0) },
    { id: "floorright", label: "the floor, on the right", at: at(d * 0.35, min[1] - c[1], 0) },
  ];
}
