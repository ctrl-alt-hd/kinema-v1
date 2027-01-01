// The page behind `kinema world look`: it draws a cutout world at a list of moments, and every drawing
// with all its sides, as contact sheets. An assistant without eyes on the studio checks its work with them.

import type { IR } from "@kinema/compiler";
import { createShow } from "./show.js";
import { createStage } from "./stage.js";
import { VIEWS, drawingsOf } from "./world.js";
import type { CutoutWorld } from "./world.js";

const LABEL = 26;
function sheet(columns: number, rows: number, width: number, height: number): { canvas: HTMLCanvasElement; cell(i: number, label: string, draw: (c: CanvasRenderingContext2D, x: number, y: number) => void): void } {
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d")!;
  canvas.width = columns * width; canvas.height = rows * (height + LABEL);
  c.fillStyle = "#16161c"; c.fillRect(0, 0, canvas.width, canvas.height);
  c.font = "16px sans-serif"; c.textBaseline = "middle";
  return {
    canvas,
    cell(i, label, draw) {
      const x = (i % columns) * width, y = Math.floor(i / columns) * (height + LABEL);
      c.fillStyle = "#fff"; c.fillText(label, x + 8, y + LABEL / 2, width - 16);
      draw(c, x, y + LABEL);
    },
  };
}

/** The world at the given moments of a script, each with a label. */
export async function film(world: CutoutWorld, ir: IR, art: Record<string, string>, moments: { time: number; label: string }[]): Promise<string> {
  const scale = 420 / Math.max(world.width, world.height), width = Math.round(world.width * scale), height = Math.round(world.height * scale);
  const canvas = document.createElement("canvas"), stage = await createStage(canvas, world, art);
  stage.setSize(width * 2, height * 2);
  const show = createShow(stage, world, ir), out = sheet(4, Math.ceil(moments.length / 4), width, height);
  moments.forEach(({ time, label }, i) => { show.at(time); out.cell(i, label, (c, x, y) => c.drawImage(canvas, x, y, width, height)); });
  return out.canvas.toDataURL("image/png");
}

/** Every drawing, one row each, on a pattern that shows where it is see-through. The glow of a -night file is drawn over its side. */
export async function drawings(art: Record<string, string>): Promise<string> {
  const all = Object.entries(drawingsOf(Object.keys(art))), size = 180;
  const columns = Math.max(1, ...all.map(([, d]) => Object.keys(d.views).length)), out = sheet(columns, all.length, size, size);
  const open = async (file: string) => { const i = new Image(); i.src = art[file]; await i.decode(); return i; };
  for (const [row, [name, d]] of all.entries()) {
    let column = 0;
    for (const view of VIEWS) {
      const file = d.views[view], night = d.night[view];
      if (!file) continue;
      const pictures = await Promise.all([file, ...(night ? [night] : [])].map(open));
      out.cell(row * columns + column++, `${name}: ${view}${night ? " + night" : ""}`, (c, x, y) => {
        for (let a = 0; a < size; a += 20) for (let b = 0; b < size; b += 20) { c.fillStyle = (a + b) % 40 ? "#8a8a96" : "#a4a4b0"; c.fillRect(x + a, y + b, 20, 20); }
        for (const p of pictures) { const k = Math.min(size / p.width, size / p.height) * 0.94; c.drawImage(p, x + (size - p.width * k) / 2, y + (size - p.height * k) / 2, p.width * k, p.height * k); }
      });
    }
  }
  return out.canvas.toDataURL("image/png");
}
