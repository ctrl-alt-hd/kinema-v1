// Three synthesised sounds for the playground world, so scripts have audio to
// direct without shipping audio files. Each implements the player's SoundLike.

import type { SoundLike } from "@kinema/runtime-three";

let context: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;

/** Created on first use, which is always a click on Play, as browsers require. */
function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!context) {
    const Ctor = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor() as AudioContext;
    master = context.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(context.destination);
  }
  void context.resume();
  return { ctx: context, out: master! };
}

export function setMuted(value: boolean): void {
  muted = value;
  if (master) master.gain.value = muted ? 0 : 0.5;
}

type Voice = "hum" | "chime" | "theme";

/** Builds the oscillators for one voice, as if the sound had started `offset` seconds ago. */
function build(voice: Voice, ctx: AudioContext, out: GainNode, offset: number): OscillatorNode[] {
  const now = ctx.currentTime;
  const tone = (frequency: number, type: OscillatorType, level: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.value = level;
    osc.connect(gain).connect(out);
    osc.start(now);
    return { osc, gain };
  };
  if (voice === "hum") return [tone(55, "sine", 0.5), tone(82.5, "sine", 0.25)].map(t => t.osc);
  if (voice === "theme") return [220, 277.18, 329.63, 440].map(f => tone(f, "triangle", 0.12).osc);
  // chime: a bell that rings out over two seconds, then is silent.
  const length = 2;
  if (offset >= length) return [];
  return [880, 1318.5, 1760].map((f, i) => {
    const { osc, gain } = tone(f, "sine", 0);
    const peak = 0.3 / (i + 1);
    gain.gain.setValueAtTime(peak * Math.exp(-3 * offset), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (length - offset));
    osc.stop(now + (length - offset));
    return osc;
  });
}

export class Synth implements SoundLike {
  offset = 0;
  /** How many times play() has been called; for the playground's own checks. */
  plays = 0;
  playing = false;
  private volume = 1;
  private gain: GainNode | null = null;
  private nodes: OscillatorNode[] = [];

  constructor(private voice: Voice) {}

  play(): void {
    this.stop();
    this.plays++;
    this.playing = true;
    const a = audio();
    if (!a) return;
    this.gain = a.ctx.createGain();
    this.gain.gain.value = this.volume;
    this.gain.connect(a.out);
    this.nodes = build(this.voice, a.ctx, this.gain, this.offset);
  }

  stop(): void {
    this.playing = false;
    for (const node of this.nodes) { try { node.stop(); } catch { /* already stopped */ } }
    this.nodes = [];
    this.gain?.disconnect();
    this.gain = null;
  }

  setVolume(value: number): void {
    this.volume = value;
    if (this.gain) this.gain.gain.value = value;
  }
}
