import type { Diagnostic, Vec3, Ease, Speed } from "@kinema/parser";

export type { Diagnostic, Vec3, Ease, Speed };

export interface IRCameraStart {
  position: string;
  lookAt?: string;
}

export interface IRCommon {
  id: string;
  type: string;
  start: number;
  end: number;
  duration: number;
}

export interface IRPushIn extends IRCommon {
  type: "push_in";
  speed: Speed;
  rate: number;
  unit: "fraction/s";
  ease: Ease;
}

export interface IRPullOut extends IRCommon {
  type: "pull_out";
  speed: Speed;
  rate: number;
  unit: "fraction/s";
  ease: Ease;
}

export interface IROrbit extends IRCommon {
  type: "orbit";
  around: string;
  speed: Speed;
  rate: number;
  unit: "deg/s";
  ease: Ease;
}

export interface IRPan extends IRCommon {
  type: "pan";
  direction: "left" | "right";
  speed: Speed;
  rate: number;
  unit: "deg/s";
  ease: Ease;
}

export interface IRTilt extends IRCommon {
  type: "tilt";
  direction: "up" | "down";
  speed: Speed;
  rate: number;
  unit: "deg/s";
  ease: Ease;
}

export interface IRZoom extends IRCommon {
  type: "zoom";
  direction: "in" | "out";
  speed: Speed;
  rate: number;
  unit: "deg/s";
  ease: Ease;
}

export interface IRAbsolute extends IRCommon {
  type: "fly_to" | "rise_to" | "descend_to";
  target: string;
  speed?: Speed;
  rate?: number;
  unit: "m/s";
  ease: Ease;
}

export interface IRHold extends IRCommon {
  type: "hold";
}

export interface IRCut extends IRCommon {
  type: "cut";
  target: string;
  lookAt?: string;
}

// Kinema 1.0 camera moves. A 0.1.0 document never contains them.

export interface IRFall extends IRCommon {
  type: "fall_to";
  target: string;
  /** Gravity. Present when it set the duration; absent when the script gave one. */
  rate?: number;
  unit: "m/s2";
}

export interface IRSlide extends IRCommon {
  type: "slide";
  direction: "left" | "right";
  speed: Speed;
  rate: number;
  unit: "m/s";
  ease: Ease;
}

export interface IRShake extends IRCommon {
  type: "shake";
  speed: Speed;
  /** How far the camera strays at most, per axis. */
  amplitude: number;
  unit: "m";
}

export type IRMove =
  | IRPushIn | IRPullOut | IROrbit | IRPan | IRTilt | IRZoom
  | IRAbsolute | IRHold | IRCut
  | IRFall | IRSlide | IRShake;

export interface IR {
  language: "kinema";
  spec: "0.1.0";
  scene: string;
  world?: string;
  anchors: Record<string, Vec3>;
  camera: {
    fov: number;
    start: IRCameraStart;
    moves: IRMove[];
  };
  constraints?: { noCuts?: boolean };
  duration: number;
}

export interface CompileResult {
  ok: boolean;
  ir?: IR;
  diagnostics: Diagnostic[];
}
