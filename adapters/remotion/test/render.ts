// Renders real Remotion frames and checks them against the Kinema sampler.
//
//   npm run test:remotion
//
// It bundles the project in test/fixture with @remotion/bundler, renders stills of both compositions
// (DOM + CSS, and React Three Fiber) with @remotion/renderer, finds the coloured markers in each
// picture, and compares where they are with where the sampled camera says they must be.
// Not part of `npm test`: it needs a browser and takes a while. Set KINEMA_CHROME to use a Chrome or
// chrome-headless-shell you already have; otherwise Remotion fetches its own.

import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition, ensureBrowser } from "@remotion/renderer";
// @ts-expect-error no type declarations
import { PNG } from "pngjs";
import * as THREE from "three";
import { createTimeline } from "@kinema/runtime";
import { kinemaAudio, kinemaDurationInFrames, kinemaMarkers } from "../src/index.js";
import { ARM, FPS, HEIGHT, SCRIPT, WIDTH } from "./fixture/script.js";

const browserExecutable = process.env.KINEMA_CHROME && existsSync(process.env.KINEMA_CHROME) ? process.env.KINEMA_CHROME : undefined;
const timeline = createTimeline(SCRIPT, { objectPositions: { crate: [-3, 0, 2] } });
const failures: string[] = [];
const check = (ok: boolean, text: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${text}`); if (!ok) failures.push(text); };

/** Where a world point lands in the picture, in pixels, for the sampled camera at a frame. */
function project(frame: number, point: readonly number[]): [number, number] {
  const s = timeline.sampleFrame(frame, FPS).camera;
  const camera = new THREE.PerspectiveCamera(s.fov, WIDTH / HEIGHT, 0.05, 100);
  camera.position.set(...s.position);
  camera.lookAt(...s.target);
  camera.updateMatrixWorld(true);
  const v = new THREE.Vector3(point[0], point[1], point[2]).project(camera);
  return [((v.x + 1) / 2) * WIDTH, ((1 - v.y) / 2) * HEIGHT];
}

/** Centre of the pixels that are mostly one colour channel, or null when there are too few. */
function find(png: any, channel: 0 | 1 | "white"): [number, number] | null {
  let n = 0, sx = 0, sy = 0;
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    const i = (y * png.width + x) * 4;
    const rgb = [png.data[i], png.data[i + 1], png.data[i + 2]];
    const hit = channel === "white" ? rgb.every(v => v > 200) : rgb[channel] > 150 && rgb.every((v, k) => k === channel || v < 90);
    if (hit) { n++; sx += x + 0.5; sy += y + 0.5; }
  }
  return n >= 4 ? [sx / n, sy / n] : null;
}

const out = mkdtempSync(join(tmpdir(), "kinema-remotion-"));
await ensureBrowser({ browserExecutable });
console.log("bundling…");
const serveUrl = await bundle({
  entryPoint: fileURLToPath(new URL("./fixture/index.tsx", import.meta.url)),
  // The Kinema packages are TypeScript sources that import each other as "./x.js".
  webpackOverride: config => ({ ...config, resolve: { ...config.resolve, extensionAlias: { ".js": [".ts", ".tsx", ".js"] } } }),
});

const total = kinemaDurationInFrames(SCRIPT, FPS);
check(total === 180, `the script is 6 s, so ${total} frames at ${FPS} fps`);
check(JSON.stringify(kinemaMarkers(SCRIPT, FPS)) === JSON.stringify([{ type: "cue", name: "arrived", scene: "one", frame: 120 }]), "the cue is at frame 120");
const [clip] = kinemaAudio(SCRIPT, "theme", FPS);
check(clip.from === 0 && clip.durationInFrames === 150 && clip.volume(0) === 0.5 && clip.volume(149) < 0.01 && kinemaAudio(SCRIPT, "theme", FPS).length === 1,
  "the theme plays for frames 0–150, from 50% volume fading to 0");

const TOLERANCE_PX = 1.5;
for (const id of ["dom", "three"]) {
  const composition = await selectComposition({ serveUrl, id, browserExecutable, chromiumOptions: { gl: "swangle" } });
  check(composition.durationInFrames === 180, `${id}: Remotion sees ${composition.durationInFrames} frames`);
  for (const frame of [0, 45, 90, 119, 135, 179]) {
    const output = join(out, `${id}-${frame}.png`);
    await renderStill({ composition, serveUrl, output, frame, browserExecutable, chromiumOptions: { gl: "swangle" } });
    const png = PNG.sync.read(readFileSync(output));
    const sample = timeline.sampleFrame(frame, FPS);

    const red = find(png, 0), wantRed = project(frame, [0, 1, 0]);
    const off = (a: [number, number] | null, b: [number, number]) => (a ? Math.hypot(a[0] - b[0], a[1] - b[1]) : Infinity);
    check(off(red, wantRed) <= TOLERANCE_PX, `${id} frame ${frame}: look-at marker at ${red?.map(v => v.toFixed(1))}, expected ${wantRed.map(v => v.toFixed(1))}`);

    const crate = sample.objects.crate;
    const green = find(png, 1);
    if (crate.visible) {
      const want = project(frame, crate.position!);
      check(off(green, want) <= TOLERANCE_PX, `${id} frame ${frame}: crate at ${green?.map(v => v.toFixed(1))}, expected ${want.map(v => v.toFixed(1))}`);
      // The marker on the crate's side shows its turn: counter-clockwise seen from above.
      const turn = (crate.rotation * Math.PI) / 180;
      const side = project(frame, [crate.position![0] + ARM * Math.cos(turn), crate.position![1], crate.position![2] - ARM * Math.sin(turn)]);
      const white = find(png, "white");
      check(off(white, side) <= TOLERANCE_PX, `${id} frame ${frame}: crate turned ${crate.rotation.toFixed(0)}°, side marker at ${white?.map(v => v.toFixed(1))}, expected ${side.map(v => v.toFixed(1))}`);
    } else {
      check(green === null && find(png, "white") === null, `${id} frame ${frame}: crate is hidden`);
    }
    if (id === "dom") {
      // The bar along the bottom is 2 px per percent of the key light's level.
      let width = 0;
      for (let x = 0; x < png.width; x++) { const i = ((png.height - 5) * png.width + x) * 4; if (png.data[i + 2] > 150 && png.data[i] < 90) width++; }
      check(Math.abs(width - sample.lights.key.level * 2) <= 1.5, `dom frame ${frame}: light bar ${width} px for a level of ${sample.lights.key.level.toFixed(1)}%`);
    }
  }
}

console.log(`\n${failures.length === 0 ? "All checks passed." : `${failures.length} check(s) failed.`} Stills are in ${out}`);
process.exit(failures.length === 0 ? 0 : 1);
