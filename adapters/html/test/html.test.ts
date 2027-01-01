import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compile } from "@kinema/compiler";
import { createSampler } from "@kinema/runtime";
import { DEPTHS, REST, createShot, farPoint, fillFrame, homeDistance, partMotion, partPlacement, pictureAt, pixelsPerMeter, standardSpots, stageTransform, turnedSpots, turnsCamera, viewpoint } from "../src/index.js";
import { bundleRuntime, removeCamera, saveCamera, startStudio, withCamera, withoutCamera } from "../src/studio.js";

const size = { width: 1920, height: 1080 };
const near = (a: number, b: number, eps = 0.02) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

/** Where a point of the picture lands on screen under a stage transform, worked out by hand. */
function project(transform: string, pixel: [number, number], z = 0): [number, number] {
  const p = Number(/perspective\(([\d.]+)px\)/.exec(transform)![1]);
  const m = /matrix3d\(([^)]+)\)/.exec(transform)![1].split(",").map(Number);
  const [x, y] = pixel;
  // matrix3d is column-major; then translateZ(p), then perspective, then the move to the middle.
  const vx = m[0] * x + m[4] * y + m[8] * z + m[12], vy = m[1] * x + m[5] * y + m[9] * z + m[13], vz = m[2] * x + m[6] * y + m[10] * z + m[14] + p;
  const w = 1 - vz / p;
  return [size.width / 2 + vx / w, size.height / 2 + vy / w];
}

const whole = (v: number) => Math.round(v) + 0;
const script = (lines: string) => {
  const anchors = standardSpots(size).map(s => `anchor ${s.id} at ${s.at.join(" ")}`).join("\n");
  return `scene "s"\n${anchors}\nanchor faraway at ${farPoint(size).join(" ")}\ncamera at whole\ncamera look at faraway\n${lines}\n`;
};
const cameraAt = (lines: string, t: number) => {
  const result = compile(script(lines));
  assert.deepEqual(result.diagnostics.filter(d => d.severity === "error"), []);
  return createSampler(result.ir!).sampleAt(t).camera;
};

test("from the whole-picture viewpoint nothing moves", () => {
  const t = stageTransform(cameraAt("hold for 1s", 0), size);
  for (const pixel of [[0, 0], [1920, 1080], [300, 900]] as [number, number][]) {
    const [x, y] = project(t, pixel);
    near(x, pixel[0]); near(y, pixel[1]);
  }
  near(homeDistance(size), 1 / Math.tan((25 * Math.PI) / 180), 1e-9);
  near(homeDistance(size), 2.1445, 1e-4);
  // A move to a close-up takes about half a second fast, one second at normal speed.
  near(createSampler(compile(script("fly to middle medium")).ir!).duration, 1.07, 0.01);
});

test("going to a spot shows it twice as large, straight on, and stays inside the picture", () => {
  const end = stageTransform(cameraAt("fly to middle fast", 99), size);
  assert.deepEqual(project(end, [960, 540]).map(whole), [960, 540]);
  assert.deepEqual(project(end, [480, 270]).map(whole), [0, 0]);
  // The top left corner close-up shows the picture's corner in the frame's corner, not empty space.
  const corner = stageTransform(cameraAt("cut to topleft", 0), size);
  assert.deepEqual(project(corner, [0, 0]).map(whole), [0, 0]);
  assert.deepEqual(project(corner, [960, 540]).map(whole), [1920, 1080]);
  assert.deepEqual(viewpoint(size, { x: -500, y: 5000 }, 2), viewpoint(size, { x: 0, y: 1080 }, 2));
  // Moving never turns the camera: a straight line of the picture stays straight and level.
  const mid = stageTransform(cameraAt("fly to bottomright fast", 1.3), size);
  const a = project(mid, [200, 400]), b = project(mid, [1700, 400]);
  near(a[1], b[1], 0.05);
});

test("every flat move compiles: zoom, slide, shake, fall, rise, descend, jump, wait", () => {
  const lines = ["zoom in fast for 2s", "slide right medium for 2s", "shake fast for 1s", "fall to bottom", "rise to top fast", "descend to bottomleft slowly", "cut to whole", "hold for 1s"];
  for (const line of lines) cameraAt(line, 0.5);
  // A fall has to go down, on a flat picture too.
  assert.deepEqual(compile(script("cut to bottom\nfall to top")).diagnostics.map(d => d.code), ["K022"]);
  // Zooming in makes the picture larger about its middle.
  const zoomed = stageTransform(cameraAt("zoom in fast for 2s", 2), size);
  assert.ok(project(zoomed, [0, 0])[0] < -100);
  assert.deepEqual(project(zoomed, [960, 540]).map(whole), [960, 540]);
});

test("layers: unchanged from the whole-picture viewpoint, and they move the way a thing at that depth would", () => {
  const origin = { x: 300, y: 200 };
  /** Where a point of a layer ends up in the picture plane, before the camera's own transform. */
  const placed = (z: number, camera: ReturnType<typeof cameraAt>, p: [number, number]): [number, number] => {
    const place = partPlacement(size, origin, z, camera, REST);
    assert.equal(place.rotate, "0deg");
    const [tx, ty] = place.translate.split(" ").map(parseFloat), s = Number(place.scale);
    return [origin.x + (p[0] - origin.x) * s + tx, origin.y + (p[1] - origin.y) * s + ty];
  };
  const home = cameraAt("hold for 1s", 0);
  const moved = cameraAt("fly to bottomright fast\nmeanwhile shake fast for 1s", 0.6);
  // Turned to one side and up as well: a layer is where it is, whichever way the camera looks.
  const turned = cameraAt("pan left medium for 1s\ntilt up slowly for 1s\nslide right fast for 1s", 99);
  const k = pixelsPerMeter(size), d = homeDistance(size) * k;
  for (const z of Object.values(DEPTHS)) for (const p of [[0, 0], [1500, 900]] as [number, number][]) {
    // At home: exactly where the video drew it.
    const [hx, hy] = placed(z, home, p);
    near(hx, p[0]); near(hy, p[1]);
    // Anywhere else: the same place on screen as a real point at depth z. That point is the layer's
    // pixel pushed back from the home viewpoint, so it sits at C + (p - C)(d - z)/d, depth z.
    const real: [number, number] = [960 + (p[0] - 960) * (d - z * k) / d, 540 + (p[1] - 540) * (d - z * k) / d];
    for (const camera of [moved, turned]) {
      const t = stageTransform(camera, size);
      const want = project(t, real, z * k), got = project(t, placed(z, camera, p));
      near(got[0], want[0], 0.1); near(got[1], want[1], 0.1);
    }
  }
  // Slide the camera to the right: a layer in front shifts further on screen than one behind.
  const slid = cameraAt("slide right fast for 1s", 1);
  const shift = (z: number) => placed(z, home, [960, 540])[0] - placed(z, slid, [960, 540])[0];
  assert.ok(shift(DEPTHS.close) > 0 && shift(DEPTHS.normal) === 0 && shift(DEPTHS["far back"]) < 0);
  // A camera that comes closer than a layer does not turn it inside out.
  assert.ok(Number(partPlacement(size, origin, DEPTHS.close, { ...home, position: [1.7, -1, 0.2] }, REST).scale) > 0);
});

test("the camera turns: around the picture, and to either side, with the edges kept out of sight", () => {
  const ir = (lines: string, look = "middleflat") => {
    const anchors = [...standardSpots(size), ...turnedSpots(size)].map(s => `anchor ${s.id} at ${s.at.join(" ")}`).join("\n");
    const result = compile(`scene "s"\n${anchors}\nanchor faraway at ${farPoint(size).join(" ")}\nanchor middleflat at ${960 / 540} -1 0\ncamera at whole\ncamera look at ${look}\n${lines}\n`);
    assert.deepEqual(result.diagnostics.filter(d => d.severity === "error"), []);
    return result.ir!;
  };
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const layers of [[], [{ selector: "#sky", depth: "far back" as const, full: true }]]) {
    const shot = createShot(ir("orbit around middleflat slowly for 2s\nfly to fromabove medium"), layers);
    let before = shot.at(0, size).camera;
    assert.ok(Math.abs(before.fov - 50) < 0.1, "from the front the whole picture shows");
    for (let t = 0; t <= shot.duration; t += 1 / 30) {
      const { camera, filled } = shot.at(t, size);
      assert.ok(filled, `the frame is filled at ${t}`);
      for (const [across, up] of corners) {
        const [x, y] = pictureAt(camera, size, across, up)!;
        assert.ok(x > -1e-3 && x < 1920 / 540 + 1e-3 && y < 1e-3 && y > -2 - 1e-3, `corner at ${x}, ${y} at ${t}`);
        // The same point, sent through the CSS the page gets, lands in that corner of the frame.
        const [px, py] = project(stageTransform(camera, size), [x * 540, -y * 540]);
        near(px, 960 + across * 960, 0.5); near(py, 540 - up * 540, 0.5);
      }
      // The middle stays in the middle, and the zoom that hides the edges never jumps.
      const [mx, my] = project(stageTransform(camera, size), [960, 540]);
      near(mx, 960, 0.1); near(my, 540, 0.1);
      assert.ok(Math.abs(camera.fov - before.fov) < 2.5, `${before.fov} to ${camera.fov} at ${t}`);
      before = camera;
    }
  }
  // Too far round, the edge cannot be hidden, and that is said.
  const far = createShot(ir("orbit around middleflat slowly for 7s"));
  assert.equal(far.at(1, size).filled, true);
  assert.equal(far.at(7, size).filled, false);
  // A script that never turns the camera is left exactly as it is, edges and all.
  const straight = ir("slide right fast for 2s", "faraway");
  assert.equal(turnsCamera(straight), false);
  assert.deepEqual(createShot(straight).at(2, size).camera, createSampler(straight).sampleAt(2).camera);
  for (const line of ["pan left slowly for 1s", "tilt up slowly for 1s"]) assert.equal(turnsCamera(ir(line, "faraway")), true);
  assert.equal(fillFrame({ position: [1, -1, -2], target: [1, -1, 0], up: [0, 1, 0], fov: 50 }, size).filled, false);
});

test("things: a part of the picture moves, drops, bounces, turns, grows and hides as the script says", () => {
  // The sun's middle is at pixel (1390, 570). The script sends it to the middle of the picture.
  const k = pixelsPerMeter(size);
  const source = `scene "s"
anchor whole at ${viewpoint(size, { x: 960, y: 540 }, 1).join(" ")}
anchor faraway at ${farPoint(size).join(" ")}
anchor sunhome at ${1390 / k} ${-570 / k} 0
anchor middleflat at ${960 / k} ${-540 / k} 0
object sun at sunhome
object title
camera at whole
camera look at faraway
move sun to middleflat fast
spin sun fast for 1s
meanwhile grow sun to 200% for 1s
hide sun
hold for 1s
show sun
bounce sun for 1s
`;
  const result = compile(source);
  assert.deepEqual(result.diagnostics.filter(d => d.severity === "error"), []);
  const shot = createShot(result.ir!);
  const moves = result.ir!.scenes[0].objects!.sun.actions;
  const at = (t: number) => shot.at(t, size).motions.sun;
  // Before anything: exactly where the video drew it. On the plane, with no camera move, the CSS changes nothing.
  assert.deepEqual(at(0), REST);
  assert.deepEqual(partPlacement(size, { x: 1240, y: 420 }, 0, shot.at(0, size).camera, REST), { translate: "0px 0px", scale: "1", rotate: "0deg" });
  // After the move: its middle is on the middle of the picture. Pixels down are meters up, turned over.
  const moved = at(moves[0].end);
  near(1390 + moved.x, 960, 0.01); near(570 + moved.y, 540, 0.01);
  // Halfway, it is halfway (linear ease or not, it is on the straight line between the two).
  const half = at(moves[0].end / 2);
  near(half.y / half.x, (540 - 570) / (960 - 1390), 1e-6);
  // Spin and grow: counter-clockwise degrees in the picture, and twice the size.
  // (Just before the spin ends: at its end the "hide" that follows is already in effect.)
  const spun = at(moves[1].end - 1e-7);
  assert.ok(spun.turn > 0);
  near(spun.size, 2, 1e-5);
  const css = partPlacement(size, { x: 1390, y: 570 }, 0, shot.at(moves[1].end, size).camera, spun);
  assert.equal(css.scale, "2");
  assert.equal(css.rotate, `${Number((-spun.turn).toFixed(4))}deg`);
  near(parseFloat(css.translate), 960 - 1390, 0.01);
  // Hidden: drawn at size 0, and back at its size when shown.
  const hidden = moves.find(a => a.type === "hide")!.end + 0.5;
  assert.equal(at(hidden).visible, false);
  assert.equal(partPlacement(size, { x: 0, y: 0 }, 0, shot.at(hidden, size).camera, at(hidden)).scale, "0");
  const bounce = moves.find(a => a.type === "bounce")!;
  assert.equal(at(bounce.start).visible, true);
  // A bounce goes up the picture (fewer pixels down) and lands where it started.
  assert.ok(at(bounce.start + 0.2).y < at(bounce.start).y - 10);
  near(at(bounce.end).y, at(bounce.start).y, 1e-6);
  // A part on a nearer layer is drawn larger, and travels further on screen by the same factor.
  const nearer = partPlacement(size, { x: 1390, y: 570 }, DEPTHS.close, shot.at(moves[0].end, size).camera, moved);
  const flat = partPlacement(size, { x: 1390, y: 570 }, 0, shot.at(moves[0].end, size).camera, moved);
  const rest = partPlacement(size, { x: 1390, y: 570 }, DEPTHS.close, shot.at(moves[0].end, size).camera, REST);
  near(parseFloat(nearer.translate) - parseFloat(rest.translate), parseFloat(flat.translate) * Number(rest.scale), 0.01);
  // The video's own animation has shifted the part 0 px across and -200 px down the picture (up). Turned a
  // quarter and doubled, it must still be centred where it was: its middle does not swing.
  const origin = { x: 1390, y: 570 }, own = { x: 0, y: -200 };
  const turned = partPlacement(size, origin, 0, shot.at(0, size).camera, { ...REST, turn: 90, size: 2 }, own);
  const [tx, ty] = turned.translate.split(" ").map(parseFloat), deg = (parseFloat(turned.rotate) * Math.PI) / 180, sc = Number(turned.scale);
  // CSS: translate, then rotate and scale about the origin, then the part's own shift.
  const middle = [origin.x + tx + sc * (own.x * Math.cos(deg) - own.y * Math.sin(deg)), origin.y + ty + sc * (own.x * Math.sin(deg) + own.y * Math.cos(deg))];
  near(middle[0], origin.x + own.x, 0.01); near(middle[1], origin.y + own.y, 0.01);
  // An object the script does not place can be turned and sized, but has nowhere to move from.
  assert.deepEqual(shot.at(3, size).motions.title, REST);
  assert.deepEqual(partMotion(size, [1, -1, 0], { position: null, rotation: 30, scale: 50, visible: true }), { x: 0, y: 0, turn: 30, size: 0.5, visible: true });
});

test("saving writes into the video's folder, adds one line, and can be taken out again", async () => {
  const folder = mkdtempSync(join(tmpdir(), "kinema-html-"));
  const page = "<!doctype html><html><body>\n<div data-composition-id=\"main\"></div>\n<script>var x = 1;</script>\n</body></html>\n";
  writeFileSync(join(folder, "index.html"), page);
  const camera = { build: { steps: [] }, spots: [], layers: [{ selector: "#hills", depth: "front" as const }],
    things: [{ name: "part2", selector: "#sun" }, { name: "part3", selector: "#hills" }],
    script: script("fly to middle fast\nmeanwhile shake fast for 1s").replace("camera at whole", "anchor part2home at 2.5 -1 0\nobject part2 at part2home\ncamera at whole") + "spin part2 fast for 1s\n" };
  assert.deepEqual(await saveCamera(folder, camera), { ok: true, files: ["kinema/camera.kinema", "kinema/camera.json", "kinema/camera.js", "index.html"], switchedOn: true });
  await saveCamera(folder, camera);
  const saved = readFileSync(join(folder, "index.html"), "utf8");
  assert.equal(saved.match(/data-kinema/g)!.length, 1, "the line is added once, however often you save");
  assert.ok(saved.indexOf("data-kinema") > saved.indexOf("var x = 1") && saved.indexOf("data-kinema") < saved.indexOf("</body>"));
  assert.equal(withoutCamera(saved), page);
  assert.equal(readFileSync(join(folder, "kinema", "camera.kinema"), "utf8"), camera.script);
  const js = readFileSync(join(folder, "kinema", "camera.js"), "utf8");
  assert.match(js, /KinemaHtml\.attach\(\{"language":"kinema"/);
  // Layers as chosen; of the things, only the one the script moves.
  assert.match(js, /"layers":\[\{"selector":"#hills","depth":"front"\}\],"things":\[\{"name":"part2","selector":"#sun"\}\]\}/);
  assert.deepEqual(JSON.parse(readFileSync(join(folder, "kinema", "camera.json"), "utf8")).things, [{ name: "part2", selector: "#sun" }]);
  assert.ok(js.length < 60_000, "the saved file stays small: no compiler, no 3D engine");
  assert.equal(await bundleRuntime(), await bundleRuntime());
  // A script that cannot work is not saved.
  const bad = await saveCamera(folder, { ...camera, script: script("cut to bottom\nfall to top") });
  assert.equal(bad.ok, false);
  assert.equal(readFileSync(join(folder, "kinema", "camera.kinema"), "utf8"), camera.script);
  removeCamera(folder);
  assert.equal(readFileSync(join(folder, "index.html"), "utf8"), page);
  assert.ok(existsSync(join(folder, "kinema", "camera.json")));
  assert.equal(withCamera("<p>no body tag</p>").includes("data-kinema"), true);
});

test("the studio serves the video without its saved camera, refuses paths outside it, and answers range requests", async () => {
  const folder = mkdtempSync(join(tmpdir(), "kinema-html-"));
  const ui = mkdtempSync(join(tmpdir(), "kinema-ui-"));
  writeFileSync(join(ui, "studio.html"), "<p>studio</p>");
  writeFileSync(join(folder, "index.html"), withCamera("<html><body><div data-composition-id=\"main\"></div></body></html>"));
  writeFileSync(join(folder, "clip.mp4"), Buffer.from("0123456789"));
  await assert.rejects(startStudio({ folder: ui, ui, port: 0 }), /No index.html/);
  const studio = await startStudio({ folder, ui, port: 0 });
  try {
    const get = (path: string, init?: RequestInit) => fetch(studio.url + path, init);
    assert.equal(await (await get("")).text(), "<p>studio</p>");
    assert.equal((await (await get("video/index.html")).text()).includes("data-kinema"), false);
    assert.equal((await (await get("api/project")).json()).inVideo, true);
    assert.equal((await get("video/..%2F..%2Fetc%2Fpasswd")).status, 404);
    assert.equal((await get("video/missing.png")).status, 404);
    const part = await get("video/clip.mp4", { headers: { range: "bytes=2-5" } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), "bytes 2-5/10");
    assert.equal(await part.text(), "2345");
    assert.match(await (await get("kinema-html.js")).text(), /KinemaHtml/);
    // A page from somewhere else may not change files.
    assert.equal((await get("api/remove", { method: "POST", headers: { origin: "http://evil.example" } })).status, 403);
    assert.equal(readFileSync(join(folder, "index.html"), "utf8").includes("data-kinema"), true);
    const saved = await (await get("api/save", { method: "POST", headers: { origin: new URL(studio.url).origin, "content-type": "application/json" }, body: JSON.stringify({ build: {}, spots: [], layers: [], script: script("hold for 1s") }) })).json();
    assert.equal(saved.ok, true);
  } finally { await studio.close(); }
});

test("Remotion: the camera is switched on by wrapping one composition's component, and taken out again", async () => {
  const { wrapComposition, unwrapCompositions, kindOf } = await import("../src/studio.js");
  const root = [
    'import { Composition } from "remotion";',
    'import { Intro, Outro } from "./videos";',
    "export const Root = () => (<>",
    '  <Composition id="Intro" component={Intro} durationInFrames={90} fps={30} width={1920} height={1080} />',
    '  <Composition',
    '    id="Outro"',
    "    component={Outro}",
    "    calculateMetadata={() => ({ durationInFrames: 60 })}",
    "    fps={30} width={1920} height={1080}",
    "  />",
    "</>);", "",
  ].join("\n");
  const once = wrapComposition(root, "Outro", "../kinema/KinemaCamera")!;
  assert.match(once, /^import \{ withKinemaCamera \} from "\.\.\/kinema\/KinemaCamera"; \/\/ kinema\n/);
  assert.match(once, /component=\{withKinemaCamera\(Outro\)\}/);
  assert.match(once, /component=\{Intro\}/, "other videos in the project are left alone");
  assert.equal(wrapComposition(once, "Outro", "../kinema/KinemaCamera"), once, "saving twice changes nothing");
  const both = wrapComposition(once, "Intro", "../kinema/KinemaCamera")!;
  assert.equal(both.match(/import \{ withKinemaCamera \}/g)!.length, 1);
  assert.equal(unwrapCompositions(both), root);
  // When it cannot be sure, it changes nothing.
  assert.equal(wrapComposition(root, "Missing", "x"), null);
  assert.equal(wrapComposition(root.replace("component={Outro}", "lazyComponent={() => import('./o')}"), "Outro", "x"), null);
  assert.equal(wrapComposition(root.replace('id="Intro"', 'id="Outro"'), "Outro", "x"), null, "two videos with one name");

  const folder = mkdtempSync(join(tmpdir(), "kinema-kind-"));
  assert.equal(kindOf(folder), null);
  writeFileSync(join(folder, "package.json"), JSON.stringify({ dependencies: { remotion: "^4.0.0" } }));
  assert.equal(kindOf(folder), "remotion");
  writeFileSync(join(folder, "index.html"), "<html></html>");
  assert.equal(kindOf(folder), "html");
});

test("3D scenes: the studio opens a scene file, never changes it, and saves a copy with the camera in it", async () => {
  const { demoScene } = await import("../../gltf/test/fixture.js");
  const { readScene, writeScene } = await import("@kinema/adapter-gltf");
  const { kindOf, sceneFiles } = await import("../src/studio.js");
  const folder = mkdtempSync(join(tmpdir(), "kinema-scene-"));
  const ui = mkdtempSync(join(tmpdir(), "kinema-ui-"));
  writeFileSync(join(ui, "scene.html"), "<p>scene studio</p>");
  const file = join(folder, "room.glb");
  const original = Buffer.from(writeScene(demoScene()));
  writeFileSync(file, original);
  writeFileSync(join(folder, "notes.txt"), "not a scene");
  assert.equal(kindOf(file), "scene");
  assert.equal(kindOf(join(folder, "notes.txt")), null);
  await assert.rejects(startStudio({ folder: join(folder, "notes.txt"), ui, port: 0 }), /\.glb or \.gltf/);

  const studio = await startStudio({ folder: file, ui, port: 0 });
  try {
    const get = (path: string, init?: RequestInit) => fetch(studio.url + path, init);
    const post = (body: unknown) => get("api/save", { method: "POST", headers: { origin: new URL(studio.url).origin, "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal(await (await get("")).text(), "<p>scene studio</p>");
    assert.deepEqual(await (await get("api/project")).json(), { name: "room.glb", kind: "scene", saved: null, copy: "room.with-camera.glb" });
    assert.equal((await get("video/room.glb")).headers.get("content-type"), "model/gltf-binary");
    const text = "scene \"s\"\nanchor a at 0 1 8\nanchor b at 0 1 0\nanchor lampHome at 0.6 1.1 0.2\nanchor shelf at 0.6 3 0.2\nobject lamp at lampHome\ncamera at a\ncamera look at b\npush in medium for 2s\nmeanwhile move lamp to shelf medium\n";
    const bad = await (await post({ build: {}, spots: [], script: "fly to nowhere", scale: 1, things: {} })).json();
    assert.equal(bad.ok, false);
    assert.equal(existsSync(sceneFiles(file).copy), false);
    // "robot" is offered but not used by the script: it needs no node, so a wrong one does no harm.
    const saved = await (await post({ build: { steps: [] }, spots: [], script: text, scale: 1, things: { lamp: 2, robot: 99 }, aspectRatio: 16 / 9 })).json();
    assert.deepEqual(saved, { ok: true, files: ["kinema/room.kinema", "kinema/room.json", "room.with-camera.glb"], switchedOn: true });
    assert.deepEqual(readFileSync(file), original);
    const copy = readScene(readFileSync(sceneFiles(file).copy));
    assert.equal(copy.json.animations[0].name, "Kinema");
    assert.equal(copy.json.nodes.at(-1).name, "KinemaCamera");
    assert.equal(copy.json.animations[0].channels.some((c: any) => c.target.node === 2 && c.target.path === "translation"), true);
    assert.equal((await (await get("api/project")).json()).saved.scale, 1);
    assert.equal((await get("api/remove", { method: "POST", headers: { origin: new URL(studio.url).origin } })).status, 404);
  } finally { await studio.close(); }
  // The saved copy is not something to open again.
  await assert.rejects(startStudio({ folder: sceneFiles(file).copy, ui, port: 0 }), /Open the original/);
});

test("cutout worlds: a folder with drawings opens, saves a page that renders, and keeps what is yours", async () => {
  const { kindOf } = await import("../src/studio.js");
  const folder = mkdtempSync(join(tmpdir(), "kinema-cutout-")), ui = mkdtempSync(join(tmpdir(), "kinema-ui-"));
  writeFileSync(join(ui, "cutout.html"), "<p>cutout studio</p>");
  mkdirSync(join(folder, "art"));
  assert.equal(kindOf(folder), null);
  writeFileSync(join(folder, "art", "tree.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"/>');
  assert.equal(kindOf(folder), "cutout");

  const studio = await startStudio({ folder, ui, port: 0 });
  try {
    const post = async (path: string, body: unknown) => (await fetch(studio.url + path, { method: "POST", headers: { origin: new URL(studio.url).origin, "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const project = async () => (await fetch(studio.url + "api/project")).json();
    assert.equal(await (await fetch(studio.url)).text(), "<p>cutout studio</p>");
    const first = await project();
    assert.deepEqual([first.kind, first.files, first.problems, first.saved, first.world.pieces], ["cutout", ["tree.svg"], [], null, []]);

    // A new drawing is put in the folder, and never over one that is there.
    const data = Buffer.from("<svg/>").toString("base64");
    assert.equal((await post("api/art", { name: "my cat.svg", data })).ok, true);
    assert.match((await post("api/art", { name: "tree.svg", data })).message, /already is a drawing/);
    for (const name of ["../world.svg", "a/b.svg", "run.js", ".svg"]) assert.equal((await post("api/art", { name, data })).ok, false, name);
    assert.deepEqual((await project()).files, ["my cat.svg", "tree.svg"]);

    const world = { ...first.world, width: 1080, height: 1920, pieces: [{ id: "tree1", label: "the tree", drawing: "tree", at: [0, 0, 0], height: 2, turn: 0, stands: "turns" }] };
    const text = 'scene "s"\nanchor a at 0 1 8\nanchor b at 0 1 0\ncamera at a\ncamera look at b\norbit around b by 360 degrees for 4s\n';
    assert.match((await post("api/save", { world: { ...world, pieces: [{ ...world.pieces[0], drawing: "gone" }] }, build: {}, spots: [], script: text })).message, /no drawing called gone/);
    assert.equal((await post("api/save", { world, build: {}, spots: [], script: "nonsense" })).ok, false);
    assert.equal(existsSync(join(folder, "index.html")), false);
    const saved = await post("api/save", { world, build: { steps: [] }, spots: [], script: text });
    assert.deepEqual(saved.files, ["world.json", "kinema/camera.kinema", "kinema/camera.json", "kinema/cutout.js", "index.html"]);
    const index = join(folder, "index.html"), page = readFileSync(index, "utf8");
    assert.match(page, /data-width="1080" data-height="1920" data-duration="4" style="width:1080px;height:1920px"/);
    const script = readFileSync(join(folder, "kinema", "cutout.js"), "utf8");
    assert.match(script, /tree\.svg":"data:image\/svg\+xml;base64,/);
    assert.doesNotMatch(script, /my cat/);

    // A title someone added to the page is still there after the next save.
    writeFileSync(index, page.replace("  </div>", "    <h1>My island</h1>\n  </div>"));
    await post("api/save", { world, build: { steps: [] }, spots: [], script: text.replace("4s", "6s") });
    assert.match(readFileSync(index, "utf8"), /data-duration="6"[^]*<h1>My island<\/h1>/);
    assert.deepEqual((await project()).world, world);

    // A page that Kinema did not make is never written over.
    writeFileSync(index, "<html>mine</html>");
    assert.match((await post("api/save", { world, build: {}, spots: [], script: text })).message, /does not write over it/);
    assert.equal(readFileSync(index, "utf8"), "<html>mine</html>");
  } finally { await studio.close(); }
});
