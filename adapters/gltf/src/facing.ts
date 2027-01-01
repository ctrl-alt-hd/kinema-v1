// Turns a thing to face the way it travels. Kinema's script says where a thing goes, not which way it
// looks, so this is worked out from the baked tracks and added to the turns the script gives.

import type { Baked } from "@kinema/runtime";

/** The things that face the way they go, and where each one's front is: degrees from +Z, which is the front in glTF, counter-clockwise seen from above. */
export type Facing = Record<string, number>;

/** Seconds a turn takes. */
const TURN = 0.4;
/** From -180 to 180: the short way round. */
const short = (degrees: number) => degrees - 360 * Math.round(degrees / 360);

type Place = readonly number[] | null;
/** The straight stretches of a path, seen from above: the row each starts at, and its direction in degrees from +Z. */
function stretches(places: Place[]): { row: number; heading: number }[] {
  const out: { row: number; heading: number }[] = [];
  const step = (a: number, b: number): [number, number] => {
    const p = places[a], q = places[b];
    return p && q ? [q[0] - p[0], q[2] - p[2]] : [0, 0];
  };
  for (let row = 0; row < places.length - 1;) {
    if (Math.hypot(...step(row, row + 1)) < 1e-6) { row++; continue; }
    // A centimeter on, the direction is clear. A thing that goes less far than that has not gone anywhere.
    let end = row + 1;
    while (end < places.length - 1 && Math.hypot(...step(row, end)) < 0.01 && Math.hypot(...step(end, end + 1)) >= 1e-6) end++;
    const [x, z] = step(row, end), far = Math.hypot(x, z);
    if (far >= 0.01) {
      out.push({ row, heading: (Math.atan2(x, z) * 180) / Math.PI });
      for (; end < places.length - 1; end++) {
        const [dx, dz] = step(end, end + 1);
        if (Math.hypot(dx, dz) < 1e-6 || Math.abs(dx * z - dz * x) / far > 1e-4 || dx * x + dz * z < 0) break;
      }
    }
    row = end;
  }
  return out;
}

/** The baked script with its things turned the way they go. A thing keeps facing that way when it stops; one that sets off at the very start already does. */
export function faceTravel(baked: Baked, facing: Facing): Baked {
  return { ...baked, scenes: baked.scenes.map(scene => ({ ...scene, objects: Object.fromEntries(Object.entries(scene.objects).map(([name, track]) => {
    if (!Object.hasOwn(facing, name)) return [name, track];
    const paths = stretches(track.position);
    let from = 0, to = 0, began = -Infinity, next = 0;
    const turnAt = (time: number) => { const u = Math.min(1, (time - began) / TURN); return from + (to - from) * u * u * (3 - 2 * u); };
    const rotation = track.rotation.map((own, row) => {
      if (paths[next]?.row === row) {
        from = turnAt(scene.times[row]);
        // What the script has turned it so far counts: after a spin it still sets off facing forward.
        to = from + short(paths[next].heading - facing[name] - own - from);
        began = row === 0 ? -Infinity : scene.times[row];
        next++;
      }
      return own + turnAt(scene.times[row]);
    });
    return [name, { ...track, rotation }];
  })) })) };
}
