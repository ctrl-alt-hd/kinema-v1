// Play, pause and the time slider of a studio page: #play, #scrub and #time. It keeps the time and
// calls `draw` for every moment to show; what a moment looks like is the page's business.

export interface Transport {
  readonly now: number;
  readonly playing: boolean;
  show(t: number): void;
  /** Plays from `from`, or from where it is; from the start when it is at the end. */
  play(from?: number): void;
  pause(): void;
  setLength(seconds: number): void;
}

export function createTransport(length: number, draw: (now: number, playing: boolean) => void): Transport {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const button = $("play"), scrub = $<HTMLInputElement>("scrub"), time = $("time");
  let now = 0, playing = false, lastTick = 0;
  function show(t: number): void {
    now = Math.max(0, Math.min(length, t));
    draw(now, playing);
    scrub.value = String(now);
    time.textContent = `${now.toFixed(1)} / ${length.toFixed(1)} s`;
  }
  function stop(): void { playing = false; button.textContent = "Play"; }
  function loop(at: number): void {
    if (!playing) return;
    const next = now + (at - lastTick) / 1000;
    lastTick = at;
    if (next >= length) { stop(); show(length); return; }
    show(next);
    requestAnimationFrame(loop);
  }
  function play(from?: number): void {
    if (from !== undefined) show(from >= length ? 0 : from);
    else if (now >= length) show(0);
    playing = true; lastTick = performance.now(); button.textContent = "Pause";
    requestAnimationFrame(loop);
  }
  function pause(): void { stop(); show(now); }
  function setLength(seconds: number): void { length = seconds; scrub.max = String(length); show(now); }
  button.addEventListener("click", () => (playing ? pause() : play()));
  scrub.max = String(length);
  scrub.addEventListener("input", () => { stop(); show(Number(scrub.value)); });
  return { get now() { return now; }, get playing() { return playing; }, show, play, pause, setLength };
}
