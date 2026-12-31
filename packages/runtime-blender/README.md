# Kinema for Blender

Plays a Kinema script in a Blender scene by turning baked tracks into keyframes.

```bash
npm run cli -- bake shot.kinema --fps 24 -o shot.baked.json
blender scene.blend --python packages/runtime-blender/kinema_blender.py -- shot.baked.json
```

Or install `kinema_blender.py` as an add-on (Preferences > Add-ons > Install from Disk) and use
File > Import > Kinema baked tracks (.json). From Python inside Blender:

```python
import kinema_blender
report = kinema_blender.load("shot.baked.json")
```

## What it does

| Kinema | Blender |
|---|---|
| camera position, aim, field of view | location, rotation and lens of the scene camera, one key per frame |
| object `move`, `spin`, `show`, `hide` | location, Z rotation, and render and viewport visibility of the object with that name |
| light `dim`, `brighten` | energy of the light with that name, as a percentage of the energy it had |
| scenes | laid end to end on one timeline, with a marker at each scene's first frame |
| `cue`, `wait` | timeline markers `cue:<name>` and `wait:<name>` |

It writes only to the scene camera and to objects and lights the script declares, found by name. It
creates nothing. A Kinema point (x, y, z), y up, becomes the Blender point (x, -z, y), z up.

## What it does not do

Each of these is listed in the report `load()` returns, and shown by the import operator:

- **Sound.** Nothing is played. Each `play` and `stop` becomes a marker (`play:<name>`, `stop:<name>`).
- **Fades between scenes.** Scenes change with a cut; a fade becomes a marker (`fade:<N>s`).
- **Waits.** A timeline has no gates. A `wait` is a marker and playback runs through it.
- **Names the scene lacks** are listed under `unbound`; the rest of the script still plays.

## Test

```bash
pip install bpy          # Blender as a Python module
npm run test:blender
```

The test bakes six scripts (including one at 29.97 fps and two with several lanes and scenes), imports
each into an empty Blender scene, and for every frame compares what Blender evaluates with the baked
value: camera position, aim, roll and field of view, object position, turn and visibility, light energy.
It is not part of `npm test` because it needs Blender.

Last run: Blender 5.3.1, 2,737 frames, 0 failures.
