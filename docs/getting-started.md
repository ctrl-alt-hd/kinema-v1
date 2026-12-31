# Getting started

## 1. Install

Kinema v0.1 runs from a checkout of the repository. You need Node.js 20 or newer.

```bash
git clone <this repository> kinema && cd kinema
npm install
```

## 2. Write a script

Save this as `first.kinema`:

```kinema
scene "first"

anchor door at 0 1.6 8
anchor statue at 0 1.6 0

camera at door
camera look at statue

orbit around statue slowly for 6s
push in fast for 2s
hold for 1s
```

A script names places (**anchors**), puts the camera at one, aims it at another, and then lists moves in
order. You never write angles, coordinates or timestamps in a move.

## 3. Check it

```bash
npx kinema validate first.kinema --verbose
```

If something is wrong you get a line like:

```
first.kinema:8:1: error K001: Unknown anchor "statu".
   → Declare "anchor statu at <x> <y> <z>" or use a declared anchor.
```

Every diagnostic has a code ([spec/errors.md](../spec/errors.md)), a position and a suggested fix.

## 4. Compile it

```bash
npx kinema compile first.kinema -o first.json
```

The output is the IR: plain JSON describing every move with its start time, end time and resolved rate.
The same script always produces the same IR.

Other commands: `kinema fmt <file> --write` formats a script; `kinema fmt <file> --check` verifies it.

## 5. Play it in Three.js

```ts
import { KinemaPlayer } from "@kinema/runtime-three";

const player = KinemaPlayer.create({ script: source, world: { scene, camera } });
player.play();
```

`script` is Kinema source or compiled IR. The player gives you `play()`, `pause()`, `seek(t)`, `loop()`,
`duration`, `on("end", fn)` and `sampleAt(t)`, which returns `{ position, target, fov }` for any time
without touching the camera. It only ever writes to the camera you pass in.

To place anchors from your own scene at run time, pass `anchors: { statue: [x, y, z] }`. Positions follow
the override; timing stays as compiled.

## 6. Try the playground

```bash
npm run playground
```

It opens on **Build with buttons**: pick a move, choose what and where from drop-downs, set how long with
a slider, tick "at the same time" to run two steps together, and watch it play. Undo is always there. "Show the script this makes" shows the Kinema it wrote.

**Write it myself** is the script editor: edit on the left, watch on the right, scrub through time, and
see the compiler's diagnostics as you type.

## 7. Direct more than the camera (draft 1.0)

Kinema 1.0 adds objects, lights, sound, cues and several scenes. It is a draft, and the tools use it when
asked: `--v1` on the command line. Save this as `reveal.kinema`:

```kinema
scene "reveal"

anchor door_closed at 0 1.5 6
anchor door_open at 3 1.5 6
anchor seat at 0 1.7 10
anchor stage at 0 1 0

object door at door_closed
light key at 20%
sound theme

camera at seat
camera look at stage

play theme
move door to door_open slowly
meanwhile brighten key to 100% for 4s
cue revealed
push in slowly for 3s
```

```bash
npx kinema validate --v1 reveal.kinema --verbose
npx kinema compile --v1 reveal.kinema -o reveal.json
```

- `object`, `light` and `sound` declare things your world already has, by name. Kinema never creates them.
- Steps run one after another. `meanwhile` starts a step together with the one before it.
- `cue <name>` tells your application an instant has been reached. `wait for <event>` pauses until your
  application signals it.

In Three.js, use `KinemaPlayerV1`. It finds each declared name in your scene, reports the ones it cannot
find in `player.unbound`, and emits `cue`, `wait`, `scene` and `end`:

```ts
import { KinemaPlayerV1 } from "@kinema/runtime-three";

const player = KinemaPlayerV1.create({ script: source, world: { scene, camera } });
player.on("cue", cue => console.log(cue.name));
player.play();
```

## 8. Use it without Three.js

The runtime itself needs no rendering library. Ask for the state at any time or frame and use the
numbers however you like:

```ts
import { createTimeline } from "@kinema/runtime";

const timeline = createTimeline(source);
const s = timeline.sampleFrame(75, 30);   // frame 75 at 30 fps
s.camera.position; s.objects.door.position; s.lights.key.level;
```

In Remotion, `useKinema(source)` from `adapters/remotion` does this for the current frame. For a
real-time engine of your own, `createPlayback` keeps the playhead and calls one function of yours with
each new state. See [packages/runtime](../packages/runtime/README.md).

## 9. Take it to an engine that does not run JavaScript

```bash
npx kinema bake reveal.kinema --fps 24 -o reveal.baked.json
```

`bake` writes the state of the camera and of every object, light and sound at each frame, as plain JSON.
The Blender runtime in `packages/runtime-blender` turns that file into keyframes, and `adapters/gltf`
turns it into a glTF animation. [spec/v1.0/ADAPTERS.md](../spec/v1.0/ADAPTERS.md) describes the format
and what an adapter for another engine has to do.

## 10. Let a model write it

See [ai-usage.md](ai-usage.md).
