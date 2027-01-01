// Kinema studio for a 3D scene: a .glb or .gltf file on the right, seen through the Kinema camera,
// and the builder on the left. Save writes a copy of the scene with the camera in it.
// Served by `kinema studio <file>` (adapters/html/src/studio.ts).

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { compile } from "@kinema/compiler";
import { bake } from "@kinema/runtime";
import type { Baked } from "@kinema/runtime";
import { createSampler } from "@kinema/runtime-three";
import type { Sampler } from "@kinema/runtime-three";
import { faceTravel, movables, ownAnimation, thingPose } from "@kinema/adapter-gltf";
import type { Facing, OwnMotion, Pose } from "@kinema/adapter-gltf";
import { emptyBuild } from "./builder.js";
import type { Build, Place, Thing, World } from "./builder.js";
import { mountBuilder } from "./builder-ui.js";
import { createTransport } from "./transport.js";
import { sceneScale, scenePlaces } from "./scene-world.js";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const say = (id: string, text: string) => { $(id).textContent = text; };
const ASPECT = 16 / 9;
/** Every camera move, and the moves of things that a scene file can carry. Showing and hiding, lights and sound cannot be saved into one. */
const SCENE_MOVES = ["push in", "pull out", "orbit", "loop", "pan", "tilt", "zoom", "fly to", "rise to", "descend to", "fall to", "slide", "shake", "cut",
  "move", "drop", "bounce", "wobble", "spin", "grow", "shrink", "hold"];

interface Saved { build: Build; spots: Place[]; scale: number; motion?: OwnMotion; facing?: Facing }

async function start(): Promise<void> {
  const project: { name: string; saved: Saved | null; copy: string } = await (await fetch("/api/project")).json();
  say("project", `Your scene: ${project.name}`);
  const gltf = await new GLTFLoader().loadAsync(`/video/${encodeURIComponent(project.name)}`);
  const json = gltf.parser.json as { scene?: number; scenes?: { nodes?: number[] }[]; nodes?: { name?: string; translation?: number[]; rotation?: number[]; scale?: number[] }[] };

  const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>("view"), antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x14161c);
  scene.add(gltf.scene);
  let lit = false;
  gltf.scene.traverse(o => { if ((o as THREE.Light).isLight) lit = true; });
  if (!lit) {
    scene.add(new THREE.HemisphereLight(0xffffff, 0x555560, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(3, 6, 4);
    scene.add(sun);
    $("lit").hidden = false;
  }

  // ---- the scene's world, as the builder sees it: in Kinema meters ------------
  gltf.scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  if (box.isEmpty()) { say("hint", "This file has nothing in it to look at."); return; }
  const size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
  const scale = project.saved?.scale ?? sceneScale(size.length() / 2);
  const meters = (v: THREE.Vector3): [number, number, number] => [v.x, v.y, v.z].map(n => Math.round(n * scale * 1000) / 1000) as [number, number, number];
  const places: Place[] = scenePlaces(meters(box.min), meters(box.max));

  // Things Kinema can move: the scene's top-level parts, and characters with their skeleton.
  const things: Thing[] = [], nodes: Record<string, number> = {}, walkers = new Set<string>();
  const parts = new Map<string, { object: THREE.Object3D; rest: Pose }>();
  for (const { node, name: given, rest, held, character } of movables(gltf.parser.json)) {
    const objects: THREE.Object3D[] = await Promise.all((held ?? [node]).map(n => gltf.parser.getDependency("node", n)));
    const bounds = new THREE.Box3();
    for (const o of objects) bounds.expandByObject(o);
    if (objects.some(o => o.parent !== gltf.scene) || bounds.isEmpty() || things.length >= 24) continue;
    let object = objects[0];
    if (held) {
      // As in the saved copy: one node that moves, and one that keeps everything in its place under it.
      object = new THREE.Group();
      const back = new THREE.Group();
      object.position.fromArray(rest.translation);
      back.position.copy(object.position).negate();
      gltf.scene.add(object.add(back.add(...objects)));
      object.updateMatrixWorld(true);
    }
    const id = `thing${node}`, name = given ?? `part ${things.length + 1}`;
    things.push({ id, label: name, home: `home${node}` });
    places.push({ id: `at${node}`, label: `${name} (its middle)`, at: meters(bounds.getCenter(new THREE.Vector3())) },
      { id: `home${node}`, label: `where ${name} stands`, at: meters(object.position) });
    nodes[id] = node;
    if (character) walkers.add(id);
    parts.set(id, { object, rest });
  }
  const spots: Place[] = project.saved?.spots ?? [];
  places.push(...spots);
  // A character walks on the floor; the middle of the scene is up in the air.
  const characters = gltf.parser.json.skins?.length > 0;
  const world: World = {
    places, things, lights: [], sounds: [],
    moves: SCENE_MOVES.filter(m => things.length > 0 || !["move", "drop", "bounce", "wobble", "spin", "grow", "shrink"].includes(m)),
    start: { cameraAt: "front", lookAt: "middle" },
    defaults: { "fly to": { place: "rightside" }, cut: { place: "leftside" }, "rise to": { place: "top" }, "descend to": { place: "lowfront" }, "fall to": { place: "lowfront" },
      orbit: { place: "middle" }, move: { place: characters ? "floorfront" : "middle" }, drop: { place: "floor" }, grow: { percent: 200 }, shrink: { percent: 50 } },
  };

  // ---- drawing one moment --------------------------------------------------------
  const camera = new THREE.PerspectiveCamera(50, ASPECT, 0.05 / scale, 100000 / scale);
  const mixer = new THREE.AnimationMixer(gltf.scene);
  // The scene's own animations, as the saved copy plays them: once or over and over, and the first one
  // counts where two of them move the same part. A walk repeats unless told otherwise.
  const motion: OwnMotion = project.saved?.motion ?? { play: "all", repeat: characters };
  let actions: THREE.AnimationAction[] = [], ownLength = 0;
  function useMotion(): void {
    mixer.stopAllAction();
    const taken = new Set<string>();
    ownLength = ownAnimation(gltf.parser.json, motion).length;
    actions = gltf.animations.flatMap((clip, i) => {
      if (motion.play !== "all" && motion.play !== i) return [];
      const action = mixer.clipAction(new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter(t => !taken.has(t.name) && taken.add(t.name))));
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      return [action.play()];
    });
  }
  useMotion();
  // Characters turn to face the way they go, unless told otherwise. A scene saved before this existed stays as it was.
  const facing: Facing = project.saved ? project.saved.facing ?? {} : Object.fromEntries([...walkers].map(id => [id, 0]));
  let rows: Baked | null = null, turns: Record<string, number[]> = {};
  function useFacing(): void {
    if (!rows) return;
    const [plain] = rows.scenes, [turned] = faceTravel(rows, facing).scenes;
    turns = Object.fromEntries(Object.keys(plain.objects).map(id => [id, turned.objects[id].rotation.map((r, i) => r - plain.objects[id].rotation[i])]));
  }
  /** The degrees a thing is turned to face the way it goes, between the two nearest rows, as the saved copy plays it. */
  function turnOf(id: string, now: number): number {
    const turn = turns[id], times = rows?.scenes[0].times;
    if (!turn || !times) return 0;
    const after = times.findIndex(t => t > now);
    if (after <= 0) return turn[after < 0 ? turn.length - 1 : 0];
    return turn[after - 1] + (turn[after] - turn[after - 1]) * (now - times[after - 1]) / (times[after] - times[after - 1]);
  }
  let sampler: Sampler | null = null, cameraLength = 0;
  const still = { position: null, rotation: 0, scale: 100 };
  const clock = createTransport(Math.max(10, ownLength), now => {
    // An action that has finished is paused, and would stay so when the slider goes back.
    for (const action of actions) action.paused = false;
    mixer.setTime(motion.repeat && ownLength > 0 ? now % ownLength : Math.min(now, ownLength));
    if (sampler) {
      const s = sampler.sampleAt(Math.min(now, cameraLength));
      camera.position.set(s.camera.position[0] / scale, s.camera.position[1] / scale, s.camera.position[2] / scale);
      camera.up.set(...s.camera.up);
      camera.lookAt(s.camera.target[0] / scale, s.camera.target[1] / scale, s.camera.target[2] / scale);
      camera.fov = s.camera.fov;
      camera.updateProjectionMatrix();
      for (const [id, part] of parts) {
        const at = s.objects[id] ?? still;
        const pose = thingPose(part.rest, { ...at, rotation: at.rotation + turnOf(id, Math.min(now, cameraLength)) }, scale);
        part.object.position.fromArray(pose.translation);
        part.object.quaternion.fromArray(pose.rotation);
        part.object.scale.fromArray(pose.scale);
      }
    }
    renderer.render(scene, camera);
  });
  const fit = () => { renderer.setSize($("viewport").clientWidth, $("viewport").clientHeight, false); clock.show(clock.now); };
  new ResizeObserver(fit).observe($("viewport"));

  // ---- which way things face: asked only for things that go somewhere ------------------
  let offered = "";
  function offerFacing(): void {
    const going = things.filter(t => rows?.scenes[0].objects[t.id]?.position.some((p, _, all) => p && all[0] && Math.hypot(p[0] - all[0][0], p[2] - all[0][2]) > 0.01));
    $("facing").hidden = going.length === 0;
    if (going.map(t => t.id).join() === offered) return;
    offered = going.map(t => t.id).join();
    $("faces").replaceChildren(...going.map(t => {
      const row = document.createElement("div"), label = document.createElement("label"), box = document.createElement("input"), turn = document.createElement("button");
      row.className = "b-bar";
      box.type = "checkbox";
      box.checked = t.id in facing;
      label.className = "b-together";
      label.append(box, ` ${t.label} turns to face the way it goes`);
      turn.type = "button";
      turn.textContent = "Wrong side first? Turn it";
      turn.setAttribute("aria-label", `${t.label} goes with the wrong side first: turn it a quarter`);
      turn.hidden = !box.checked;
      const changed = () => { useFacing(); clock.play(0); say("saved", ""); };
      box.addEventListener("change", () => {
        if (box.checked) facing[t.id] = 0; else delete facing[t.id];
        turn.hidden = !box.checked;
        changed();
      });
      turn.addEventListener("click", () => { facing[t.id] = (facing[t.id] + 90) % 360; changed(); });
      row.append(label, turn);
      return row;
    }));
  }

  // ---- the builder -----------------------------------------------------------------
  function useScript(script: string, playFrom: number | null): void {
    $<HTMLTextAreaElement>("source").value = script;
    const result = compile(script);
    if (!result.ok) return;
    cameraLength = result.ir!.duration;
    sampler = createSampler(result.ir!);
    rows = bake(result.ir!);
    useFacing();
    offerFacing();
    clock.setLength(Math.max(10, ownLength, Math.ceil(cameraLength)));
    if (playFrom !== null) clock.play(playFrom); else clock.show(clock.now);
    say("saved", "");
  }
  const builder = mountBuilder($("builder"), { show: useScript }, world, project.saved?.build ?? emptyBuild(world));
  useScript(builder.script(), null);
  for (const h of $("builder").querySelectorAll("h2")) if (h.textContent?.startsWith("1.")) h.textContent = "1. Where the camera starts in your scene";

  // Pick a spot by clicking on the scene: the place that was hit, and a place near it for the camera.
  const picker = $("picker");
  $("pick").addEventListener("click", () => { picker.hidden = false; say("hint", "Now click the part of your scene that the camera should go close to."); });
  picker.addEventListener("click", e => {
    const rect = picker.getBoundingClientRect();
    picker.hidden = true;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.clientX - rect.left) / rect.width * 2 - 1, -((e.clientY - rect.top) / rect.height * 2 - 1)), camera);
    const [hit] = ray.intersectObject(gltf.scene, true);
    if (!hit) { say("hint", "There is nothing of your scene at that point. Press the button and try again on a part of it."); return; }
    const n = spots.length / 2 + 1;
    // The camera stops a short way back from the spot, on the line it was seen along.
    const back = hit.point.clone().add(camera.position.clone().sub(hit.point).setLength(Math.min(hit.distance * 0.5, 1.5 / scale)));
    const made: Place[] = [{ id: `spot${n}`, label: `spot ${n} (you picked it)`, at: meters(hit.point) }, { id: `near${n}`, label: `close to spot ${n}`, at: meters(back) }];
    spots.push(...made); world.places.push(...made);
    builder.redraw();
    builder.add("fly to", { place: made[1].id });
    say("hint", `Added spot ${n}, and a step that takes the camera close to it. You can also make the camera look at spot ${n}, or go around it.`);
  });
  $("until").addEventListener("click", () => {
    const gap = Math.round((clock.now - cameraLength) * 10) / 10;
    if (gap < 0.1) { say("hint", "The camera is already busy at this moment. Move the slider further along first."); return; }
    builder.add("hold", { seconds: gap });
    say("hint", `Added a wait of ${gap} seconds, so the next move starts at this moment.`);
  });

  const clips = gltf.animations, chooser = $<HTMLSelectElement>("clip"), again = $<HTMLInputElement>("again");
  if (clips.length > 0) {
    $("motion").hidden = false;
    const label = (i: number) => clips[i].name.trim() && !/^animation_\d+$/.test(clips[i].name) ? clips[i].name : `movement ${i + 1}`;
    // Everything at once only makes sense when the movements are of different parts.
    const apart = new Set(clips.flatMap(c => c.tracks.map(t => t.name))).size === clips.reduce((n, c) => n + c.tracks.length, 0);
    if (!apart && motion.play === "all") { motion.play = 0; useMotion(); }
    if (clips.length > 1 && apart) chooser.add(new Option("everything at once", "all"));
    clips.forEach((_, i) => chooser.add(new Option(label(i), String(i))));
    chooser.add(new Option("nothing, stand still", "none"));
    if (clips.length === 1 && motion.play === "all") motion.play = 0;
    chooser.value = String(motion.play);
    again.checked = motion.repeat;
    const changed = () => {
      motion.play = chooser.value === "all" || chooser.value === "none" ? chooser.value : Number(chooser.value);
      motion.repeat = again.checked;
      useMotion();
      clock.setLength(Math.max(10, ownLength, Math.ceil(cameraLength)));
      clock.play(0);
      say("saved", "");
    };
    chooser.addEventListener("change", changed);
    again.addEventListener("change", changed);
  }

  // ---- save ---------------------------------------------------------------------------
  $("save").addEventListener("click", async () => {
    const result = await (await fetch("/api/save", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ build: builder.build(), spots, script: builder.script(), scale, things: nodes, aspectRatio: ASPECT, motion, facing }) })).json();
    say("saved", result.ok
      ? `Saved. The copy with the camera in it is ${project.copy}, next to your file. Open that copy in Blender (File, Import, glTF) or load it in your Three.js code. The camera is called KinemaCamera, and the animation called Kinema plays what you see here.`
      : result.message ? `Not saved. ${result.message}` : "Not saved yet. One of the steps cannot work. Look for the message on that step.");
  });

  Object.assign(window, { studio: { get time() { return clock.now; }, show: clock.show, play: clock.play, pause: clock.pause, builder, camera, scale } });
}

start().catch(error => say("hint", `Something went wrong opening the scene: ${error instanceof Error ? error.message : error}`));
