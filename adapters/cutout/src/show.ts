// A Kinema script playing in a cutout world: the script's state is written to the stage, and things that
// travel turn their front to where they are going, so the right side of their drawing is seen.

import type { IR } from "@kinema/compiler";
import { attachToThree } from "@kinema/runtime-three";
import type { Sample } from "@kinema/runtime-three";
import type { Stage } from "./stage.js";
import { travelTurns, turnAt } from "./world.js";
import type { CutoutWorld } from "./world.js";

export interface Show { duration: number; sampleAt(t: number): Sample; /** Draws the moment `t`. */ at(t: number): void; /** Puts everything back where the world has it. */ end(): void }

export function createShow(stage: Stage, world: CutoutWorld, ir: IR): Show {
  const player = attachToThree(ir, stage), { timeline } = player;
  const turns = new Map(world.pieces.filter(p => p.stands === "turns" || p.stands === "box")
    .map(p => [p, travelTurns(ir, p.id, t => timeline.sampleAt(t).objects[p.id]?.position ?? p.at)] as const)
    .filter(([, list]) => list.length > 0));
  return {
    duration: ir.duration,
    sampleAt: t => timeline.sampleAt(t),
    at(t) {
      player.apply(timeline.sampleAt(t));
      for (const [piece, list] of turns) stage.objects[piece.id].rotation.y += ((turnAt(piece.turn, list, t) - piece.turn) * Math.PI) / 180;
      stage.draw();
    },
    end: () => player.restore(),
  };
}
