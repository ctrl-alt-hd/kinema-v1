# Kinema for Bloodshot

**Status: implemented and tested** in Bloodshot 0.1.0 (commit `7a3ff70`, Blood 0.0.28) on Linux, without
a graphics card. Not tried on a Mac or on Windows. Bloodshot is young and changes often; if a newer copy
does not build the film, use that commit.

[Bloodshot](https://github.com/anomalyco/bloodshot) is a film studio in code, written in the Blood
language. It draws 3D scenes with realistic light. Kinema gives the directions; Bloodshot makes the film.
You write no Blood.

## Make a film

You need a copy of Bloodshot that is set up as its `docs/setup.md` says, and a 3D model (`.glb` or `.gltf`).

```bash
npx tsx adapters/bloodshot/src/bin.ts shot.kinema --model scene.glb --bloodshot ../bloodshot -o film.mp4
```

The first run builds the film program inside your copy of Bloodshot, in `src/examples/studies/kinema`.
Nothing else there is changed. Start with a quick, small version:

```bash
... -o draft.mp4 --samples 8 -- --size 640x360 --scale 1     # a small film
... -o frame.png -- --at 2s                                  # one picture, 2 seconds in
```

| Option | Meaning |
|---|---|
| `--sounds <folder>` | A `<name>.wav` for each `sound` in the script |
| `--fps <n>` | Frames per second, a whole number. Default 30 |
| `--scale <n>` | Meters per unit of the model. A model made in units of 10 cm needs `0.1` |
| `--motion <name>` | Which of the model's own animations plays: its name, `all` or `none`. Default `all`: where two move the same part, the first counts |
| `--repeat yes` or `no` | Play it over and over. Default `yes` for a model with characters |
| `--face <names>` | Things that turn to face the way they go: `fox,car`. Add the side a model has its front on, in degrees from +Z, if it goes sideways or backwards: `car:180`. Default: none |
| `--exposure <n>` | Brightness of the picture |
| `--samples <n>` | More is cleaner and slower. Default 48 |
| `-- <options>` | Everything after `--` goes to Bloodshot (`--size`, `--at`, `--from`, `--to`, ...) |

## With buttons instead of a script

Make the moves in the [studio](../../README.md), press Save, then render the script it saved. The part
names, the scale it used, the animation you chose and which things face the way they go are picked up
by themselves.

```bash
npm run studio -- my-scene.glb
npx tsx adapters/bloodshot/src/bin.ts kinema/my-scene.kinema --model my-scene.glb --bloodshot ../bloodshot -o film.mp4
```

## Characters and other movement in the model

Bloodshot itself refuses models with a skeleton and plays no animations. This adapter works the movement
out beforehand, 60 times a second: where every moving part is, and the shape of every character. So a
character walks while the script moves it:

```bash
... fox.kinema --model Fox.glb -o fox.mp4 --motion Walk
```

`object fox` is the whole character, by the name of its shape. This needs memory: a character of 50,000
points takes about 70 MB for each second of its animation.

## Models made in Bloodshot

A film written in Blood can save its model, which then opens in the studio and works in the command above:

```bash
./target/celadon --export-glb cup.glb --at f57
```

The file holds the shapes and materials as they stand at that frame. It has no lights, no names for its
parts (`part_0`, `part_1`, ...) unless the film gives them, and none of the film's own movement.

## What a script directs

| Kinema | In the film |
|---|---|
| camera, look at, zoom | Bloodshot's camera, always in focus on the point it looks at |
| `object door` | The part called `door`, and everything that hangs from it. In a name, anything but letters, digits, `-` and `_` counts as `_`: "my cup" is `my_cup` |
| `light lamp` | The light called `lamp` in the model. Its own brightness is 100 % |
| `light key`, `fill`, `rim` | Three soft lights added when the model has none |
| `sound hum` | `hum.wav`, at the volume the script gives it |
| cues and waits | Named markers (`cue:turned`), for `--beat` and Bloodshot's preview |
| scenes | Hard cuts |

Moving things are blurred as a film camera would blur them. Names the model does not have are listed, and
the rest plays.

## What is left out

- A `fade` between scenes is a cut.
- A film cannot stop at a `wait`; it leaves a marker and goes on.
- Shapes that change without a skeleton (morph targets, as in many faces) stay as they are, and a character's
  vertex colours are left out. Its textures are kept. Its separate bones cannot be directed.
- Some materials are refused by Bloodshot, such as textures that are each shifted or repeated differently.
- Frame rates such as 23.976 are not possible in Bloodshot.
- Bloodshot's check before a render is off, because it refuses films that are not at broadcast loudness.
  Run it with `-- --lint`.

## In a film of your own, in Blood

`kinema/track.blood` stands alone: `Script.parse(text)`, then `script.camera(script.at(seconds))` is a
`Camera3D`, and `script.object(...)`, `script.light(...)` and `script.sounds(folder)` give the rest.
`kinema/main.blood` shows it in use.

## Checks

`npm test` covers the part in TypeScript. This one needs Bloodshot, and runs the rest:

```bash
npm run test:bloodshot -- ../bloodshot
```

It draws a room at two sizes and compares the pictures, checks the added lights, and takes Kinema's
[runtime check](../../conformance/README.md) (7 of 7 scripts, sound included). It compares where every
part of a test room stands with Three.js at seven moments, and the outline of a walking character at ten.
