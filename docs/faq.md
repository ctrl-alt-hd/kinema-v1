# FAQ

## Why not just JSON / GSAP / Theatre.js?

They are good tools, and Kinema compiles *to* JSON. The difference is what you write and what checks it.

- **JSON keyframes** are coordinates and timestamps. A person cannot read a shot out of them, and a model
  that writes them has to do the 3D math itself, with nothing to tell it when the math is wrong.
- **GSAP and Theatre.js** are animation engines tied to JavaScript and, for Theatre.js, to its own editor.
  A timeline made in one does not move to another engine.
- **Kinema** is the layer above: you write `orbit around center slowly for 6s`, a compiler checks it and
  resolves the numbers, and the result is a small open IR that any runtime can play. A runtime could be
  built on GSAP or Theatre.js.

## Why not just use Runway/Sora?

Video generators produce pixels. The result is different every time, camera instructions are often
ignored, and to change one move you generate the whole clip again. Kinema produces a camera path for a
real-time scene you already have: the same script gives the same shot every time, it runs live, and
changing `slowly` to `fast` changes exactly that move. They solve different problems; Kinema is for when
the scene is yours and the shot has to be exact.

## Is Kinema only for Three.js?

No. The part that turns a script into positions over time, `@kinema/runtime`, uses no rendering library
at all. Ask it for the state at a time or at a frame and it returns plain numbers; you put them wherever
your renderer wants them. Three.js and Remotion adapters are built on it here, and it includes helpers
for raw WebGL (a view matrix) and for plain HTML and CSS (a CSS 3D camera).

## Does it work in Remotion?

Yes. `adapters/remotion` gives a `useKinema` hook that samples a script at the current frame, for
compositions drawn with HTML and CSS, a canvas or React Three Fiber, plus helpers that turn the script's
length, sounds and cues into frames. It is tested against real Remotion renders.

## Does it work in Blender/Unity/Unreal?

Blender: yes. `packages/runtime-blender` turns a baked script into keyframes, and it passes the runtime
conformance check in Blender 5.3.1. It does not play sound, and fades and waits become timeline markers.

glTF: `adapters/gltf` exports a script as a glTF 2.0 animation that any glTF viewer can play.

Bloodshot, the film studio written in the Blood language: yes. `adapters/bloodshot` renders a script in a
`.glb` model as a film with sound, and it passes the runtime conformance check in Bloodshot 0.1.0. Kinema
does not read Blood code: Kinema gives the directions and Bloodshot makes the picture.

Unity, Unreal Engine and After Effects: there is a starting point for each in `adapters/`, written against
the adapter protocol. They have not been compiled or run, and each says so. They are for whoever takes
that adapter on.

The route is the same for any engine: `kinema bake` writes plain per-frame tracks, and an adapter applies
them. See [spec/ADAPTERS.md](../spec/ADAPTERS.md).

## Can I implement Kinema myself?

Yes. The specification is open and independent implementations are explicitly welcome. Run the checker in
`conformance/` against your compiler or runtime; if it passes, publish the report and you may call your
implementation conforming. See [conformance/README.md](../conformance/README.md).

## Is 1.0 finished?

Not yet. The language is specified, implemented and tested here, and it is marked as beta. It becomes
final when its open points are settled and the specification is frozen. Until then details can change.

## Does Kinema build or change my scene?

No. The world stays in your code. Kinema moves the camera you hand it, and the objects, lights
and sounds a script declares by name. It creates nothing, and gives everything back when it is removed.

## Why are there no variables, loops or functions?

On purpose. A script is a shot list, and every line can be checked on its own. That is what makes it
reliable for a model to write and easy for a person to read.

## How reliable is it for AI?

That is what the benchmark measures. It has not been run yet, so there is no number to quote; see
[benchmark/results.md](../benchmark/results.md).
