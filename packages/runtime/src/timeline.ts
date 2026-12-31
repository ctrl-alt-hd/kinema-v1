// createTimeline: the one entry point for any renderer.
//
// A timeline answers "what is the state of everything at this time, or at this
// frame?" as a pure function. Frame-driven renderers (Remotion, Motion Canvas,
// an offline exporter) call sampleFrame from their own frame counter;
// real-time ones use createPlayback, which drives a timeline from a clock.

import { compile } from "@kinema/compiler";
import type { IR } from "@kinema/compiler";
import type { Diagnostic } from "@kinema/parser";
import { createSampler } from "./sampler.js";
import type { Sampler, SamplerOptions, Sample } from "./sampler.js";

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

export interface Timeline extends Sampler {
  readonly ir: IR;
  /** State at a frame of a video with `fps` frames per second. Frame 0 is the first instant. */
  sampleFrame(frame: number, fps: number): Sample;
  /** Number of frames needed to show the whole script at `fps`, at least 1. */
  durationInFrames(fps: number): number;
  /** The frame at which a time in seconds falls, rounded to the nearest frame. */
  frameAt(seconds: number, fps: number): number;
}

/** Compiles Kinema source, or accepts compiled IR. */
export function toIR(script: string | IR): IR {
  if (typeof script !== "string") return script;
  const result = compile(script);
  if (!result.ok) throw new KinemaCompileError(result.diagnostics);
  return result.ir!;
}

export function createTimeline(script: string | IR, options: SamplerOptions = {}): Timeline {
  const ir = toIR(script);
  const sampler = createSampler(ir, options);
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
