// createTimeline: the one entry point for any renderer.
//
// A timeline answers "what is the state of everything at this time, or at this
// frame?" as a pure function. Frame-driven renderers (Remotion, Motion Canvas,
// an offline exporter) call sampleFrame from their own frame counter;
// real-time ones use createPlayback, which drives a timeline from a clock.

import { compileV1 } from "@kinema/compiler";
import type { IR, IRV1 } from "@kinema/compiler";
import type { Diagnostic } from "@kinema/parser";
import { createSamplerV1, toV1 } from "./sampler-v1.js";
import type { SamplerV1, SamplerV1Options, SampleV1 } from "./sampler-v1.js";

export class KinemaCompileError extends Error {
  diagnostics: Diagnostic[];
  constructor(diagnostics: Diagnostic[]) {
    const errors = diagnostics.filter(d => d.severity === "error");
    super(`Kinema script has ${errors.length} error(s):\n` +
      errors.map(d => `  ${d.line}:${d.column} ${d.code} ${d.message}`).join("\n"));
    this.name = "KinemaCompileError";
    this.diagnostics = diagnostics;
  }
}

export interface Timeline extends SamplerV1 {
  readonly ir: IRV1;
  /** State at a frame of a video with `fps` frames per second. Frame 0 is the first instant. */
  sampleFrame(frame: number, fps: number): SampleV1;
  /** Number of frames needed to show the whole script at `fps`, at least 1. */
  durationInFrames(fps: number): number;
  /** The frame at which a time in seconds falls, rounded to the nearest frame. */
  frameAt(seconds: number, fps: number): number;
}

/** Compiles Kinema source (0.1 or 1.0), or accepts compiled IR of either version. */
export function toIR(script: string | IRV1 | IR): IRV1 {
  if (typeof script !== "string") return toV1(script);
  const result = compileV1(script);
  if (!result.ok) throw new KinemaCompileError(result.diagnostics);
  return result.ir!;
}

export function createTimeline(script: string | IRV1 | IR, options: SamplerV1Options = {}): Timeline {
  const ir = toIR(script);
  const sampler = createSamplerV1(ir, options);
  const checked = (fps: number) => {
    if (!Number.isFinite(fps) || fps <= 0) throw new Error("Kinema: fps must be a positive number.");
    return fps;
  };
  return {
    ...sampler,
    ir,
    sampleFrame: (frame, fps) => sampler.sampleAt(frame / checked(fps)),
    durationInFrames: fps => Math.max(1, Math.ceil(sampler.duration * checked(fps) - 1e-9)),
    frameAt: (seconds, fps) => Math.round(seconds * checked(fps)),
  };
}
