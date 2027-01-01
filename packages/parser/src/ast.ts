export type Speed = "slowly" | "medium" | "fast";
export type Ease = "smoothstep" | "linear" | "ease-in" | "ease-out" | "snap";
export type Vec3 = [number, number, number];

export interface Diagnostic {
  code: string;
  severity: "error" | "warning";
  line: number;
  column: number;
  message: string;
  suggestedFix?: string;
}

export interface Program {
  statements: Statement[];
}

/** One line of a script. `meanwhile` is set on actions only. */
export type Statement =
  | { kind: "scene"; name: string; line: number; column: number }
  | { kind: "world"; path: string; line: number; column: number }
  | { kind: "anchor"; name: string; position: Vec3; line: number; column: number }
  | { kind: "camera_fov"; value: number; line: number; column: number }
  | { kind: "camera_at"; anchor: string; line: number; column: number }
  | { kind: "camera_look_at"; anchor: string; line: number; column: number }
  | { kind: "keep_centered"; anchor: string; line: number; column: number }
  | { kind: "no_cuts"; line: number; column: number }
  | { kind: "hold"; duration: number; line: number; column: number }
  | { kind: "cut"; target: string; lookAt?: string; meanwhile?: boolean; line: number; column: number }
  | { kind: "push_in"; speed: Speed; duration: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "pull_out"; speed: Speed; duration: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "orbit"; around: string; /** Omitted when the script names no direction: the camera goes to its right. */ direction?: "left" | "right" | "up" | "down"; /** Degrees, from "by <N> degrees". */ angle?: number; /** Height gained or lost on the way round. */ climb?: { way: "rising" | "lowering"; degrees: number }; speed?: Speed; duration?: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "loop"; around: string; direction: "up" | "down"; speed?: Speed; duration?: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "pan"; direction: "left" | "right"; speed: Speed; duration: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "tilt"; direction: "up" | "down"; speed: Speed; duration: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "zoom"; direction: "in" | "out"; speed: Speed; duration: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "fly_to"; target: string; lookAt?: string; speed?: Speed; duration?: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "rise_to"; target: string; lookAt?: string; speed?: Speed; duration?: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "descend_to"; target: string; lookAt?: string; speed?: Speed; duration?: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "transition"; type: "cut" | "fade"; duration?: number; line: number; column: number }
  | { kind: "object"; name: string; at?: string; line: number; column: number }
  | { kind: "light"; name: string; level?: number; line: number; column: number }
  | { kind: "sound"; name: string; volume?: number; line: number; column: number }
  | { kind: "cue"; name: string; line: number; column: number }
  | { kind: "wait"; event: string; line: number; column: number }
  | { kind: "move_object"; object: string; target: string; speed?: Speed; duration?: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "spin"; object: string; speed: Speed; duration: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "fall_to"; target: string; duration?: number; meanwhile?: boolean; line: number; column: number }
  | { kind: "slide"; direction: "left" | "right"; speed: Speed; duration: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "shake"; speed: Speed; duration: number; meanwhile?: boolean; line: number; column: number }
  | { kind: "drop_object"; object: string; target: string; duration?: number; meanwhile?: boolean; line: number; column: number }
  | { kind: "bounce" | "wobble"; object: string; duration: number; meanwhile?: boolean; line: number; column: number }
  | { kind: "scale_object"; verb: "grow" | "shrink"; object: string; to: number; duration: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "show" | "hide"; object: string; meanwhile?: boolean; line: number; column: number }
  | { kind: "light_level"; verb: "dim" | "brighten"; light: string; to: number; duration: number; ease: Ease; meanwhile?: boolean; line: number; column: number }
  | { kind: "play" | "stop"; sound: string; meanwhile?: boolean; line: number; column: number }
  | { kind: "fade_sound"; sound: string; to: number; duration: number; ease: Ease; meanwhile?: boolean; line: number; column: number };
