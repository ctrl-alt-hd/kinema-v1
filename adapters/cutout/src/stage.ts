// Draws a cutout world with Three.js. Each piece is an object the Kinema player can move, turn, size
// and hide by name; before every picture, draw() stands its drawings up for where the camera is.

import * as THREE from "three";
import { drawingsOf, lookAngles, seenFrom, sidesOf } from "./world.js";
import type { CutoutWorld, Drawing, Piece, Shown, Vec3, View } from "./world.js";

export interface Stage {
  camera: THREE.PerspectiveCamera;
  /** Every piece by its name, for the Kinema player. */
  objects: Record<string, THREE.Object3D>;
  /** sun and lamps, for the Kinema player. */
  lights: Record<string, { intensity: number }>;
  /** Shows another version of the world. Done when its drawings are loaded. */
  setWorld(world: CutoutWorld): Promise<void>;
  setSize(width: number, height: number): void;
  draw(): void;
  /** The piece at a point of the frame, -1 to 1 across and up, and where it was hit. */
  hit(across: number, up: number): { piece: Piece; point: Vec3 } | null;
  /** The width of a piece's front for one meter of height. */
  widthOf(drawing: string): number;
}

interface Sheet { texture: THREE.Texture; width: number; height: number }
interface Quad { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; }
interface Stood { piece: Piece; holder: THREE.Object3D; drawing: Drawing; quads: Quad[] }

const VERTEX = /* glsl */`
  uniform mat4 upright;
  varying vec2 at;
  varying float away, above;
  void main() {
    at = uv;
    above = (modelMatrix * vec4(position, 1.0)).y - cameraPosition.y;
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    away = length(p.xyz);
    gl_Position = projectionMatrix * p;
    // A card that leans back must not cut into what stands behind it: it hides and is hidden as if it stood straight.
    vec4 straight = projectionMatrix * viewMatrix * upright * vec4(position, 1.0);
    if (straight.w > 0.0) gl_Position.z = straight.z / straight.w * gl_Position.w;
  }`;
const FRAGMENT = /* glsl */`
  uniform sampler2D fromMap, toMap, fromNight, toNight;
  uniform vec4 fromBox, toBox;
  uniform vec3 toTurn;
  uniform float mixed, dark, lamps, haze;
  uniform vec3 tint, horizon;
  varying vec2 at;
  varying float away, above;
  // Where a drawing lies inside the card: left, bottom, width, height. A negative width mirrors it. Colors come multiplied by their alpha.
  // turn: radians a drawing is turned inside a square box, and the part of that box it takes.
  vec4 look(sampler2D map, vec4 box, vec3 turn) {
    vec2 p = (at - box.xy) / vec2(abs(box.z), box.w) - 0.5;
    p = vec2(cos(turn.x) * p.x - sin(turn.x) * p.y, sin(turn.x) * p.x + cos(turn.x) * p.y) / turn.yz + 0.5;
    // Looked up for every point, also outside the drawing: skipping some leaves stray dots along its edge.
    vec4 color = texture2D(map, vec2(box.z < 0.0 ? 1.0 - p.x : p.x, p.y));
    return color * step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0);
  }
  void main() {
    vec4 color = mix(look(fromMap, fromBox, vec3(0.0, 1.0, 1.0)), look(toMap, toBox, toTurn), mixed);
    vec4 glow = mix(look(fromNight, fromBox, vec3(0.0, 1.0, 1.0)), look(toNight, toBox, toTurn), mixed) * dark * lamps;
    color.rgb *= mix(vec3(1.0), tint, dark);
    color = vec4(glow.rgb + color.rgb * (1.0 - glow.a), max(color.a, glow.a));
    if (color.a < 0.004) discard;
    // Mist lies low: a moon or a cloud high up stays clear.
    if (haze > 0.0) color.rgb = mix(color.rgb, horizon * color.a, (1.0 - exp(-away * away / (haze * haze))) * (1.0 - smoothstep(0.02, 0.2, above / away)));
    gl_FragColor = color;
  }`;
const SKY = /* glsl */`
  uniform vec3 top, horizon, ground;
  uniform float dark, haze, hasGround;
  varying vec3 way;
  float star(vec3 d) {
    vec3 cell = floor(d * 90.0), inside = fract(d * 90.0) - 0.5;
    float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    return h > 0.992 ? smoothstep(0.34, 0.0, length(inside)) * fract(h * 7919.0) : 0.0;
  }
  void main() {
    vec3 d = normalize(way);
    vec3 color = mix(horizon, top, pow(clamp(d.y * 1.25, 0.0, 1.0), 0.62));
    color += star(d) * dark * smoothstep(0.05, 0.35, d.y);
    if (d.y < 0.0 && hasGround > 0.5) {
      float far = cameraPosition.y > 0.0 ? cameraPosition.y / -d.y : 0.0;
      color = mix(ground, horizon, haze > 0.0 ? 1.0 - exp(-far * far / (haze * haze)) : smoothstep(200.0, 4000.0, far));
    }
    gl_FragColor = vec4(color, 1.0);
  }`;
/** What daylight becomes when the sun is all the way down. */
const NIGHT_TINT = new THREE.Color(0.3, 0.36, 0.62);

export async function createStage(canvas: HTMLCanvasElement, first: CutoutWorld, art: Record<string, string>): Promise<Stage> {
  // Colors are used as they are drawn, with no conversion in between.
  THREE.ColorManagement.enabled = false;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.05, 5000);
  const lights = { sun: { intensity: 1 }, lamps: { intensity: 1 } };
  const shared = { dark: { value: 0 }, lamps: { value: 1 }, haze: { value: 0 }, tint: { value: NIGHT_TINT }, horizon: { value: new THREE.Color() } };
  const skyColors = { top: { value: new THREE.Color() }, ground: { value: new THREE.Color() }, hasGround: { value: 0 } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false, fragmentShader: SKY, uniforms: { ...shared, ...skyColors },
    vertexShader: "varying vec3 way; void main() { way = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -2;
  scene.add(sky);

  const drawings = drawingsOf(Object.keys(art));
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const sheets = new Map<string, Sheet>();
  async function load(file: string): Promise<void> {
    if (sheets.has(file)) return;
    const image = new Image();
    image.src = art[file];
    try { await image.decode(); } catch { throw new Error(`The drawing ${file} cannot be opened.`); }
    const width = image.naturalWidth || 300, height = image.naturalHeight || 300;
    // Vector drawings are drawn large, so they stay sharp when the camera comes close.
    const scale = Math.min(1600 / Math.max(width, height), /\.svg$/i.test(file) ? Infinity : 1);
    const sheet = document.createElement("canvas");
    sheet.width = Math.max(1, Math.round(width * scale));
    sheet.height = Math.max(1, Math.round(height * scale));
    sheet.getContext("2d")!.drawImage(image, 0, 0, sheet.width, sheet.height);
    const texture = new THREE.CanvasTexture(sheet);
    texture.premultiplyAlpha = true;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    texture.colorSpace = THREE.NoColorSpace;
    sheets.set(file, { texture, width, height });
  }

  let world = first, stood: Stood[] = [];
  const objects: Record<string, THREE.Object3D> = {};
  const plane = new THREE.PlaneGeometry(1, 1);
  const newQuad = (geometry: THREE.BufferGeometry = plane): Quad => {
    const mesh = new THREE.Mesh(geometry as THREE.PlaneGeometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, transparent: true, premultipliedAlpha: true,
      uniforms: { ...shared, fromMap: { value: blank }, toMap: { value: blank }, fromNight: { value: blank }, toNight: { value: blank },
        fromBox: { value: new THREE.Vector4(0, 0, 1, 1) }, toBox: { value: new THREE.Vector4(0, 0, 1, 1) }, toTurn: { value: new THREE.Vector3(0, 1, 1) }, mixed: { value: 0 }, upright: { value: new THREE.Matrix4() } },
    }));
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { mesh };
  };

  async function setWorld(next: CutoutWorld): Promise<void> {
    const wanted = new Set(next.pieces.flatMap(p => Object.values(drawings[p.drawing]?.views ?? {}).concat(Object.values(drawings[p.drawing]?.night ?? {}))));
    await Promise.all([...wanted].map(load));
    world = next;
    for (const s of stood) for (const q of s.quads) { scene.remove(q.mesh); q.mesh.material.dispose(); }
    for (const id of Object.keys(objects)) delete objects[id];
    stood = next.pieces.filter(p => drawings[p.drawing]).map(piece => {
      const holder = new THREE.Object3D();
      holder.name = piece.id;
      holder.position.fromArray(piece.at);
      holder.rotation.y = (piece.turn * Math.PI) / 180;
      objects[piece.id] = holder;
      return { piece, holder, drawing: drawings[piece.drawing], quads: Array.from({ length: piece.stands === "box" ? 6 : 1 }, () => newQuad()) };
    });
    shared.haze.value = next.haze;
  }

  const sizeOf = (s: Stood, view: View, k: number) => { const sheet = sheets.get(s.drawing.views[view]!)!; return { width: sheet.width * k, height: sheet.height * k }; };
  const nightOf = (s: Stood, view: View) => { const file = s.drawing.night[view]; return file ? sheets.get(file)!.texture : blank; };
  /** Puts one drawing, or one changing into another, on a card. Boxes are in card units: 0 to 1 from its lower left corner. */
  function paint(quad: Quad, s: Stood, from: Shown, to: Shown, mix: number, fromBox: number[], toBox: number[], toTurn = [0, 1, 1]): void {
    const u = quad.mesh.material.uniforms;
    u.fromMap.value = sheets.get(s.drawing.views[from.view]!)!.texture; u.toMap.value = sheets.get(s.drawing.views[to.view]!)!.texture;
    u.fromNight.value = nightOf(s, from.view); u.toNight.value = nightOf(s, to.view);
    u.mixed.value = mix;
    u.fromBox.value.fromArray(fromBox); u.toBox.value.fromArray(toBox); u.toTurn.value.fromArray(toTurn);
  }
  /** Stretches the unit card between three corners: lower left, lower right, upper left. */
  function span(quad: Quad, ll: THREE.Vector3, lr: THREE.Vector3, ul: THREE.Vector3): void {
    const x = lr.clone().sub(ll), y = ul.clone().sub(ll), z = x.clone().cross(y).normalize();
    quad.mesh.matrix.makeBasis(x, y, z).setPosition(ll.clone().addScaledVector(x, 0.5).addScaledVector(y, 0.5));
    quad.mesh.material.uniforms.upright.value.copy(quad.mesh.matrix);
    quad.mesh.visible = true;
  }

  const UP = new THREE.Vector3(0, 1, 0);
  function stand(s: Stood): void {
    const { holder, piece, quads } = s, size = holder.scale.y, has = (v: View) => s.drawing.views[v] !== undefined;
    for (const q of quads) q.mesh.visible = false;
    if (!holder.visible || size <= 0) return;
    const front = sheets.get(s.drawing.views.front!)!, k = (piece.height * size) / front.height;
    const at = holder.position, turn = holder.rotation.y;
    const right = new THREE.Vector3(Math.cos(turn), 0, -Math.sin(turn)), out = new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn));
    const point = (x: number, y: number, z: number) => at.clone().addScaledVector(right, x).addScaledVector(UP, y).addScaledVector(out, z);
    const full = [0, 0, 1, 1], plain = (view: View): Shown => ({ view, mirrored: false });
    const w = front.width * k, h = front.height * k;
    const away = camera.position.distanceTo(point(0, h / 2, 0));

    if (piece.stands === "lies") {
      // Seen from underneath it shows its underside, or else the same drawing through the paper.
      const under = camera.position.y < at.y, view = under && has("below") ? "below" : "front", b = sizeOf(s, view, k);
      const near = view === "below" ? -b.height / 2 : b.height / 2;
      span(quads[0], point(-b.width / 2, 0, near), point(b.width / 2, 0, near), point(-b.width / 2, 0, -near));
      paint(quads[0], s, plain(view), plain(view), 0, full, full);
      // What lies on the ground is under everything that stands on it, and from underneath it hides all of that.
      // Higher up, it takes its turn like the rest.
      const low = at.y < 0.5;
      quads[0].mesh.renderOrder = !low ? 1e6 - away : under ? 2e6 - at.y : -1 + at.y * 0.5;
      quads[0].mesh.material.depthWrite = false;
      quads[0].mesh.material.depthTest = !low;
      return;
    }
    for (const q of quads) q.mesh.renderOrder = 1e6 - away;

    if (piece.stands === "wall") {
      // Seen from behind it shows its back, or else its front through the paper.
      const behind = has("back") && camera.position.clone().sub(at).dot(out) < 0;
      const view = behind ? "back" : "front", b = sizeOf(s, view, k);
      span(quads[0], point(-b.width / 2, 0, 0), point(b.width / 2, 0, 0), point(-b.width / 2, b.height, 0));
      paint(quads[0], s, plain(view), plain(view), 0, behind ? [0, 0, -1, 1] : full, behind ? [0, 0, -1, 1] : full);
      return;
    }

    if (piece.stands === "box") {
      const sides = sidesOf(has), shown = (angle: number) => sides.find(x => x.angle === angle)?.shown;
      const flank = shown(90) ?? shown(270), deep = flank ? sizeOf(s, flank.view, k) : { width: w, height: h };
      const d = deep.width / 2, eaves = Math.min(h, deep.height);
      const face = (q: Quad, what: Shown | undefined, a: THREE.Vector3, b: THREE.Vector3, top: number) => {
        // Only the sides that face the camera: the drawings have no inside.
        const normal = b.clone().sub(a).cross(UP);
        if (camera.position.clone().sub(a).dot(normal) <= 0) return;
        const view = what ?? plain("front"), box = [0, 0, view.mirrored ? -1 : 1, 1];
        span(q, a, b, a.clone().addScaledVector(UP, top));
        paint(q, s, view, view, 0, box, box);
      };
      face(quads[0], shown(0), point(-w / 2, 0, d), point(w / 2, 0, d), h);
      face(quads[1], shown(90) ?? flank, point(w / 2, 0, d), point(w / 2, 0, -d), flank ? deep.height : h);
      face(quads[2], shown(180), point(w / 2, 0, -d), point(-w / 2, 0, -d), h);
      face(quads[3], shown(270) ?? flank, point(-w / 2, 0, -d), point(-w / 2, 0, d), flank ? deep.height : h);
      if (has("top")) {
        // The roof: flat, or folded along the middle where the front rises above the sides.
        const slope = (q: Quad, side: 1 | -1) => {
          const edge = (x: number, y: number, z: number) => point(x * side, y, z * side);
          const ll = edge(w / 2, eaves, d), lr = edge(w / 2, eaves, -d), ul = edge(0, h, d);
          if (camera.position.clone().sub(ll).dot(lr.clone().sub(ll).cross(ul.clone().sub(ll))) <= 0) return;
          span(q, ll, lr, ul);
          paint(q, s, plain("top"), plain("top"), 0, full, full);
        };
        slope(quads[4], 1); slope(quads[5], -1);
      }
      return;
    }

    // It turns to face the camera, and leans back half as far as the camera is high, so that it is not squashed
    // from above. A drawing of its top or underside faces the camera all the way.
    const middle = point(0, h / 2, 0);
    const { heading, elevation } = lookAngles(camera.position.toArray() as Vec3, middle.toArray() as Vec3, (turn * 180) / Math.PI);
    const seen = seenFrom(has, heading, elevation);
    const facing = turn + (heading * Math.PI) / 180, over = (elevation * Math.PI) / 180;
    const across = new THREE.Vector3(Math.cos(facing), 0, -Math.sin(facing)), toward = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing));
    const lean = (by: number) => UP.clone().multiplyScalar(Math.cos(by)).addScaledVector(toward, -Math.sin(by));
    // Each drawing keeps its own size. Sides stand on the ground; a top or underside is centered where the middle is seen.
    const flat = seen.to.view === "top" || seen.to.view === "below", toSize = sizeOf(s, seen.to.view, k);
    const round = flat ? Math.hypot(toSize.width, toSize.height) : 0;
    const boxOf = ({ view }: Shown) => {
      const b = sizeOf(s, view, k);
      // A top or underside is turned so that its front points where the piece's front does: the box has room for that.
      return view === "top" || view === "below" ? { left: -round / 2, bottom: (h / 2) * Math.cos(over) - round / 2, width: round, height: round }
        : { left: -b.width / 2, bottom: 0, width: b.width, height: b.height };
    };
    const spin = flat ? [((seen.to.view === "top" ? 1 : -1) * heading * Math.PI) / 180, toSize.width / round, toSize.height / round] : undefined;
    const a = boxOf(seen.from), b = boxOf(seen.to);
    const left = Math.min(a.left, b.left), bottom = Math.min(a.bottom, b.bottom);
    const width = Math.max(a.left + a.width, b.left + b.width) - left, height = Math.max(a.bottom + a.height, b.bottom + b.height) - bottom;
    const inCard = (x: typeof a, mirrored: boolean) => [(x.left - left) / width, (x.bottom - bottom) / height, (mirrored ? -1 : 1) * x.width / width, x.height / height];
    const corner = (up: THREE.Vector3, x: number, y: number) => at.clone().addScaledVector(across, x).addScaledVector(up, y);
    const card = (up: THREE.Vector3) => span(quads[0], corner(up, left, bottom), corner(up, left + width, bottom), corner(up, left, bottom + height));
    card(UP);
    const straight = quads[0].mesh.matrix.clone();
    card(lean((over / 2) * (flat ? 1 + seen.mix : 1)));
    quads[0].mesh.material.uniforms.upright.value.copy(straight);
    paint(quads[0], s, seen.from, seen.to, seen.mix, inCard(a, seen.from.mirrored), inCard(b, seen.to.mirrored), spin);
  }

  const day = new THREE.Color(), night = new THREE.Color();
  const between = (target: THREE.Color, a: string, b: string, dark: number) => { target.copy(day.set(a)).lerp(night.set(b), dark); };
  function draw(): void {
    const dark = Math.max(0, Math.min(1, 1 - lights.sun.intensity));
    shared.dark.value = dark;
    shared.lamps.value = lights.lamps.intensity;
    between(skyColors.top.value, world.sky.day[0], world.sky.night[0], dark);
    between(shared.horizon.value, world.sky.day[1], world.sky.night[1], dark);
    skyColors.hasGround.value = world.ground ? 1 : 0;
    if (world.ground) between(skyColors.ground.value, world.ground.day, world.ground.night, dark);
    sky.position.copy(camera.position);
    camera.updateMatrixWorld();
    for (const s of stood) stand(s);
    renderer.render(scene, camera);
  }

  await setWorld(first);
  return {
    camera, objects, lights, setWorld, draw,
    setSize(width, height) {
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    hit(across, up) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(across, up), camera);
      const owner = new Map(stood.flatMap(s => s.quads.filter(q => q.mesh.visible).map(q => [q.mesh as THREE.Object3D, s] as const)));
      const hits = [...owner.keys()].flatMap(m => { m.matrixWorld.copy(m.matrix); return ray.intersectObject(m, false); }).sort((a, b) => a.distance - b.distance);
      // Standing things come before the ground they stand on; the clear part of a drawing is not the drawing.
      for (const lying of [false, true]) for (const h of hits) {
        const s = owner.get(h.object)!;
        if ((s.piece.stands === "lies") !== lying || !inked(h)) continue;
        return { piece: s.piece, point: h.point.toArray().map(v => Math.round(v * 1000) / 1000) as Vec3 };
      }
      return null;
    },
    widthOf: name => { const sheet = sheets.get(drawings[name]?.views.front ?? ""); return sheet ? sheet.width / sheet.height : 1; },
  };

  function inked(h: THREE.Intersection): boolean {
    const u = (h.object as Quad["mesh"]).material.uniforms, box = (u.mixed.value < 0.5 ? u.fromBox : u.toBox).value as THREE.Vector4;
    const sheet = ((u.mixed.value < 0.5 ? u.fromMap : u.toMap).value as THREE.CanvasTexture).image as HTMLCanvasElement;
    const x = (h.uv!.x - box.x) / Math.abs(box.z), y = (h.uv!.y - box.y) / box.w;
    if (x < 0 || x > 1 || y < 0 || y > 1) return false;
    if (u.mixed.value >= 0.5 && u.toTurn.value.x !== 0) return Math.hypot(x - 0.5, y - 0.5) < 0.4;
    return sheet.getContext("2d")!.getImageData(Math.min(sheet.width - 1, Math.floor((box.z < 0 ? 1 - x : x) * sheet.width)), Math.min(sheet.height - 1, Math.floor((1 - y) * sheet.height)), 1, 1).data[3] > 60;
  }
}
