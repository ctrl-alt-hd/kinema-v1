// KinemaPlayer drives a Three.js camera from Kinema IR.
//
// It attaches to an existing world and never owns it: the only object it
// writes to is the camera it was given (position, orientation, fov). It adds
// nothing to the scene, creates no renderer, and applies no effects.

import { compile } from "@kinema/compiler";
import type { IR } from "@kinema/compiler";
import { createSampler, defaultClock, KinemaCompileError } from "@kinema/runtime";
import type { AnchorMap, CameraSample, Clock } from "@kinema/runtime";

/** The parts of a THREE.PerspectiveCamera the player uses. */
export interface CameraLike {
  position: { set(x: number, y: number, z: number): unknown };
  lookAt(x: number, y: number, z: number): void;
  fov: number;
  updateProjectionMatrix(): void;
}

/** The world the player attaches to. Only `camera` is ever written. */
export interface World {
  camera: CameraLike;
  scene?: unknown;
}

export interface PlayerOptions {
  /** Kinema source text, or compiled IR. */
  script: string | IR;
  world: World;
  /** Anchor position overrides, e.g. taken from objects in the world. */
  anchors?: AnchorMap;
  clock?: Clock;
}

export interface Player {
  /** Total duration in seconds. */
  readonly duration: number;
  /** Current playback time in seconds. */
  readonly time: number;
  readonly playing: boolean;
  readonly ir: IR;
  /** Start or resume. Playing from the end restarts from 0. */
  play(): void;
  pause(): void;
  /** Jump to time t (seconds) and apply it to the camera. */
  seek(t: number): void;
  /** Camera state at time t, without touching the camera or the playhead. */
  sampleAt(t: number): CameraSample;
  /** Turn looping on or off. */
  loop(enabled?: boolean): void;
  /** "end" fires when playback reaches the end and looping is off. Returns an unsubscribe function. */
  on(event: "end", listener: () => void): () => void;
  /** Stop playback and drop listeners. */
  dispose(): void;
}

export const KinemaPlayer = {
  create(options: PlayerOptions): Player {
    const { script, world, anchors } = options;
    if (!world?.camera) throw new Error("Kinema: KinemaPlayer.create needs world.camera.");

    let ir: IR;
    if (typeof script === "string") {
      const result = compile(script);
      if (!result.ok) throw new KinemaCompileError(result.diagnostics);
      ir = result.ir!;
    } else {
      ir = script;
    }

    const sampler = createSampler(ir, anchors);
    const clock = options.clock ?? defaultClock();
    const camera = world.camera;
    const duration = sampler.duration;
    const endListeners = new Set<() => void>();

    let time = 0;
    let playing = false;
    let looping = false;
    let frame: unknown = null;
    let last = 0;

    function apply(): void {
      const s = sampler.sampleAt(time);
      camera.position.set(s.position[0], s.position[1], s.position[2]);
      camera.lookAt(s.target[0], s.target[1], s.target[2]);
      if (camera.fov !== s.fov) {
        camera.fov = s.fov;
        camera.updateProjectionMatrix();
      }
    }

    function stop(): void {
      playing = false;
      if (frame !== null) clock.cancelFrame(frame);
      frame = null;
    }

    function tick(): void {
      frame = null;
      if (!playing) return;
      const now = clock.now();
      time += (now - last) / 1000;
      last = now;
      let ended = false;
      if (time >= duration) {
        if (looping && duration > 0) time %= duration;
        else { time = duration; ended = true; }
      }
      apply();
      if (ended) {
        stop();
        for (const listener of [...endListeners]) listener();
      } else {
        frame = clock.requestFrame(tick);
      }
    }

    apply();

    return {
      duration,
      ir,
      get time() { return time; },
      get playing() { return playing; },
      play() {
        if (playing) return;
        if (time >= duration) time = 0;
        playing = true;
        last = clock.now();
        apply();
        frame = clock.requestFrame(tick);
      },
      pause() { stop(); },
      seek(t: number) {
        time = Number.isFinite(t) ? Math.min(Math.max(t, 0), duration) : 0;
        last = clock.now();
        apply();
      },
      sampleAt: t => sampler.sampleAt(t),
      loop(enabled = true) { looping = enabled; },
      on(event, listener) {
        if (event !== "end") throw new Error(`Kinema: unknown event "${event}".`);
        endListeners.add(listener);
        return () => { endListeners.delete(listener); };
      },
      dispose() {
        stop();
        endListeners.clear();
      },
    };
  },
};
