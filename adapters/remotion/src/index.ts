// Kinema in Remotion.
//
// Remotion renders one frame at a time and asks "what does frame N look like?".
// A Kinema timeline answers exactly that, so the adapter is small: a hook that
// samples the script at the current frame, and helpers that turn the script's
// length, sounds and cues into Remotion's units (frames).
//
// Nothing here needs WebGL. Use the sample with DOM and CSS (see cssCamera in
// @kinema/runtime), with a canvas, or with React Three Fiber (./three).

import { useMemo } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { createTimeline } from "@kinema/runtime";
import type { SampleV1, SamplerV1Options, Timeline } from "@kinema/runtime";
import type { IR, IRV1 } from "@kinema/compiler";

export type Script = string | IRV1 | IR;

/** Frames a composition needs to show the whole script: `<Composition durationInFrames={kinemaDurationInFrames(script, 30)} fps={30} />`. */
export function kinemaDurationInFrames(script: Script | Timeline, fps: number): number {
  return asTimeline(script).durationInFrames(fps);
}

const asTimeline = (script: Script | Timeline, options?: SamplerV1Options): Timeline =>
  typeof script === "object" && "sampleFrame" in script ? script : createTimeline(script, options);

/** The script's timeline, compiled once per script. Throws KinemaCompileError if the script has errors. */
export function useKinemaTimeline(script: Script | Timeline, options?: SamplerV1Options): Timeline {
  return useMemo(() => asTimeline(script, options), [script, options]);
}

/**
 * The state of the camera and of every object, light and sound at the current frame.
 * Waits do not pause a video: a rendered timeline runs straight through them.
 */
export function useKinema(script: Script | Timeline, options?: SamplerV1Options): SampleV1 {
  const timeline = useKinemaTimeline(script, options);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return timeline.sampleFrame(frame, fps);
}

export interface AudioClip {
  /** Frame at which the sound starts: `<Sequence from={clip.from} durationInFrames={clip.durationInFrames}>`. */
  from: number;
  durationInFrames: number;
  /** Volume from 0 to 1 at a frame counted from `from`: `<Audio volume={clip.volume} />`. */
  volume(frame: number): number;
}

/** When a declared sound plays, in frames, one clip per `play`. */
export function kinemaAudio(script: Script | Timeline, sound: string, fps: number): AudioClip[] {
  const timeline = asTimeline(script);
  const clips: AudioClip[] = [];
  timeline.ir.scenes.forEach(scene => {
    const actions = scene.sounds?.[sound]?.actions ?? [];
    let open: number | null = null;
    const close = (end: number) => {
      if (open === null) return;
      const from = timeline.frameAt(scene.start + open, fps);
      const durationInFrames = timeline.frameAt(scene.start + end, fps) - from;
      if (durationInFrames > 0) {
        clips.push({ from, durationInFrames, volume: frame => (timeline.sampleFrame(from + frame, fps).sounds[sound]?.volume ?? 0) / 100 });
      }
      open = null;
    };
    for (const action of actions) {
      if (action.type === "play") { close(action.start); open = action.start; }
      if (action.type === "stop") close(action.start);
    }
    // A sound still playing when its scene ends stops there.
    close(scene.duration);
  });
  return clips;
}

/** Cues and gates as frames, in order, for anything a composition wants to trigger on them. */
export function kinemaMarkers(script: Script | Timeline, fps: number): { type: "cue" | "wait"; name: string; scene: string; frame: number }[] {
  const timeline = asTimeline(script);
  return [...timeline.cues.map(c => ({ type: "cue" as const, ...c })), ...timeline.waits.map(w => ({ type: "wait" as const, ...w }))]
    .sort((a, b) => a.order - b.order)
    .map(m => ({ type: m.type, name: m.name, scene: m.scene, frame: timeline.frameAt(m.time, fps) }));
}
