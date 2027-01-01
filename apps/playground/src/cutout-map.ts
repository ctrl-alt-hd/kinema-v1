// The map of a cutout world: seen from straight above, the back at the top and the front at the bottom.
// Pieces are dragged to where they stand. Nothing needs dragging, though: every piece can be picked from a list, and
// moved with the arrow keys or the arrow buttons next to the map.

import type { CutoutWorld, Piece } from "@kinema/adapter-cutout/world";

const SVG = "http://www.w3.org/2000/svg";
const svg = (tag: string, attributes: Record<string, string | number> = {}, ...children: Element[]) => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.append(...children);
  return node;
};

export interface MapOptions {
  /** The web address of a drawing's front picture, and its width for a height of one. */
  picture(drawing: string): { href: string; top?: string; wide: number };
  onSelect(id: string | null): void;
  /** While a piece is dragged. */
  onDrag(piece: Piece): void;
  /** A piece was put down somewhere else. */
  onMove(id: string, x: number, z: number): void;
}
export interface WorldMap {
  draw(world: CutoutWorld, selected: string | null): void;
  /** Shows the camera: where it is, what it looks at, and the way it takes. */
  camera(at: readonly number[], looksAt: readonly number[], path: (readonly number[])[]): void;
  zoom(by: number): void;
  /** Shows everything again, and the way the camera goes. */
  fit(world: CutoutWorld, path: (readonly number[])[]): void;
  /** The point in the middle of the map. */
  middle(): [number, number];
}

const near = (pieces: Piece[]) => {
  // Scenery far away would make everything else tiny: start with what is in the middle of things.
  const far = pieces.map(p => Math.hypot(p.at[0], p.at[2]) + (p.stands === "lies" ? p.height / 2 : 1)).sort((a, b) => a - b);
  const typical = far[Math.floor(far.length / 2)] ?? 4;
  return Math.max(4, ...far.filter(d => d <= Math.max(6, typical * 3))) * 1.12;
};

export function createMap(root: HTMLElement, options: MapOptions): WorldMap {
  const ground = svg("g"), route = svg("g", { class: "m-route" }), standing = svg("g");
  const view = svg("svg", { class: "m-map", role: "group", "aria-label": "Map of your world, seen from above" }, ground, route, standing) as SVGSVGElement;
  root.append(view);
  let half = 10, center: [number, number] = [0, 0], world: CutoutWorld | null = null, selected: string | null = null;
  /** A piece was touched on the map, so after the redraw the arrow keys are for it. */
  let touched = false;
  const wide = () => half * Math.max(1, view.clientWidth / Math.max(1, view.clientHeight));
  const frame = () => view.setAttribute("viewBox", `${center[0] - wide()} ${center[1] - half} ${2 * wide()} ${2 * half}`);
  const toWorld = (e: PointerEvent): [number, number] => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(view.getScreenCTM()!.inverse());
    return [p.x, p.y];
  };
  const r2 = (n: number) => Math.round(n * 100) / 100 + 0;

  function mark(piece: Piece): Element {
    const picture = options.picture(piece.drawing), on = piece.id === selected, lies = piece.stands === "lies";
    const g = svg("g", { class: `m-piece${on ? " on" : ""}${lies ? " lies" : ""}`, transform: `translate(${piece.at[0]} ${piece.at[2]})`, tabindex: 0, role: "button",
      "aria-label": `${piece.label}. Press the arrow keys to move it.`, "aria-pressed": String(on) });
    if (lies) {
      const w = piece.height * picture.wide;
      g.append(svg("image", { href: picture.href, x: -w / 2, y: -piece.height / 2, width: w, height: piece.height, preserveAspectRatio: "none", transform: `rotate(${-piece.turn})` }));
      if (on) g.append(svg("rect", { class: "m-ring", x: -w / 2, y: -piece.height / 2, width: w, height: piece.height, transform: `rotate(${-piece.turn})` }));
    } else {
      // Large enough to grab, whatever its real size.
      const r = Math.max(half * 0.045, Math.min(piece.height * 0.3, half * 0.09)), box = { x: -r * 0.8, y: -r * 0.8, width: r * 1.6, height: r * 1.6 };
      g.append(svg("circle", { class: "m-ring", r }), svg("image", { href: picture.href, ...box }));
      if (on) {
        const a = (piece.turn * Math.PI) / 180;
        g.append(svg("line", { class: "m-front", x1: Math.sin(a) * r, y1: Math.cos(a) * r, x2: Math.sin(a) * r * 1.7, y2: Math.cos(a) * r * 1.7 }));
      }
    }
    g.append(svg("title"));
    g.lastElementChild!.textContent = piece.label;
    g.addEventListener("pointerdown", event => {
      const e = event as PointerEvent, was = selected;
      touched = true;
      options.onSelect(piece.id);
      // What lies on the ground is large and easily caught by mistake: it moves only once it is picked.
      if (lies && was !== piece.id) return;
      e.preventDefault();
      const from = toWorld(e), start = [piece.at[0], piece.at[2]];
      let moved: [number, number] | null = null;
      const drag = (ev: PointerEvent) => {
        const to = toWorld(ev);
        moved = [r2(start[0] + to[0] - from[0]), r2(start[1] + to[1] - from[1])];
        standing.parentElement!.querySelector(".m-piece.on")?.setAttribute("transform", `translate(${moved[0]} ${moved[1]})`);
        options.onDrag({ ...piece, at: [moved[0], piece.at[1], moved[1]] });
      };
      const drop = () => {
        removeEventListener("pointermove", drag);
        removeEventListener("pointerup", drop);
        removeEventListener("pointercancel", drop);
        if (moved) options.onMove(piece.id, ...moved);
      };
      addEventListener("pointermove", drag);
      addEventListener("pointerup", drop);
      addEventListener("pointercancel", drop);
    });
    g.addEventListener("keydown", event => {
      const e = event as KeyboardEvent, step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); options.onSelect(piece.id); }
      if (!step) return;
      e.preventDefault();
      const by = e.shiftKey ? 1 : 0.25;
      options.onSelect(piece.id);
      options.onMove(piece.id, r2(piece.at[0] + step[0] * by), r2(piece.at[2] + step[1] * by));
    });
    return g;
  }

  function draw(next: CutoutWorld, on: string | null): void {
    const focused = view.contains(document.activeElement);
    world = next; selected = on;
    const byDepth = [...next.pieces].sort((a, b) => a.at[2] - b.at[2]);
    ground.replaceChildren(...next.pieces.filter(p => p.stands === "lies").map(mark));
    standing.replaceChildren(...byDepth.filter(p => p.stands !== "lies").map(mark));
    frame();
    if (focused || touched) (view.querySelector(".m-piece.on") as SVGElement | null)?.focus({ preventScroll: true });
    touched = false;
  }
  new ResizeObserver(frame).observe(view);

  return {
    draw,
    camera(at, looksAt, path) {
      const r = half * 0.045, a = Math.atan2(looksAt[0] - at[0], looksAt[2] - at[2]);
      const tip = (turn: number, far: number) => `${at[0] + Math.sin(a + turn) * far} ${at[2] + Math.cos(a + turn) * far}`;
      route.replaceChildren(
        svg("polyline", { class: "m-path", points: path.map(p => `${p[0]},${p[2]}`).join(" ") }),
        svg("path", { class: "m-look", d: `M${at[0]} ${at[2]}L${tip(0.4, r * 5)}L${tip(-0.4, r * 5)}Z` }),
        svg("circle", { class: "m-camera", cx: at[0], cy: at[2], r }),
      );
    },
    zoom(by) { half = Math.max(2, Math.min(600, half * by)); if (world) draw(world, selected); },
    fit(w, path) { half = Math.min(600, Math.max(near(w.pieces), ...path.map(p => Math.abs(p[2]) * 1.1))); center = [0, 0]; draw(w, selected); },
    middle: () => center,
  };
}
