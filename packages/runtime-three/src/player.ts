// KinemaPlayer plays a Kinema script in a Three.js world.
//
// It attaches to an existing world and never owns it. It writes only to the
// camera and to the objects, lights and sounds the script declares, which it
// finds by name. It adds nothing to the scene and creates no renderer.
//
// Timing, gates and cues come from @kinema/runtime's createPlayback; finding
// subjects and writing a sample to them is attachToThree (binding.ts).

import type { IR } from "@kinema/compiler";
import { createPlayback } from "@kinema/runtime";
import type { AnchorMap, Clock, PlaybackEvents, Sample } from "@kinema/runtime";
import { attachToThree } from "./binding.js";
import type { World } from "./binding.js";

export interface PlayerOptions {
  /** Kinema source text, or compiled IR. */
  script: string | IR;
  world: World;
  anchors?: AnchorMap;
  clock?: Clock;
  /** Throw when the world lacks a declared object, light or sound, instead of listing it in `unbound`. */
  strict?: boolean;
}

export type PlayerEvents = PlaybackEvents;

export interface Player {
  readonly duration: number;
  readonly time: number;
  /** True from play() until pause() or the end, including while stopped at a gate. */
  readonly playing: boolean;
  /** The event a gate is waiting for, or null. */
  readonly waitingFor: string | null;
  readonly ir: IR;
  /** What was last applied to the world. */
  readonly current: Sample;
  /** Declared subjects the world does not have, e.g. "light key". */
  readonly unbound: readonly string[];
  play(): void;
  pause(): void;
  seek(t: number): void;
  /** Opens the gate playback is stopped at, if it waits for this event. Returns whether it did. */
  signal(event: string): boolean;
  sampleAt(t: number): Sample;
  loop(enabled?: boolean): void;
  on<E extends keyof PlayerEvents>(event: E, listener: (payload: PlayerEvents[E]) => void): () => void;
  /** Stops playback and sounds, puts subjects back as they were found, and drops listeners. */
  dispose(): void;
}

export const KinemaPlayer = {
  create(options: PlayerOptions): Player {
    const { timeline, unbound, apply, restore } = attachToThree(options.script, options.world, options);
    const ir = timeline.ir;
    const playback = createPlayback(timeline, apply, options.clock);

    return {
      duration: playback.duration,
      ir,
      unbound,
      get time() { return playback.time; },
      get playing() { return playback.playing; },
      get waitingFor() { return playback.waitingFor; },
      get current() { return playback.current; },
      play: () => playback.play(),
      pause: () => playback.pause(),
      seek: t => playback.seek(t),
      signal: event => playback.signal(event),
      sampleAt: t => timeline.sampleAt(t),
      loop: enabled => playback.loop(enabled),
      on: (event, listener) => playback.on(event, listener),
      dispose() {
        playback.dispose();
        restore();
      },
    };
  },
};
