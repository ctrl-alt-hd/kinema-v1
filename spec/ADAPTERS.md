# Kinema adapter protocol

An **adapter** makes Kinema scripts play in one engine or file format. This document says what an adapter
receives, what it must do with it, and how it is checked. It accompanies [SPEC.md](SPEC.md) §12.

Kinema is not tied to an engine. A compiled script is a function from time to state: the camera, and
each object, light and sound. An adapter is whatever carries that state into a renderer.

There are two ways in. An adapter picks one.

| | Level 1: baked | Level 2: native |
|---|---|---|
| Input | baked tracks (`kinema bake`) | the IR (`kinema compile`) |
| The adapter computes | nothing: it applies rows | every value, from the IR's moves and actions |
| Seeking | between rows, by blending | exact at any time |
| Suited to | timelines, exporters, engines that do not run JavaScript | interactive runtimes |
| In this repository | Blender, glTF, Bloodshot; Unity, Unreal and After Effects skeletons | `@kinema/runtime`, and on it Three.js and Remotion; Python; C++ |

Both levels have the same duties (§3) and take the same check (§5).

**Anything that runs JavaScript does not need to implement either level.** `@kinema/runtime` is a level 2
implementation with no rendering dependency. `createTimeline(script).sampleAt(t)` or
`.sampleFrame(frame, fps)` returns the state as plain numbers, and `createPlayback` adds a playhead for
real-time use. An adapter for a JavaScript renderer is then one function that writes a sample to that
renderer; the Three.js and Remotion adapters here are that and little more.

## 1. Coordinates and units

Kinema is right-handed with +Y up. Lengths are meters, angles degrees, times seconds. With no look-at
target the camera faces −Z. A positive rotation about the vertical axis is counter-clockwise seen from
above. Field of view is vertical. Light levels and sound volumes are percentages: 100 is the value the
subject had when the adapter bound it.

An adapter converts at its boundary and nowhere else. Conversions used here:

| Engine | A Kinema point (x, y, z) becomes | Rotation +a° becomes |
|---|---|---|
| Three.js, glTF | (x, y, z) | +a° about +Y |
| Blender | (x, −z, y) | +a° about +Z |
| Unity | (x, y, −z) | −a° about +Y |
| Unreal | (−z, x, y) × 100 | −a° of yaw |

## 2. Baked tracks

`kinema bake <file> --fps <n>` writes one JSON document, described by
[baked.schema.json](baked.schema.json). In outline:

```json
{
  "format": "kinema-baked", "version": "1.0.0", "fps": 30, "duration": 21,
  "scenes": [{
    "name": "arrival", "start": 0, "end": 13, "transition": { "type": "cut", "duration": 0 },
    "times": [0, 0.033333, 0.066667],
    "camera":  { "position": [[0, 1.7, 10]], "target": [[0, 1, 0]], "fov": [45] },
    "objects": { "door": { "position": [[0, 1.5, 6]], "rotation": [0], "visible": [true] } },
    "lights":  { "key":  { "level": [20] } },
    "sounds":  { "theme": { "volume": [80], "plays": [{ "start": 6, "end": null }] } }
  }],
  "events": [{ "type": "cue", "name": "lights_up", "scene": "arrival", "time": 6 }]
}
```

- **Rows.** `times` lists each row's time in seconds from the start of its scene. Every track in the scene
  has one entry per row. The rows are the scene's first instant, every frame of the file's grid (whole
  multiples of 1/fps, in file time) that falls inside the scene, and the scene's last instant.
- **Scenes** play in order; a scene owns the file times from `start` up to, but not including, `end`. The
  last scene also owns the final instant. The last row of a scene that another follows is there only for
  blending towards the scene change; it is never shown.
- **Camera.** `position` and `target` are points; the camera looks from one to the other. `up` is what is
  up in the picture, a direction for every row, and is there only in a scene with a `loop`; everywhere else
  +Y is up. An adapter that ignores it shows a loop the wrong way up past the top.
- **Objects.** `position` is `null` where the script has not placed the object: leave it where the world
  has it. `rotation` is the turn about the vertical axis added to the object's own orientation.
  `visible` is a step: a row's value holds until the next row.
- **Sounds.** `plays` lists when the sound runs, in scene time; `end: null` means until the scene ends.
- **Events** are in source order, with times in file time. Events that share a time act in that order.
- Between two rows an adapter blends linearly, except `visible`.

## 3. What an adapter must do

1. **Bind by name.** Resolve each declared object, light and sound to something in the world, once, and
   remember the state it was found in. Report every name it cannot resolve; keep playing the rest.
2. **Write only what the script declares:** the camera, and the bound subjects. Create nothing.
3. **Scope subjects to scenes.** While a scene plays, a bound subject that scene does not declare is in
   the state it was found in.
4. **Sample as a function of time.** The state at a time depends on that time alone, not on how playback
   got there. Seeking backwards gives the same picture as playing forwards.
5. **Play, pause, seek, loop,** and report the end. An adapter that only writes a timeline or a file
   (Blender, glTF, After Effects) leaves these to its host.
6. **Cues.** Report each cue once as playback passes it. A timeline adapter writes a marker instead.
7. **Gates.** Stop at a `wait` until its event is signalled; seeking does not stop at gates. A timeline
   adapter cannot stop, and writes a marker instead.
8. **Sound follows playback:** it runs only while the script is playing, and after a seek resumes at the
   matching offset.
9. **Give everything back.** When the adapter is removed, subjects return to the state they were found in.
10. **Say what is left out.** An adapter may leave out whole kinds of subject, fades, or gates. It must
    list what it leaves out in its documentation and must not fail on scripts that use them.

## 4. Fades

A `fade` transition overlays the start of its scene: over the first `duration` seconds the picture goes
from the previous scene's last frame to the new scene. How it is drawn is the adapter's choice. An adapter
that does not draw fades changes scene with a cut and says so.

## 5. Checking an adapter

`conformance/baked/` holds reference tracks at 10 fps. An adapter passes the runtime
check when, for every row, the state it shows matches the reference within the tolerances in
[conformance/README.md](../conformance/README.md). The adapter, or a small harness around it, writes
what it shows in the baked-tracks form; `conformance/certify.ts runtime` compares.

A level 1 adapter is given the reference tracks as its input. A level 2 adapter is given the IR of the
same scripts, so the check also covers its own arithmetic.

## 6. Status of the adapters in this repository

| Adapter | Level | Status |
|---|---|---|
| `packages/runtime` | 2 | Reference runtime, engine-neutral. Passes the runtime check. |
| `packages/runtime-three` | 2 | The reference runtime applied to a Three.js scene. |
| `adapters/remotion` | 2 | The reference runtime at Remotion's current frame, for DOM, canvas or React Three Fiber. Checked against real Remotion renders. |
| `packages/runtime-python` | 2 | One Python file, standard library only. Passes the runtime check. Not yet used in a real project. |
| `packages/runtime-cpp` | 2 | One C++17 header, standard library only. Passes the runtime check (GCC, Clang). Not yet used in a real engine. |
| `packages/runtime-blender` | 1 | Passes the runtime check in Blender 5.3.1, without sounds. Fades and gates become markers. |
| `adapters/gltf` | 1 | Exporter. Passes the Khronos glTF validator; camera checked against Three.js. Not put through the runtime check: nothing here plays the file back. |
| `adapters/bloodshot` | 1 | A film for Bloodshot, written in Blood. Passes the runtime check in Bloodshot 0.1.0, and places a model's parts where Three.js does. Fades are cuts; waits become markers. |
| `adapters/unity` | 1 | Skeleton. Not compiled or run. |
| `adapters/unreal` | 1 | Skeleton. Not compiled or run. |
| `adapters/after-effects` | 1 | Skeleton. Not run. |
