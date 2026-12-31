// Compares a candidate performance with the reference performance.

import type { Trajectory } from "./execute.js";

export const SAMPLES = 60;
/** A shot counts as correct when it stays inside all of these. */
export const TOLERANCE = {
  driftM: 0.25, aimDeg: 2, fovDeg: 1, durationFraction: 0.05,
  /** Set scene: object position (m) and turn (°), light level and sound volume (percentage points), cue and gate times (s). */
  objectM: 0.25, turnDeg: 2, levelPoints: 2, eventS: 0.1,
};

export interface Score {
  /** Distance between candidate and reference camera positions, meters. */
  driftMean: number;
  driftMax: number;
  /** Angle between candidate and reference view directions, degrees. */
  aimMean: number;
  aimMax: number;
  /** Absolute FOV difference, degrees. */
  fovMean: number;
  fovMax: number;
  /** Largest object position error (m), object turn error (°), light level error and volume error (points). 0 with no such subjects. */
  objectDriftMax: number;
  turnMax: number;
  levelMax: number;
  volumeMax: number;
  durationError: number;
  /**
   * Rule breaks: non-finite state, FOV outside 10–120°, duration off by more than 5%, an object visible
   * when it should be hidden (or the reverse), a sound playing when it should not (or the reverse),
   * cues or gates that differ in kind, name, order or time.
   */
  violations: string[];
  correct: boolean;
}

export function score(candidate: Trajectory, reference: Trajectory): Score {
  let driftSum = 0, driftMax = 0, aimSum = 0, aimMax = 0, fovSum = 0, fovMax = 0;
  let objectDriftMax = 0, turnMax = 0, levelMax = 0, volumeMax = 0;
  const violations = new Set<string>();
  for (let i = 0; i < SAMPLES; i++) {
    // Sample times sit off the grid of round numbers, so one never lands exactly on a cut, a hide or a stop.
    const t = ((i + 0.382) / SAMPLES) * reference.duration;
    const a = candidate.poseAt(t), b = reference.poseAt(t);
    const numbers = [...a.position, ...a.forward, a.fov, ...Object.values(a.objects).flatMap(o => [...o.position, o.rotation]),
      ...Object.values(a.lights), ...Object.values(a.sounds).map(s => s.volume)];
    if (!numbers.every(Number.isFinite)) {
      violations.add("non-finite pose");
      driftMax = aimMax = fovMax = Infinity;
      continue;
    }
    if (a.fov < 10 - 1e-9 || a.fov > 120 + 1e-9) violations.add("FOV outside 10–120°");
    const drift = Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1], a.position[2] - b.position[2]);
    const cos = Math.min(1, Math.max(-1, a.forward[0] * b.forward[0] + a.forward[1] * b.forward[1] + a.forward[2] * b.forward[2]));
    const aim = Math.acos(cos) * 180 / Math.PI;
    const fov = Math.abs(a.fov - b.fov);
    driftSum += drift; aimSum += aim; fovSum += fov;
    driftMax = Math.max(driftMax, drift); aimMax = Math.max(aimMax, aim); fovMax = Math.max(fovMax, fov);

    for (const [name, want] of Object.entries(b.objects)) {
      const got = a.objects[name];
      objectDriftMax = Math.max(objectDriftMax, Math.hypot(got.position[0] - want.position[0], got.position[1] - want.position[1], got.position[2] - want.position[2]));
      // Orientation, so a full turn written as 360° or as 0° is the same.
      turnMax = Math.max(turnMax, Math.abs((((got.rotation - want.rotation) % 360) + 540) % 360 - 180));
      if (got.visible !== want.visible) violations.add("an object's visibility differs");
    }
    for (const [name, want] of Object.entries(b.lights)) levelMax = Math.max(levelMax, Math.abs(a.lights[name] - want));
    for (const [name, want] of Object.entries(b.sounds)) {
      const got = a.sounds[name];
      if (got.playing !== want.playing) violations.add("a sound plays when it should not, or the reverse");
      // Volume matters only while the sound can be heard.
      else if (want.playing) volumeMax = Math.max(volumeMax, Math.abs(got.volume - want.volume));
    }
  }
  const sameEvents = candidate.events.length === reference.events.length && reference.events.every((want, i) => {
    const got = candidate.events[i];
    return got.type === want.type && got.name === want.name && Math.abs(got.time - want.time) <= TOLERANCE.eventS;
  });
  if (!sameEvents) violations.add("cues or gates differ");
  const durationError = Math.abs(candidate.duration - reference.duration);
  if (durationError > TOLERANCE.durationFraction * reference.duration) violations.add("duration off by more than 5%");
  const finite = Number.isFinite(driftMax);
  return {
    driftMean: finite ? driftSum / SAMPLES : Infinity, driftMax,
    aimMean: finite ? aimSum / SAMPLES : Infinity, aimMax,
    fovMean: finite ? fovSum / SAMPLES : Infinity, fovMax,
    objectDriftMax, turnMax, levelMax, volumeMax,
    durationError,
    violations: [...violations],
    correct: violations.size === 0 && driftMax <= TOLERANCE.driftM && aimMax <= TOLERANCE.aimDeg && fovMax <= TOLERANCE.fovDeg
      && objectDriftMax <= TOLERANCE.objectM && turnMax <= TOLERANCE.turnDeg && levelMax <= TOLERANCE.levelPoints && volumeMax <= TOLERANCE.levelPoints,
  };
}
