# Kinema

> KINEMA is the language of moving scenes. Write the experience. Kinema handles the math — deterministically, portably, in a form AI can reliably write and companies can integrate.

KINEMA is the spatial-temporal intent layer between natural language and real-time execution engines.

![Changing "slowly" to "fast" changes only that move](docs/assets/slowly-to-fast.gif)

## Example

```kinema
scene "arrival"

anchor entrance at 0 1.7 10
anchor car at 0 0.8 0
anchor closed at 0 1.5 6
anchor open at 3 1.5 6

object door at closed
light key at 20%
sound theme

camera at entrance
camera look at car

wait for start
play theme
move door to open slowly
meanwhile push in slowly for 4s
meanwhile brighten key to 100% for 4s
cue lights_up
orbit around car slowly for 6s
fade theme to 0% for 2s
stop theme
```

A script names places, declares the objects, lights and sounds the world already has, and lists what
happens in order. `meanwhile` starts a step together with the one before it. You never write angles,
coordinates or timestamps.

`kinema compile` turns it into a deterministic IR: every action with its start, its end and its
resolved numbers. The same script always compiles to the same IR, and a mistake is a compile error with a
code, a position and a suggested fix, not a scene that silently ends up wrong.

## Kinema 1.0 Beta

Ready to try. Some details may still change before 1.0 is final. The full rules are in
[spec/](spec/SPEC.md).

It directs the camera, objects, lights and sound, with cues and gates, steps at the same time, and
several scenes with transitions. Everyday moves too: fall, drop, slide, shake, bounce, wobble, grow,
shrink.

## Ask for a world

In Claude Code, add Kinema once, then say what you want to see:

```
/plugin install kinema --marketplace ctrl-alt-hd/kinema-v1
```

> Make me a Kinema world: a small island with a lighthouse, a house and a boat. I want the camera to go all
> the way around it, then up over the top.

Claude draws it from every side and opens it in Kinema Studio, where you change the camera moves with
buttons. Other AIs can do it too: see [docs/make-a-world.md](docs/make-a-world.md).

## Use it on your own video

You already have a video made with code. Open it, add camera moves with buttons, save, and
render it the way you always do:

```
npm run studio -- path/to/my-video
```

Your video plays on the right. The moves you add are saved into the video's own folder: moves
of the camera, and moves of the parts of your video (move, drop, bounce, wobble, spin, bigger,
smaller, hide, show). This works for flat (2D) and layered (2.5D) videos made as HyperFrames/HTML projects or as
Remotion projects: see [adapters/html](adapters/html/README.md).

A 3D scene works the same way. Give the studio a `.glb` or `.gltf` file, which is what Blender
exports and what Three.js loads:

```
npm run studio -- path/to/my-scene.glb
```

You see your scene through the camera, add camera moves with the same buttons, and can also
move, spin, drop, bounce or resize the parts of the scene. Save writes a copy next to your
file, `my-scene.with-camera.glb`, and never changes the original. Open the copy in Blender or
load it in Three.js: see [adapters/gltf](adapters/gltf/README.md#your-own-3d-scene). Or render it as
a film with Bloodshot: see [adapters/bloodshot](adapters/bloodshot/README.md).

**Flat drawings, but the camera goes all the way around.** Put drawings with a see-through background
(`.svg` or `.png`) in a folder called `art`, and open the folder:

```
npm run studio -- examples/island
```

The drawings stand in real space, like a pop-up book. You place them on a map seen from above, by dragging
or with arrow buttons. The camera can circle the whole world, go down between the drawings, look up
from the grass or straight down from above, by day and by night: see
[adapters/cutout](adapters/cutout/README.md).

## No big words needed

Kinema is meant for people who say "go around it", "boing" or "nah, slower", not only for people who say
"orbit" and "ease out".

- **Build with buttons.** The playground opens on a builder: a picture button for each move, drop-downs
  for what and where, sliders for how long, a checkbox for "at the same time", undo always in reach.
  Nothing needs typing and nothing needs dragging. It writes an ordinary Kinema script.
- **Say it your way.** [spec/everyday-words.json](spec/everyday-words.json) lists what people
  actually say for each move, and how an assistant should answer: do the closest thing, say what it did
  in plain words, never ask for the "right" word. See [docs/ai-usage.md](docs/ai-usage.md#everyday-words).

## Install

Kinema runs from a checkout of this repository (the packages are not on npm yet). Node.js 20 or newer.

```bash
git clone https://github.com/ctrl-alt-hd/kinema-v1 kinema && cd kinema
npm install
npx kinema validate conformance/showroom.kinema --verbose
npm run playground
```

In an existing Three.js scene:

```ts
import { KinemaPlayer } from "@kinema/runtime-three";

const player = KinemaPlayer.create({ script: source, world: { scene, camera } });
player.on("cue", cue => console.log("cue", cue.name));
player.on("wait", () => player.signal("start"));
player.play();
```

The player never owns your scene. It finds declared objects, lights and sounds by name, writes only to
them and to the camera you give it, and puts everything back when disposed.

## Works with any renderer

Kinema is not tied to Three.js. A script is a function from time to state, and
[`@kinema/runtime`](packages/runtime) gives you that state as plain numbers with no rendering library
involved:

```ts
import { createTimeline } from "@kinema/runtime";

const timeline = createTimeline(source);
timeline.sampleAt(2.5);            // by time
timeline.sampleFrame(75, 30);      // or by frame
// { camera: { position, target, fov }, objects: {…}, lights: {…}, sounds: {…} }
```

Put those numbers wherever your renderer wants them. What is built on it here:

| Target | What is here | Status |
|---|---|---|
| Anything in JavaScript | [packages/runtime](packages/runtime): sample by time or frame, real-time playback with your own apply function, view matrix, CSS 3D camera | Reference runtime. Passes the runtime conformance check. |
| Three.js | [packages/runtime-three](packages/runtime-three) | Tested. |
| Remotion | [adapters/remotion](adapters/remotion): DOM and CSS, canvas, or React Three Fiber | Tested against real Remotion renders. |
| Anything in Python | [packages/runtime-python](packages/runtime-python): one file, standard library only | Passes the runtime conformance check. Not yet used in a real project. |
| Anything in C++ | [packages/runtime-cpp](packages/runtime-cpp): one C++17 header, standard library only | Passes the runtime conformance check (GCC, Clang). Not yet used in a real engine. |
| Blender | [packages/runtime-blender](packages/runtime-blender) | Passes the runtime conformance check in Blender 5.3.1, without sound. |
| Cutout worlds | [adapters/cutout](adapters/cutout): flat drawings standing in real space | Tested, also as a HyperFrames render. |
| glTF 2.0 | [adapters/gltf](adapters/gltf) | Exporter. Output passes the Khronos validator. |
| Bloodshot | [adapters/bloodshot](adapters/bloodshot): one command renders a script in a `.glb` as a finished film | Passes the runtime conformance check in Bloodshot 0.1.0 on Linux. Scene fades are drawn as cuts. |
| Unity | [adapters/unity](adapters/unity) | Skeleton. Not compiled or run. |
| Unreal Engine | [adapters/unreal](adapters/unreal) | Skeleton. Not compiled or run. |
| After Effects | [adapters/after-effects](adapters/after-effects) | Skeleton. Not run. |

For engines that do not run JavaScript, `kinema bake` writes a script as plain per-frame tracks, so an
engine can play Kinema without implementing the language. The
[adapter protocol](spec/ADAPTERS.md) says what an adapter must do.

## Use it with AI

`@kinema/mcp` is an MCP server with six tools: `kinema_describe`, `kinema_validate`, `kinema_compile`,
`kinema_examples`, `kinema_format` and `kinema_sample`. A model writes a script, validates it, and applies
the suggested fixes. Models that can be held to a JSON Schema can write the
[structured form](spec/script.schema.json) instead. See [docs/ai-usage.md](docs/ai-usage.md) for the
drop-in system prompt.

## Benchmark

**No results yet.** The benchmark is built and tested but has not been run against any model. It has two
sets of 50 prompts, camera shots and whole scenes, each run as raw Three.js versus Kinema and
scored against a reference. Numbers will appear in [benchmark/results.md](benchmark/results.md) once it
has been run; see [benchmark/harness](benchmark/harness/README.md).

## Why Kinema

- **vs raw code (Three.js, GSAP):** exact but fragile for AI, no compile-time validation, unreadable to
  non-developers.
- **vs AI video generators (Runway, Sora, Veo, Kling):** good at intent, but non-deterministic; they ignore
  camera instructions and output pixels, not something you can run and edit.
- **vs timelines (Theatre.js, GSAP keyframes):** powerful but tied to one engine, with no portable IR and no
  validation.

## Specification and conformance

- [spec/SPEC.md](spec/SPEC.md) is the specification, with its [grammar](spec/grammar.ebnf),
  [IR schema](spec/ir.schema.json), [presets](spec/presets.md),
  [error catalogue](spec/errors.md) and [adapter protocol](spec/ADAPTERS.md).
- [conformance/](conformance/README.md) holds the fixtures any implementation must pass, the checker for
  your own compiler or runtime, and what a pass lets you claim: `npm run conformance`.
- [docs/](docs/): [getting started](docs/getting-started.md), [spec reference](docs/spec-reference.md),
  [AI usage](docs/ai-usage.md), [FAQ](docs/faq.md), [adoption](docs/adoption.md).

## What 1.0 still needs

Everything a repository can hold is here and tested. A standard also needs things only other people can
supply, and none of these exist yet:

- benchmark results from at least three model families (needs API keys and a paid run);
- independent implementations that pass the conformance suite;
- organizations using it, listed in [docs/adoption.md](docs/adoption.md);
- the playground at a public address (the Playground workflow, started by hand, publishes it once GitHub Pages is turned on);
- the decision to freeze the 1.0 specification, after the open points in its §14 are settled.

## License and governance

- **License:** code is [Apache-2.0](LICENSE). The specification is open.
- **Governance:** [GOVERNANCE.md](GOVERNANCE.md). Anyone may implement the specification. Changes to the
  language go through [RFCs/](RFCs/README.md). To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md).
