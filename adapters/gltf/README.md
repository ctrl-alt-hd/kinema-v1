# Kinema → glTF 2.0

**Status: implemented and tested.** Every exported file passes the Khronos glTF validator with no
errors or warnings, and the camera track is checked against Three.js.

```bash
npm run cli -- bake shot.kinema --fps 30 -o shot.baked.json
npx tsx adapters/gltf/src/bin.ts shot.baked.json -o shot.gltf
```

```ts
import { bake } from "@kinema/runtime";
import { toGltf } from "@kinema/adapter-gltf";
const gltf = toGltf(bake(ir, { fps: 30 }), { aspectRatio: 16 / 9 });
```

The result is one self-contained `.gltf` (buffer embedded) with a single animation over the file's whole
timeline. glTF is right-handed, y up, in meters, as Kinema is, so nothing is converted.

| Kinema | glTF |
|---|---|
| camera position and aim | `translation` and `rotation` of the node `KinemaCamera` |
| zoom | `yfov`, through `KHR_animation_pointer` (listed in `extensionsUsed` only when the script zooms) |
| object `move` | `translation` of an empty node with the object's name |
| object `spin` | `rotation` of that node about +Y |

Object nodes are empty on purpose: Kinema directs objects a world already has, so an application
retargets each track onto its own object of that name.

## What core glTF cannot carry

Nothing is dropped. These are written to `animations[0].extras.kinema`, in seconds from the start of the
file and percent:

- `scenes`: name, start, end and transition of each scene. A fade is recorded, not rendered.
- `events`: cues and waits, in order.
- `visibility`: for each object, the times at which `show` and `hide` take effect.
- `lights`: for each light, its level over time. Levels are percentages of an intensity only the
  application knows, so they cannot be written as glTF light intensities.
- `sounds`: for each sound, when it plays and its volume over time.

Limits: a viewer that ignores `KHR_animation_pointer` shows the starting field of view throughout. A cut
is two keys one frame apart, so a player that interpolates between frames shows a one-frame blend. A
`spin` of 360° or more is stored as an orientation, which wraps.

## Your own 3D scene

`addKinema` puts a Kinema camera into a scene you already have, instead of making a new file. The
studio uses it:

```bash
npm run studio -- path/to/my-scene.glb     # or .gltf
```

Save writes `my-scene.with-camera.glb` next to your file. The original is never changed. The copy
holds everything the original holds, plus:

- a camera node called `KinemaCamera`;
- an animation called `Kinema`, first in the list. It moves the camera and the parts of the scene
  you moved, and it also carries the scene's own animations, so a program that shows one
  animation at a time shows all of it. The scene's own animations stay in the file as they were.

**Blender**: File, Import, glTF 2.0. Set the scene camera to `KinemaCamera` and press play.

**Three.js**:

```js
const gltf = await new GLTFLoader().loadAsync("my-scene.with-camera.glb");
const camera = gltf.cameras.find(c => c.name === "KinemaCamera");
const mixer = new THREE.AnimationMixer(gltf.scene);
mixer.clipAction(gltf.animations.find(a => a.name === "Kinema")).play();
// each frame: mixer.update(delta); renderer.render(gltf.scene, camera);
```

What can be moved: parts at the top level of the scene, and characters, each together with its
skeleton. A character, a part that is animated already, or one placed with a matrix is put under a new
node that moves it, so it keeps walking while it travels. A part's own tilt and shape are kept: a spin
turns a part about the vertical axis on top of the rotation it has, and a size change multiplies the
size it has.

Which way a thing faces: in the studio a character turns to face the way it goes, in 0.4 seconds, and
stays that way when it stops. Any other part that travels, such as a car, can be told to do the same,
and a model made with its front on another side can be turned a quarter at a time. The turns are in the
saved animation. The script does not mention them, because Kinema's language has no word for facing: the
choice is in `kinema/<name>.json` under `facing`, and in code it is `addKinema`'s `facing`, or
`faceTravel(baked, facing)` for baked tracks.

A scene that has animations of its own gets a section for them in the studio: which one plays (look
around, walk, run), or none, and whether it repeats. A file with characters starts with repeating on.
The repeats are written out in the `Kinema` animation, up to the end of the script.

Scenes come in every size, and Kinema's speeds are in meters. The studio measures a scene that is
far from room-sized as if it were about eight meters across, and writes the camera's path back in
the scene's own units. The factor is in `kinema/<name>.json` and in the animation's
`extras.kinema.scale`.

Checked: the copy passes the Khronos validator; Three.js plays the camera and the parts as the
studio shows them (tests); Blender 5.3.1 imports a saved copy and shows the same camera
positions, zoom and part positions at ten moments (run by hand, not in the test suite).

Limits: showing and hiding, lights and sound are not offered, because a scene file cannot carry
them. Zoom needs `KHR_animation_pointer`: Blender 5.3 reads it, Three.js's loader does not, so in
Three.js the lens stays as it starts. Parts inside other parts cannot be moved on their own. The
studio's preview adds a plain light when the scene has none; the light is not saved.
