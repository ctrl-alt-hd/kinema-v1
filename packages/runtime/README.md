# @kinema/runtime

The engine-neutral Kinema runtime. It depends on no rendering library: not Three.js, not React, not the
DOM. Everything that draws Kinema, in this repository or outside it, starts here.

A Kinema script answers one question: **what is the state of everything at this moment?** The runtime
gives you that answer as plain numbers, and you put them wherever your renderer wants them.

```ts
import { createTimeline } from "@kinema/runtime";

const timeline = createTimeline(source);        // Kinema source (0.1 or 1.0) or compiled IR
const s = timeline.sampleAt(2.5);                // by time, in seconds
const f = timeline.sampleFrame(75, 30);          // or by frame: frame 75 at 30 fps

s.camera            // { position: [x, y, z], target: [x, y, z], fov }
s.objects.door      // { position: [x, y, z] | null, rotation: degrees, visible }
s.lights.key        // { level: percent }
s.sounds.theme      // { playing, volume: percent, startedAt }
s.scene             // name of the scene this moment belongs to
timeline.cues       // [{ name, scene, time }]   and timeline.waits, timeline.scenes
```

Sampling is a pure function: the same time always gives the same answer, in any order.

## Three ways to use it

**1. Frame by frame** (Remotion, Motion Canvas, an offline renderer, a video export). Your renderer
already knows which frame it is on. Call `sampleFrame(frame, fps)` and draw. `durationInFrames(fps)`
tells you how long the piece is. See [adapters/remotion](../../adapters/remotion).

**2. In real time** (a game loop, a web page, an installation). `createPlayback` keeps the playhead:
play, pause, seek, loop, stopping at `wait` gates and reporting cues. You give it one function that
writes a sample to your engine.

```ts
import { createPlayback, createTimeline } from "@kinema/runtime";

const playback = createPlayback(createTimeline(source), (sample, state) => {
  myEngine.setCamera(sample.camera.position, sample.camera.target, sample.camera.fov);
  for (const [name, object] of Object.entries(sample.objects)) myEngine.place(name, object);
  // state.playing: run sound only while true.  state.jumped: time skipped, re-sync anything real-time.
});
playback.on("cue", cue => console.log(cue.name));
playback.on("wait", gate => playback.signal(gate.name));
playback.play();
```

The Three.js player in `@kinema/runtime-three` is exactly this, with Three.js in the function.

**3. As a file** (engines that do not run JavaScript). `bake(ir, { fps })` writes every frame's state as
plain JSON. Blender, glTF, Unity, Unreal and After Effects all take this route; see
[spec/v1.0/ADAPTERS.md](../../spec/v1.0/ADAPTERS.md).

## Camera helpers for renderers without a camera

- `viewMatrix(sample.camera)`: the world-to-camera matrix, 16 numbers in the layout WebGL, WebGPU and
  Three.js use. For raw WebGL, regl, PixiJS 3D, a canvas projection, or a shader.
- `cssCamera(sample.camera, { width, height })` and `cssPlace(point, rotation)`: the CSS `perspective`
  and `transform` that show a DOM world through the camera, so plain HTML elements can be directed by a
  Kinema script with no WebGL at all. Any library that animates CSS can sit on top.

## What is checked

`npm test` checks that this package imports nothing but the compiler and parser, that playback can drive
a target that is not a 3D engine, that `viewMatrix` equals the matrix Three.js builds, and that the CSS
projects points where the camera does. The Remotion render test checks the CSS in a real browser.
