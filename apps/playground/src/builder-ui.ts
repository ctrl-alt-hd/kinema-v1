// The builder: make a scene with buttons, drop-downs, sliders and checkboxes. No typing needed, and no
// Kinema words to know. It writes an ordinary Kinema script, which the rest of the playground plays.
//
// Rules it keeps (W3C "Making Content Usable for People with Cognitive and Learning Disabilities"):
// plain words, every control labelled with what it changes, the same controls in the same place on
// every step, undo always one press away, and nothing that can only be done by dragging.

import { compile } from "@kinema/compiler";
import wordsJson from "../../../spec/everyday-words.json";
import {
  History, WORLD, aim, blanksOf, canBeTogether, canLook, degreesOf, directionsOf, emptyBuild, isSpot, newStep, reorder, search, sentenceOf, toScript as writeScript, turnTo, turnsOf,
} from "./builder.js";
import type { Build, Choice, Move, Step, Words, World } from "./builder.js";

const words = wordsJson as unknown as Words;
const moveOf = (name: string) => words.moves.find(m => m.move === name)!;

const ICONS: Record<string, string> = {
  "push in": "🔍", "pull out": "↩️", orbit: "🔄", loop: "🎢", pan: "↔️", tilt: "↕️", zoom: "🔎", "fly to": "✈️", "rise to": "⬆️",
  "descend to": "⬇️", "fall to": "🪂", slide: "⏩", shake: "📳", cut: "✂️",
  move: "📦", drop: "🍎", bounce: "🏀", wobble: "〰️", spin: "🌀", grow: "➕", shrink: "➖", show: "👁️", hide: "🙈",
  brighten: "☀️", dim: "🌙", play: "▶️", stop: "⏹️", fade: "🔉", hold: "⏸️", wait: "👆", cue: "📍",
};
const GROUPS: [Move["kind"], string][] = [["camera", "The camera"], ["object", "Things"], ["light", "Lights"], ["sound", "Sound"], ["timing", "Waiting"]];
const PERCENT: Record<string, { min: number; max: number; step: number; what: string }> = {
  grow: { min: 100, max: 400, step: 10, what: "How big" }, shrink: { min: 10, max: 100, step: 5, what: "How small" },
  brighten: { min: 100, max: 400, step: 10, what: "How bright" }, dim: { min: 0, max: 100, step: 5, what: "How dark" },
  fade: { min: 0, max: 100, step: 5, what: "How loud" },
};

/** The compiler's objections a builder can run into, in plain words that say what to press. */
const PLAIN: Record<string, string> = {
  K006: "This step cannot work yet. It is already there, so nothing would move. Pick another place.",
  K016: "This step cannot work yet. Two moves of the same thing cannot happen at the same time. Untick “At the same time” on this step, or make the step before shorter.",
  K022: "This step cannot work yet. A fall has to go down. Pick a place that is lower than where it starts.",
  W005: "Heads up: the camera reaches the very top or bottom before the end, and gets no higher or lower than that.",
  W002: "Heads up: this gets so close that it stops just before touching. Try fewer seconds or a slower speed.",
};

export interface BuilderHost {
  /** Shows a script in the playground. `playFrom` is a time in seconds to play from, or null to stay paused at the start. */
  show(script: string, playFrom: number | null): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...children: (Node | string)[]) => {
  const node = document.createElement(tag);
  const { class: cls, ...rest } = props;
  Object.assign(node, rest);
  if (cls) node.className = cls;
  node.append(...children);
  return node;
};

export interface Builder {
  script(): string;
  build(): Build;
  /** Adds a step of a move by name, with any settings to start from. */
  add(move: string, settings?: Partial<Step>): void;
  /** Writes the script and draws again, after the world's places changed. */
  redraw(): void;
}

/** The playground's own first scene: a fall from the balcony, with a shake. */
export function demoBuild(): Build {
  const start = emptyBuild();
  start.cameraAt = "balcony";
  start.steps.push(newStep(moveOf("fall to"), 1), { ...newStep(moveOf("shake"), 2), together: true, speed: "fast", seconds: 0.5 });
  return start;
}

export function mountBuilder(root: HTMLElement, host: BuilderHost, world: World = WORLD, first: Build = demoBuild()): Builder {
  const history = new History(first);
  let nextId = Math.max(0, ...first.steps.map(s => s.id)) + 1;
  const toScript = (build: Build, w: Words) => writeScript(build, w, world);
  let written = toScript(history.current, words);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- fixed parts ----------------------------------------------------------
  const say = el("p", { class: "b-say" });
  say.setAttribute("aria-live", "polite");
  const select = (choices: Choice[], value: string, label: string, onPick: (id: string) => void) => {
    const s = el("select");
    for (const c of choices) s.add(new Option(c.label, c.id));
    s.value = value;
    s.addEventListener("change", () => onPick(s.value));
    return el("label", { class: "b-field" }, el("span", {}, label), s);
  };
  const startRow = el("div", { class: "b-start" });
  const undo = el("button", { type: "button", class: "b-big" }, "↶ Undo");
  const redo = el("button", { type: "button" }, "↷ Redo");
  const clear = el("button", { type: "button" }, "Start over");
  const auto = el("input", { type: "checkbox", checked: !reduced });
  const bar = el("div", { class: "b-bar" }, undo, redo, clear, el("label", {}, auto, " Play after every change"));
  const steps = el("ol", { class: "b-steps" });
  const find = el("input", { type: "search", placeholder: "fall, spin, bigger, go around…", autocomplete: "off" });
  const palette = el("div", { class: "b-palette" });
  root.append(
    el("h2", {}, "1. Where the camera starts"), startRow,
    el("h2", {}, "2. What happens, in order"), bar, steps, say,
    el("h2", {}, "3. Add a step"),
    el("label", { class: "b-field b-find" }, el("span", {}, "Type a word, or just pick a button"), find),
    palette,
  );

  // ---- changes --------------------------------------------------------------
  /** Seconds into the scene at which a step starts: the length of everything before the step it starts with. */
  function startOf(build: Build, index: number): number {
    let lead = index;
    while (lead > 0 && build.steps[lead].together && canBeTogether(moveOf(build.steps[lead].move))) lead--;
    if (lead === 0) return 0;
    const before = compile(toScript({ ...build, steps: build.steps.slice(0, lead) }, words).script);
    return before.ok ? before.ir!.duration : 0;
  }

  function change(what: string, edit: (draft: Build) => void, playStep: number | null = null): void {
    const before = history.current;
    let aimed: Choice | null = null;
    const now = history.apply(b => { edit(b); aimed = aim(b, words, world); });
    if (now === before) return draw();
    refresh(aimed ? `${what} The camera now looks at ${(aimed as Choice).label}, because that is what makes it turn.` : what, playStep);
  }

  function refresh(what: string, playStep: number | null): void {
    const build = history.current;
    written = toScript(build, words);
    const at = playStep !== null && build.steps[playStep] ? startOf(build, playStep) : 0;
    host.show(written.script, auto.checked && playStep !== null ? at : null);
    draw();
    say.textContent = what;
  }

  function add(move: Move, settings: Partial<Step> = {}): void {
    const step = { ...newStep(move, nextId++, world), ...settings };
    change(`Added: ${move.label}. ${move.does}`, b => { b.steps.push(step); }, history.current.steps.length);
    steps.lastElementChild?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }

  undo.addEventListener("click", () => { if (history.canUndo) { history.undo(); refresh("Undone. That change is gone.", null); } });
  redo.addEventListener("click", () => { if (history.canRedo) { history.redo(); refresh("Put back.", null); } });
  clear.addEventListener("click", () => change("Cleared. Undo brings it back.", b => { b.steps = []; }));

  // ---- drawing --------------------------------------------------------------
  let dragged: number | null = null;

  function drawStart(build: Build): void {
    const at = select(world.places, build.cameraAt, "The camera starts at", id => change("Changed where the camera starts.", b => { b.cameraAt = id; }, 0));
    startRow.replaceChildren(at, select(world.lookAts ?? world.places.filter(p => p.id !== build.cameraAt), build.lookAt, "and looks at", id => change("Changed what the camera looks at.", b => { b.lookAt = id; }, 0)));
  }

  function card(step: Step, index: number, build: Build, problems: Map<number, string[]>): HTMLLIElement {
    const move = moveOf(step.move);
    const blanks = blanksOf(move.writes);
    const set = (what: string, edit: (s: Step) => void) => change(what, b => edit(b.steps[index]), index);
    const fields: Node[] = [];

    if (blanks.includes("thing")) fields.push(select(world.things, step.thing, "Which thing", id => set("Changed the thing.", s => { s.thing = id; })));
    if (blanks.includes("light")) fields.push(select(world.lights, step.light, "Which light", id => set("Changed the light.", s => { s.light = id; })));
    if (blanks.includes("sound")) fields.push(select(world.sounds, step.sound, "Which sound", id => set("Changed the sound.", s => { s.sound = id; })));
    const directions = directionsOf(move.writes);
    if (directions) {
      const group = el("div", { class: "b-choice" });
      group.setAttribute("role", "group");
      for (const d of directions) {
        const b = el("button", { type: "button" }, d[0].toUpperCase() + d.slice(1));
        b.setAttribute("aria-pressed", String((step.direction || directions[0]) === d));
        b.addEventListener("click", () => set(`Now ${d}.`, s => { if (move.move === "orbit") turnTo(s, d, world); else s.direction = d; }));
        group.append(b);
      }
      fields.push(el("div", { class: "b-field" }, el("span", {}, "Which way"), group));
    }
    if (blanks.includes("place")) {
      fields.push(select(isSpot(move) ? world.places.filter(p => !p.turned) : world.places, step.place, move.move === "orbit" || move.move === "loop" ? "Around" : "To", id => set("Changed the place.", s => { s.place = id; })));
    }
    if (canLook(move, world)) {
      fields.push(select([{ id: "", label: "the same thing as before" }, ...world.places.filter(p => p.id !== step.place)], step.look ?? "", "and look at", id => set("Changed what the camera looks at.", s => { s.look = id; })));
    }
    if (blanks.includes("degrees")) {
      const group = el("div", { class: "b-choice" });
      group.setAttribute("role", "group");
      for (const turn of turnsOf(step.direction, world)) {
        const b = el("button", { type: "button" }, turn.label);
        b.setAttribute("aria-pressed", String(degreesOf(step) === turn.degrees));
        b.addEventListener("click", () => set(`Now: ${turn.label.toLowerCase()}.`, s => { s.degrees = turn.degrees; }));
        group.append(b);
      }
      fields.push(el("div", { class: "b-field" }, el("span", {}, "How far around"), group));
    }
    if (blanks.includes("speed")) {
      const group = el("div", { class: "b-choice" });
      group.setAttribute("role", "group");
      for (const sp of words.speeds) {
        const b = el("button", { type: "button" }, sp.label);
        b.setAttribute("aria-pressed", String(step.speed === sp.word));
        b.addEventListener("click", () => set(`Now ${sp.label.toLowerCase()}.`, s => { s.speed = sp.word; }));
        group.append(b);
      }
      fields.push(el("div", { class: "b-field" }, el("span", {}, move.move === "shake" ? "How hard" : "How fast"), group));
    }
    const slider = (label: string, min: number, max: number, stepSize: number, value: number, unit: (v: number) => string, onSet: (v: number) => void) => {
      const out = el("output", {}, unit(value));
      const input = el("input", { type: "range", min: String(min), max: String(max), step: String(stepSize), value: String(value) });
      // Show the number while the slider moves; record one change when it is let go.
      input.addEventListener("input", () => { out.textContent = unit(Number(input.value)); });
      input.addEventListener("change", () => onSet(Number(input.value)));
      return el("label", { class: "b-field" }, el("span", {}, label), input, out);
    };
    if (blanks.includes("percent")) {
      const p = PERCENT[move.move];
      fields.push(slider(p.what, p.min, p.max, p.step, step.percent, v => `${v}%`, v => set(`Now ${v}%.`, s => { s.percent = v; })));
    }
    if (blanks.includes("degrees") && step.direction !== "up" && step.direction !== "down") {
      const most = world.flat ? 30 : 60;
      fields.push(slider("Go higher or lower on the way", -most, most, 5, step.rise ?? 0, v => v === 0 ? "stays level" : `${Math.abs(v)}° ${v > 0 ? "higher" : "lower"}`,
        v => set(v === 0 ? "Now it stays level." : `Now it ends ${v > 0 ? "higher" : "lower"}.`, s => { s.rise = v; s.degrees = degreesOf(s); })));
    }
    if (blanks.includes("seconds")) {
      fields.push(slider("How long", 0.5, Math.max(12, Math.ceil(step.seconds)), 0.5, step.seconds, v => `${v} second${v === 1 ? "" : "s"}`, v => set(`Now ${v} seconds.`, s => { s.seconds = v; })));
    }
    if (index > 0 && canBeTogether(move)) {
      const box = el("input", { type: "checkbox", checked: step.together });
      box.addEventListener("change", () => set(box.checked ? "Now at the same time as the step before." : "Now after the step before.", s => { s.together = box.checked; }));
      fields.push(el("label", { class: "b-together" }, box, ` ${words.together.label}`));
    }

    const up = el("button", { type: "button", title: "Move this step earlier", disabled: index === 0 }, "↑");
    up.setAttribute("aria-label", `Move step ${index + 1} earlier`);
    up.addEventListener("click", () => change("Moved earlier.", b => reorder(b, index, index - 1), index - 1));
    const down = el("button", { type: "button", title: "Move this step later", disabled: index === build.steps.length - 1 }, "↓");
    down.setAttribute("aria-label", `Move step ${index + 1} later`);
    down.addEventListener("click", () => change("Moved later.", b => reorder(b, index, index + 1), index + 1));
    const remove = el("button", { type: "button", title: "Take this step out" }, "✕ Remove");
    remove.setAttribute("aria-label", `Remove step ${index + 1}`);
    remove.addEventListener("click", () => change("Removed. Undo brings it back.", b => { b.steps.splice(index, 1); if (b.steps[0]) b.steps[0].together = false; }));
    const again = el("button", { type: "button", title: "Watch this step" }, "▶ Watch");
    again.addEventListener("click", () => host.show(written.script, startOf(history.current, index)));
    const grip = el("span", { class: "b-grip", title: "Drag to change the order" }, "⠿");
    grip.setAttribute("aria-hidden", "true");

    const li = el("li", { class: `b-step${step.together && index > 0 ? " together" : ""}`, draggable: true },
      el("div", { class: "b-head" }, grip, el("span", { class: "b-icon" }, ICONS[move.move] ?? "•"),
        el("strong", {}, `${index + 1}. ${sentenceOf(step, move, words, world)}`), el("span", { class: "b-tools" }, again, up, down, remove)),
      el("div", { class: "b-fields" }, ...fields),
    );
    for (const text of problems.get(index) ?? []) li.append(el("p", { class: "b-problem" }, text));
    li.addEventListener("dragstart", e => { dragged = index; e.dataTransfer?.setData("text/plain", String(index)); li.classList.add("dragging"); });
    li.addEventListener("dragend", () => { dragged = null; li.classList.remove("dragging"); });
    li.addEventListener("dragover", e => { if (dragged !== null && dragged !== index) { e.preventDefault(); li.classList.add("over"); } });
    li.addEventListener("dragleave", () => li.classList.remove("over"));
    li.addEventListener("drop", e => {
      e.preventDefault();
      li.classList.remove("over");
      const from = dragged;
      if (from !== null && from !== index) change("Moved.", b => reorder(b, from, index), index);
    });
    return li;
  }

  function draw(): void {
    const build = history.current;
    undo.disabled = !history.canUndo;
    redo.disabled = !history.canRedo;
    clear.disabled = build.steps.length === 0;
    // Anything the compiler objects to is shown on the step it is about, in the compiler's own words.
    const problems = new Map<number, string[]>(), elsewhere: string[] = [];
    for (const d of compile(written.script).diagnostics) {
      const index = written.lines.indexOf(d.line);
      if (index < 0) { if (d.severity === "error") elsewhere.push(d.message); continue; }
      // "Right to the top" is meant to stop at the top.
      if (d.code === "W005" && /^(up|down)$/.test(build.steps[index].direction)) continue;
      const text = PLAIN[d.code] ?? (d.severity === "error" ? `This step cannot work yet. ${d.message}` : `Heads up: ${d.message}`);
      problems.set(index, [...(problems.get(index) ?? []), text]);
    }
    // Redrawing must not take the keyboard away: remember which control had the focus and give it back.
    const controls = (box: Element) => [...box.querySelectorAll<HTMLElement>("button, select, input")];
    const focused = document.activeElement;
    const inStart = startRow.contains(focused) ? controls(startRow).indexOf(focused as HTMLElement) : -1;
    const stepBox = focused?.closest(".b-step") ?? null;
    const inStep = stepBox ? [[...steps.children].indexOf(stepBox), controls(stepBox).indexOf(focused as HTMLElement)] : null;
    drawStart(build);
    if (inStart >= 0) controls(startRow)[inStart]?.focus();
    steps.replaceChildren(...build.steps.map((s, i) => card(s, i, build, problems)));
    const again = inStep && steps.children[inStep[0]] ? controls(steps.children[inStep[0]])[inStep[1]] : undefined;
    if (again && !(again as HTMLButtonElement).disabled) again.focus();
    if (build.steps.length === 0) steps.append(el("li", { class: "b-empty" }, "Nothing happens yet. Pick a button below to add the first step."));
    // Never fail in silence, also when no step is to blame.
    for (const text of elsewhere) steps.append(el("li", { class: "b-problem" }, `This cannot play yet. ${text}`));
  }

  function drawPalette(): void {
    const found = search(words, find.value, world);
    palette.replaceChildren();
    for (const [kind, title] of GROUPS) {
      const mine = found.filter(m => m.kind === kind);
      if (mine.length === 0) continue;
      const group = el("div", { class: "b-group" }, el("h3", {}, title));
      for (const m of mine) {
        const b = el("button", { type: "button", class: "b-add", title: m.does },
          el("span", { class: "b-icon" }, ICONS[m.move] ?? "•"), el("span", {}, el("b", {}, m.label), el("small", {}, m.does)));
        b.addEventListener("click", () => add(m));
        group.append(b);
      }
      palette.append(group);
    }
    if (found.length === 0) palette.append(el("p", { class: "b-empty" }, `No button matches “${find.value}”. Try another word, or clear the box to see every button.`));
  }
  find.addEventListener("input", drawPalette);
  find.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    const [match] = search(words, find.value, world);
    if (find.value.trim() && match) { add(match); find.value = ""; drawPalette(); }
  });

  draw();
  drawPalette();
  return {
    script: () => written.script,
    build: () => history.current,
    add: (name, settings) => add(moveOf(name), settings),
    redraw: () => { written = toScript(history.current, words); draw(); drawPalette(); },
  };
}
