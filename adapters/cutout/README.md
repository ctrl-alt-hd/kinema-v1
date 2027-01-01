# Kinema cutout worlds

Flat drawings that stand in real space, like a pop-up book. Each one turns to face the camera, so the
camera can go all the way around, through the middle, down to the grass or straight up. Near drawings cover
far ones, and far ones are smaller, because they really are further away.

Kinema moves the camera. It does not make the drawings: bring your own, or have an AI draw them for you
([how to ask](../../docs/make-a-world.md)).

## Try it

```
npm run studio -- examples/island
```

Or start your own: make a folder with a folder called `art` in it, put drawings with a see-through
background in `art` (`.svg`, `.png`, `.webp` or `.jpg`), and open the outer folder the same way.

- **The map** shows the world from above. Drag a drawing to move it, or pick it and use the arrow buttons or
  the arrow keys. The blue dot is the camera and the dashed line is the way it goes.
- **Add a drawing**, make it bigger or smaller, lift it up, turn it, make another one, take it out.
- **The moves** are the same buttons as everywhere else in Kinema.
- **Save my video** writes `index.html`. Open it in a browser and click the picture to watch it, or
  render the folder with HyperFrames.

## More than one side

One drawing is enough for a round thing such as a tree. A thing with a front and a back can have up to
eight sides, a top and an underside. Name the files like this:

| File | Seen from |
|---|---|
| `house.svg` | the front |
| `house-frontright.svg`, `house-right.svg`, `house-backright.svg` | its right side, as it turns away |
| `house-back.svg` | behind |
| `house-backleft.svg`, `house-left.svg`, `house-frontleft.svg` | its left side |
| `house-top.svg` | straight above |
| `house-below.svg` | straight below, with the front at the top |
| `house-night.svg`, `house-right-night.svg`, … | the same side with its lamps on |

Kinema shows the side that is closest to the truth and changes over with a quick blend. A side you did not
draw borrows the opposite one, mirrored. Right and left are those of somebody looking at the front.

## How a drawing stands

| `stands` | What it does | Good for |
|---|---|---|
| `turns` | stands up and turns to the camera | trees, boats, people, clouds |
| `box` | four walls that stay put, one picture on each | houses |
| `wall` | one flat wall that stays put | fences, signs, a row of shop fronts |
| `lies` | lies flat on the ground | islands, paths, a pier |

## Day and night

The world has two lights the script can dim. `dim sun to 0%` turns day into night, sky and ground
included. `dim lamps to 0%` turns off what the `-night` drawings show.

## What it cannot do

- Seen from straight above, a drawing without a `-top` looks like what it is: a card standing up.
- Each side is a flat picture. Very close by, or with few sides drawn, you see it change from one to the next.
- Drawings cast no shadows. Draw the shadow into the ground or as a piece that lies down.

- `hyperframes lint` reports errors on the saved page, because it reads the 3D library inside the player.
  The render itself works (tried with HyperFrames 0.10.85), but `render --strict` refuses the page.

## The files

| File | What it is |
|---|---|
| `art/` | your drawings. The studio adds pictures you bring in and never changes one. |
| `world.json` | what stands where, and the colors of sky and ground |
| `kinema/camera.kinema` | the script, readable and editable |
| `kinema/camera.json` | what the studio needs to open your steps again |
| `kinema/cutout.js` | the player, with the world and its drawings inside |
| `index.html` | the video. Yours to add a title to; the next save keeps it. |

In `world.json` a piece is `{ "id", "label", "drawing", "at": [x, y, z], "height", "turn", "stands" }`, in meters
and degrees. In the script, each piece is an object with its own `id`, starting at the anchor `home-<id>`.

## In your own code

```ts
import { createStage, createShow } from "@kinema/adapter-cutout";

const stage = await createStage(canvas, world, art);   // art: file name to address
const show = createShow(stage, world, ir);             // ir: a compiled Kinema script
show.at(2.5);                                          // draws the picture of second 2.5
```
