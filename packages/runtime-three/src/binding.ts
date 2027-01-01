// Attaches a Kinema script to a Three.js world: finds the declared objects,
// lights and sounds by name, and writes a sampled state to them and to the
// camera. It keeps no time. KinemaPlayer drives it from a clock; a
// frame-driven renderer (Remotion with React Three Fiber, for one) calls
// apply() with the sample for its current frame.

import type { IR } from "@kinema/compiler";
import { createTimeline } from "@kinema/runtime";
import type { AnchorMap, ApplyState, Sample, Timeline } from "@kinema/runtime";

/** The parts of a THREE.PerspectiveCamera the player uses. */
export interface CameraLike {
  position: { set(x: number, y: number, z: number): unknown };
  up: { set(x: number, y: number, z: number): unknown };
  lookAt(x: number, y: number, z: number): void;
  fov: number;
  updateProjectionMatrix(): void;
}
/** The parts of a THREE.Object3D the player uses. */
export interface ObjectLike {
  position: { x: number; y: number; z: number; set(x: number, y: number, z: number): unknown };
  rotation: { y: number };
  /** Absent on a stand-in that cannot change size; "grow" and "shrink" then have no effect on it. */
  scale?: { x: number; y: number; z: number; set(x: number, y: number, z: number): unknown };
  visible: boolean;
}
/** The part of a THREE.Light the player uses. */
export interface LightLike { intensity: number }
/** The parts of a THREE.Audio the player uses. `offset` (seconds) is set before play() when present. */
export interface SoundLike {
  play(): unknown;
  stop(): unknown;
  setVolume(value: number): unknown;
  offset?: number;
}

export interface World {
  camera: CameraLike;
  /** Used to find subjects by name when they are not listed below. */
  scene?: { getObjectByName?(name: string): unknown };
  objects?: Record<string, ObjectLike>;
  lights?: Record<string, LightLike>;
  sounds?: Record<string, SoundLike>;
}

export interface AttachOptions {
  anchors?: AnchorMap;
  /** Throw when the world lacks a declared object, light or sound, instead of listing it in `unbound`. */
  strict?: boolean;
}

export interface Attachment {
  /** The script's timeline, with objects that have no stated position starting where the world has them. */
  readonly timeline: Timeline;
  /** Declared subjects the world does not have, e.g. "light key". */
  readonly unbound: readonly string[];
  /** Writes a sample to the camera and the bound subjects. Sounds run only while `state.playing`. */
  apply(sample: Sample, state?: ApplyState): void;
  /** Stops sounds and puts subjects back as they were found. The camera is left where it is. */
  restore(): void;
}

const isObject = (o: any): o is ObjectLike => !!o && typeof o.position?.set === "function" && typeof o.rotation?.y === "number";
const isLight = (o: any): o is LightLike => !!o && typeof o.intensity === "number";
const isSound = (o: any): o is SoundLike => !!o && typeof o.play === "function" && typeof o.stop === "function" && typeof o.setVolume === "function";
const RAD = Math.PI / 180;

export function attachToThree(script: string | IR, world: World, options: AttachOptions = {}): Attachment {
  if (!world?.camera) throw new Error("Kinema: needs world.camera.");
  const ir = createTimeline(script).ir;

  // ---- Binding: find every declared subject once, and remember how it was found.
  const names = createTimeline(ir).subjects;
  const unbound: string[] = [];
  function bind<T>(kind: "object" | "light" | "sound", list: string[], given: Record<string, T> | undefined, ok: (o: any) => o is T) {
    const found = new Map<string, T>();
    for (const name of list) {
      const candidate = given?.[name] ?? world.scene?.getObjectByName?.(name);
      if (ok(candidate)) found.set(name, candidate);
      else unbound.push(`${kind} ${name}`);
    }
    return found;
  }
  const objects = bind("object", names.objects, world.objects, isObject);
  const lights = bind("light", names.lights, world.lights, isLight);
  const sounds = bind("sound", names.sounds, world.sounds, isSound);
  if (options.strict && unbound.length) throw new Error(`Kinema: the world has no ${unbound.join(", ")}.`);

  const objectBase = new Map([...objects].map(([name, o]) => [name, {
    position: [o.position.x, o.position.y, o.position.z] as [number, number, number], rotation: o.rotation.y, visible: o.visible,
    scale: o.scale ? [o.scale.x, o.scale.y, o.scale.z] as [number, number, number] : null,
  }]));
  const lightBase = new Map([...lights].map(([name, l]) => [name, l.intensity]));

  const timeline = createTimeline(ir, {
    anchors: options.anchors,
    objectPositions: Object.fromEntries([...objectBase].map(([name, b]) => [name, b.position])),
  });
  const camera = world.camera;
  // The play a sound is currently running from: scene and scene time of its "play".
  const running = new Map<string, string>();

  function apply(s: Sample, state: ApplyState = { playing: false, jumped: true }): void {
    camera.position.set(s.camera.position[0], s.camera.position[1], s.camera.position[2]);
    camera.up.set(s.camera.up[0], s.camera.up[1], s.camera.up[2]);
    camera.lookAt(s.camera.target[0], s.camera.target[1], s.camera.target[2]);
    if (camera.fov !== s.camera.fov) {
      camera.fov = s.camera.fov;
      camera.updateProjectionMatrix();
    }
    for (const [name, o] of objects) {
      const base = objectBase.get(name)!;
      const want = s.objects[name];
      // A subject the current scene does not declare goes back to how it was found.
      const p = want?.position ?? base.position;
      o.position.set(p[0], p[1], p[2]);
      o.rotation.y = base.rotation + (want ? want.rotation * RAD : 0);
      if (o.scale && base.scale) {
        const k = want ? want.scale / 100 : 1;
        o.scale.set(base.scale[0] * k, base.scale[1] * k, base.scale[2] * k);
      }
      o.visible = want ? want.visible : base.visible;
    }
    for (const [name, l] of lights) {
      const want = s.lights[name];
      l.intensity = lightBase.get(name)! * (want ? want.level / 100 : 1);
    }
    for (const [name, sound] of sounds) {
      const want = s.sounds[name];
      if (want) sound.setVolume(want.volume / 100);
      // Sound runs in real time, so it only plays while the player does.
      const key = want?.playing && state.playing ? `${s.sceneIndex}:${want.startedAt}` : null;
      const was = running.get(name) ?? null;
      if (key === was && !(state.jumped && key !== null)) continue;
      if (was !== null) sound.stop();
      if (key !== null) {
        if ("offset" in sound) sound.offset = Math.max(0, s.sceneTime - want!.startedAt!);
        sound.play();
        running.set(name, key);
      } else running.delete(name);
    }
  }

  return {
    timeline,
    unbound,
    apply,
    restore() {
      // The camera stays where it is, but a loop that was under way must not leave it with another idea of up.
      camera.up.set(0, 1, 0);
      for (const [name, sound] of sounds) if (running.has(name)) sound.stop();
      running.clear();
      for (const [name, o] of objects) {
        const base = objectBase.get(name)!;
        o.position.set(base.position[0], base.position[1], base.position[2]);
        o.rotation.y = base.rotation;
        if (o.scale && base.scale) o.scale.set(base.scale[0], base.scale[1], base.scale[2]);
        o.visible = base.visible;
      }
      for (const [name, l] of lights) l.intensity = lightBase.get(name)!;
    },
  };
}
