// Camera maths for renderers that are not a 3D engine: a view matrix for
// anything that takes one (WebGL, WebGPU, canvas), and the CSS transform that
// puts a DOM "world" behind the same camera.

import type { CameraSample } from "./camera.js";

type V3 = [number, number, number];
const sub = (a: readonly number[], b: readonly number[]): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** The camera's right, up and backward axes in world space (the camera looks along -backward). */
export function cameraAxes(camera: CameraSample): { right: V3; up: V3; back: V3 } {
  let back = sub(camera.position, camera.target);
  if (Math.hypot(back[0], back[1], back[2]) === 0) back = [0, 0, 1];
  back = unit(back);
  const level: V3 = [...camera.up];
  let right = cross(level, back);
  if (Math.hypot(right[0], right[1], right[2]) === 0) {
    // Looking straight up or down: nudge the view, as Three.js lookAt does.
    back = unit([back[0], back[1], back[2] + 0.0001]);
    right = cross(level, back);
  }
  right = unit(right);
  return { right, up: cross(back, right), back };
}

/** World-to-camera matrix, 16 numbers in column-major order (the layout WebGL, WebGPU and Three.js use). */
export function viewMatrix(camera: CameraSample): number[] {
  const { right, up, back } = cameraAxes(camera);
  const p = camera.position;
  return [
    right[0], up[0], back[0], 0,
    right[1], up[1], back[1], 0,
    right[2], up[2], back[2], 0,
    -dot(right, p), -dot(up, p), -dot(back, p), 1,
  ];
}

export interface CssCamera {
  /** CSS `perspective` for the viewport element, in pixels. */
  perspective: number;
  /** CSS `transform` for the world element inside the viewport. */
  transform: string;
}

/**
 * The CSS that shows a DOM world through the camera.
 *
 *   <div style="width:W; height:H; overflow:hidden; perspective: {perspective}px">                 viewport
 *     <div style="position:absolute; left:0; top:0; transform-origin:0 0;
 *                 transform-style:preserve-3d; transform: {transform}">                            world
 *       <div style="position:absolute; left:0; top:0; transform-origin:0 0;
 *                   transform-style:preserve-3d; transform: {cssPlace([x, y, z])}">…</div>         a thing at a point
 *
 * `transform-origin: 0 0` matters on both: without it CSS turns each element about its own centre.
 * `pixelsPerMeter` is the size of one Kinema meter in the world's CSS pixels.
 */
export function cssCamera(camera: CameraSample, viewport: { width: number; height: number }, pixelsPerMeter = 100): CssCamera {
  const perspective = viewport.height / 2 / Math.tan((camera.fov * Math.PI) / 360);
  const m = viewMatrix(camera);
  const n = (v: number) => (Math.abs(v) < 1e-10 ? 0 : Number(v.toFixed(10)));
  // CSS y points down, on both sides of the matrix: the world is laid out with y flipped (cssPlace),
  // and the picture has y flipped. So the y row and the y column change sign; where they cross, twice.
  const css = [
    m[0], -m[1], m[2], 0,
    -m[4], m[5], -m[6], 0,
    m[8], -m[9], m[10], 0,
    m[12] * pixelsPerMeter, -m[13] * pixelsPerMeter, m[14] * pixelsPerMeter, 1,
  ].map(n).join(", ");
  return {
    perspective,
    transform: `translate(${n(viewport.width / 2)}px, ${n(viewport.height / 2)}px) translateZ(${n(perspective)}px) matrix3d(${css})`,
  };
}

/**
 * CSS `transform` that puts an element's top-left corner at a Kinema point, optionally turned about
 * the vertical axis (counter-clockwise seen from above, as in Kinema).
 */
export function cssPlace(point: readonly [number, number, number], rotationDegrees = 0, pixelsPerMeter = 100): string {
  const turn = rotationDegrees ? ` rotateY(${rotationDegrees}deg)` : "";
  return `translate3d(${point[0] * pixelsPerMeter}px, ${-point[1] * pixelsPerMeter}px, ${point[2] * pixelsPerMeter}px)${turn}`;
}
