// createPlayback: real-time transport for a timeline, for any engine.
//
// It owns the playhead: play, pause, seek, loop, gates and cues. It does not
// know what a camera or a light is. Each time the state changes it calls
// `apply` with the sample to show, and the caller writes that to its own
// engine. The Three.js player is this plus an apply function.

import type { Marker, SamplerV1, SampleV1 } from "./sampler-v1.js";

/** Time source. Override for tests or to drive playback from your own loop. */
export interface Clock {
  now(): number; // milliseconds
  requestFrame(callback: () => void): unknown;
  cancelFrame(handle: unknown): void;
}

export function defaultClock(): Clock {
  const g = globalThis as any;
  const raf = typeof g.requestAnimationFrame === "function";
  return {
    now: () => (typeof g.performance?.now === "function" ? g.performance.now() : Date.now()),
    requestFrame: cb => (raf ? g.requestAnimationFrame(cb) : setTimeout(cb, 1000 / 60)),
    cancelFrame: handle => (raf ? g.cancelAnimationFrame(handle) : clearTimeout(handle as any)),
  };
}

export interface PlaybackEvents {
  /** Playback reached the end and looping is off. */
  end: void;
  /** Playback passed a cue. */
  cue: Marker;
  /** Playback stopped at a gate; call signal(name) to continue. */
  wait: Marker;
  /** The scene changed. */
  scene: { name: string; index: number };
}

export interface ApplyState {
  /** True from play() until pause() or the end. Sound should run only while this is true. */
  playing: boolean;
  /** Time did not simply run forward (a seek, a loop, a start), so anything running in real time must be re-synchronised. */
  jumped: boolean;
}

export interface Playback {
  readonly duration: number;
  readonly time: number;
  /** True from play() until pause() or the end, including while stopped at a gate. */
  readonly playing: boolean;
  /** The event a gate is waiting for, or null. */
  readonly waitingFor: string | null;
  /** What was last applied. */
  readonly current: SampleV1;
  play(): void;
  pause(): void;
  seek(t: number): void;
  /** Opens the gate playback is stopped at, if it waits for this event. Returns whether it did. */
  signal(event: string): boolean;
  loop(enabled?: boolean): void;
  on<E extends keyof PlaybackEvents>(event: E, listener: (payload: PlaybackEvents[E]) => void): () => void;
  /** Stops playback and drops listeners. Applies nothing further. */
  dispose(): void;
}

export function createPlayback(sampler: SamplerV1, apply: (sample: SampleV1, state: ApplyState) => void, clock: Clock = defaultClock()): Playback {
  const duration = sampler.duration;
  const listeners: { [E in keyof PlaybackEvents]: Set<(p: PlaybackEvents[E]) => void> } = {
    end: new Set(), cue: new Set(), wait: new Set(), scene: new Set(),
  };
  const emit = <E extends keyof PlaybackEvents>(event: E, payload: PlaybackEvents[E]) => {
    for (const listener of [...listeners[event]]) listener(payload);
  };

  let time = 0;
  let playing = false;
  let waiting: Marker | null = null;
  let looping = false;
  let frame: unknown = null;
  let last = 0;
  let current = sampler.sampleAt(0);
  let sceneIndex = -1;
  const fired = new Set<Marker>();
  const opened = new Set<Marker>();

  function show(jumped: boolean): void {
    current = sampler.sampleAt(time);
    apply(current, { playing, jumped });
    if (current.sceneIndex !== sceneIndex) {
      sceneIndex = current.sceneIndex;
      emit("scene", { name: current.scene, index: current.sceneIndex });
    }
  }
  function cancel(): void {
    if (frame !== null) clock.cancelFrame(frame);
    frame = null;
  }
  /** Forget cues and gates at or after t, so they act again when playback reaches them. */
  function rearm(t: number): void {
    for (const set of [fired, opened]) for (const m of [...set]) if (m.time >= t) set.delete(m);
  }
  /** Report every cue between the playhead and `upTo` that comes before `gate` in the script. */
  function fireCues(upTo: number, gate?: Marker): void {
    for (const cue of sampler.cues) {
      if (fired.has(cue) || cue.time < time || cue.time > upTo) continue;
      if (gate && cue.time === gate.time && cue.order > gate.order) continue;
      fired.add(cue);
      emit("cue", cue);
    }
  }
  /** Move the playhead forward to `next`, stopping at the first closed gate on the way. */
  function advanceTo(next: number): void {
    const target = Math.min(next, duration);
    const gate = sampler.waits.find(w => !opened.has(w) && w.time >= time && w.time <= target);
    if (gate) {
      // Cues written after the gate at the same instant are reported once it opens.
      fireCues(gate.time, gate);
      time = gate.time;
      waiting = gate;
      show(false);
      emit("wait", gate);
      return;
    }
    fireCues(target);
    time = target;
    if (next >= duration) {
      if (looping && duration > 0) {
        time = next % duration;
        rearm(0);
        show(true);
        frame = clock.requestFrame(tick);
      } else {
        playing = false;
        show(false);
        emit("end", undefined);
      }
      return;
    }
    show(false);
    frame = clock.requestFrame(tick);
  }
  function tick(): void {
    frame = null;
    if (!playing || waiting) return;
    const now = clock.now();
    const next = time + (now - last) / 1000;
    last = now;
    advanceTo(next);
  }

  show(true);

  return {
    duration,
    get time() { return time; },
    get playing() { return playing; },
    get waitingFor() { return waiting?.name ?? null; },
    get current() { return current; },
    play() {
      if (playing) return;
      if (time >= duration) { time = 0; rearm(0); }
      playing = true;
      last = clock.now();
      show(true);
      // A gate at the current time stops playback before any time passes.
      advanceTo(time);
    },
    pause() {
      playing = false;
      waiting = null;
      cancel();
      show(false);
    },
    seek(t: number) {
      time = Number.isFinite(t) ? Math.min(Math.max(t, 0), duration) : 0;
      rearm(time);
      last = clock.now();
      const wasWaiting = waiting !== null;
      waiting = null;
      show(true);
      if (playing && wasWaiting) { cancel(); advanceTo(time); }
    },
    signal(event: string) {
      if (!waiting || waiting.name !== event) return false;
      opened.add(waiting);
      waiting = null;
      last = clock.now();
      cancel();
      advanceTo(time);
      return true;
    },
    loop(enabled = true) { looping = enabled; },
    on(event, listener) {
      if (!listeners[event]) throw new Error(`Kinema: unknown event "${event}".`);
      listeners[event].add(listener as any);
      return () => { listeners[event].delete(listener as any); };
    },
    dispose() {
      playing = false;
      waiting = null;
      cancel();
      for (const set of Object.values(listeners)) set.clear();
    },
  };
}
