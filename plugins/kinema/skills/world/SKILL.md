---
name: world
description: Makes a Kinema world from a plain sentence - flat drawings standing in real space, like a pop-up book, that a camera can go all the way around, over and under - and opens it in Kinema Studio, where the person changes the camera moves with buttons. Use when someone asks for a Kinema world or scene, wants to build or draw a place that a camera moves around (an island, a street, a room, a farm), wants a 360 or orbit shot of something drawn, or wants to change, film or open a Kinema world or open their own video or 3D scene in Kinema Studio.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/app/kinema.mjs" *)
---

# Make a Kinema world

The person says what they want to see. You draw it from every side, place the drawings, give the camera its
first moves, check your own work, and open the studio. After that they change things with buttons.

They may never have written code. Talk in short, plain sentences. Do not show them code, file names or the
commands below, and do not ask questions whose answer you can choose yourself: size, colors, where things
stand. If they gave camera moves, use those. If not, go once around.

The command, written KINEMA below, is:

    node "${CLAUDE_PLUGIN_ROOT}/app/kinema.mjs"

Everything you need to know is on this page and in what the command says; there is no need to read its code.
It needs Node.js 20 or newer. If `node` is missing, say so first: they can get it from nodejs.org.

## Steps

1. Make a folder named after the world, such as `lighthouse-island`, with a folder `art` in it.
   If the folder is already a world, read its `world.json` and change that; never start over.
2. Draw the SVG files into `art/` (see "Drawing").
3. Write `world.json` (see "Placing").
4. `KINEMA world check <folder>`. Solve everything under "To fix". Read "Worth a look" and decide.
5. Write the camera moves to `moves.json` in a temporary folder, then
   `KINEMA world make <folder> <moves.json>` (see "Moving"). It says in plain sentences what the film does.
6. `KINEMA world look <folder>` draws three pictures. Open all three and look at them (see "Looking").
   Fix what is wrong and look again. Two or three rounds are normal. Do not skip this: a drawing that reads
   well as code is often wrong to the eye.
   If it says there is no browser, go on, and tell the person you could not look at it yourself.
7. Start `KINEMA studio <folder>` in the background and give them the address it prints. If that port is
   taken, add `--port 4800`. Keep it running. On a computer in the cloud they cannot open that address: then
   say which folder to take and that the studio opens it on their own computer.
8. Say in a few sentences what is in the world, what the camera does, and that the buttons in the studio
   change all of it. "Save my video" saves the film as a page: opening `index.html` and clicking the picture plays it.
   That is not a video file. If they want an MP4, `npx hyperframes render` in the folder makes one.

## Drawing

Every picture is one thing on a see-through background, as an SVG with `xmlns`, `width`, `height` and
`viewBox`. Nothing behind it: no sky, no ground, no frame.

**Names.** The front has no ending: `boat.svg`. The other sides are `-frontright`, `-right`, `-backright`,
`-back`, `-backleft`, `-left`, `-frontleft`, `-top`, `-below`. Right means the right-hand side as seen by someone
looking at the front; `-right` is what you see after walking a quarter of the way around to that side.
`-night` comes last: `boat-night.svg`, `boat-right-night.svg`.

**Which sides.** A missing left side borrows the right one, mirrored, so draw right sides and leave out left
ones.

| The thing | Files |
|---|---|
| House, hut, shop (`box`) | front, `-right`, `-back`, `-top` |
| Boat, car, person, animal (`turns`) | front, `-frontright`, `-right`, `-backright`, `-back`, `-top` |
| Tree, bush, tower, lamp post, rock (`turns`) | front, `-top` |
| Cloud, far hills, sun, moon (`turns`) | front |
| Island, street, path, pond, pier (`lies`) | front, drawn from straight above, with the near side at the bottom. Add `-below` if the camera goes underneath, near side at the top |

**Scale.** The front sets the scale, and all sides of a thing share it: a car 300 high from the front is 300
high from the right, and wider. The bottom edge of the picture is where the thing touches the ground, so draw
right down to it, and out to the edges.

**A house that is a box** folds from its pictures. Front and back: the same width and height, with the gable
in the picture when it has a slanted roof (walls up to the eaves, then a triangle to the top of the picture).
Right: as wide as the house is deep, and only as high as the eaves. Top: one half of the roof, from the
eaves (bottom) up to the ridge (top), as wide as the house is deep.

**-night files** hold only what glows - lit windows, a lantern, its halo - at the same size and place as the day
drawing, and everything else see-through. Draw them for the sides that have a light. Draw everything else in its daytime
colors, also for a world that is always dark: at night all drawings turn dim and blue by themselves.

**Style.** Choose one light direction (upper left) and about six colors, and keep both in every drawing. Shade
each large shape with a gradient, light to dark, and add a darker shape on the side away from the light. Few
large shapes with a little detail on top: windows, planks, leaves, stripes. No black outlines. Trees and bushes
are several overlapping round shapes, not one circle. Draw at 400 to 1600 pixels.

Writing a small script that prints the SVG files is a good way to keep colors, sizes and gradients the same.

## Placing

`world.json`:

```json
{
  "version": 1, "width": 1920, "height": 1080,
  "sky": { "day": ["#3f86d8", "#ffdfc0"], "night": ["#07071a", "#4a3276"] },
  "ground": { "day": "#3fa9bd", "night": "#152a55" },
  "haze": 190,
  "pieces": [
    { "id": "island1", "label": "the island", "drawing": "island", "at": [0, 0, 0], "height": 18, "turn": 0, "stands": "lies" },
    { "id": "house1", "label": "the house", "drawing": "house", "at": [3, 0, -1], "height": 2.6, "turn": -25, "stands": "box" }
  ]
}
```

- `sky`: the color at the top, then at the horizon. `ground`: the color as far as the eye can see, sea
  included, or `null` for none. `haze`: meters at which things have nearly faded into the horizon; 0 is clear air.
  For a phone, width 1080 and height 1920.
- `at` is [right, up, toward the viewer] in meters, from the middle of the world: the point the thing stands on.
  Something in the air has a height there: a balloon `[2, 6, 0]`.
- `height` is how tall the front drawing is, in meters. For something that lies down it is the distance from
  its near edge to its far edge.
- `turn` is the degrees its front is turned to the right. 0 faces the viewer, 90 faces right, 180 away.
- `stands`: `turns` (a card that faces the camera and shows the right side), `box`, `wall` (a flat fence or sign), `lies`.
- `id`: letters and digits, each used once, with a number at the end: `boat1`. `label` is what the person reads
  on the buttons: "the boat", "tree 2".

Make it a place, not a row: things at different distances and turned a little, taller ones toward the back,
something small near the front, and trees around the back and sides too, because the camera will go there.
Nothing should stand inside another thing. Repeat one tree drawing at several sizes. Put far hills in a ring 60 to
120 meters out on all sides, so that there is something behind the world from everywhere, and a few clouds above.
Keep the main things within about 8 meters of the middle.

## Moving

`KINEMA world places <folder>` lists every place, thing and move that can be used. The list of moves:

```json
{ "cameraAt": "front", "lookAt": "middle", "moves": [
  { "move": "orbit", "place": "middle", "direction": "right", "degrees": 360, "speed": "medium" },
  { "move": "dim", "light": "sun", "percent": 0, "seconds": 6, "together": true },
  { "move": "loop", "place": "middle", "direction": "up", "seconds": 10 },
  { "move": "fly to", "place": "near-house1", "look": "at-house1", "speed": "slowly" }
] }
```

| They say | Write |
|---|---|
| all the way around | `orbit`, 360 degrees |
| up over the top, and stop there looking down | `orbit`, direction `up`, 90 degrees (up to 90 and no further) |
| all the way over, upside down, a loop | `loop`: one full circle that ends where it began |
| around and up, a spiral | `orbit` with `"rise": 25` |
| closer to the house | `fly to` `near-house1` with `look` `at-house1` |
| look up from underneath | `fly to` `under-...`, for things in the air |
| it gets dark, night falls | `dim` the light `sun` to 0 percent |
| the boat sails off | `move` the thing `boat1` to a place |
| at night, from the first moment | begin with `dim`, `sun`, 0 percent, 0.1 seconds, not together with anything |
| at the same time | `"together": true` on the second of the two |

The camera stands as far back as the standing things need. If something at the edge, such as a pier, leaves the
picture on the way up, begin with a `pull out` of 2 seconds.

`speed` is `slowly`, `medium` or `fast`; once around takes 36, 18 or 9 seconds. Two moves of the camera cannot
run together, except `zoom` and `shake` with another. What is `together` starts with the move above it that is
not, and the next move waits for that one only. So put the longest first: `orbit`, then `dim` together with it.
For drifting snow, stand a few large see-through drawings of flakes in the street and `move` them slowly during the film.

Running `make` again without a list keeps the moves that are there, including those the person made in the
studio. When you change a world they already worked on, do that, unless they ask you for other moves.

## Looking

- `drawings.png`: every drawing, side by side. Does each look like what it is at a glance? Do the sides of
  one thing belong together in size, color and detail? Is the background see-through (gray squares)?
- `world.png`: the world from eight sides, from above, from low down and at night. Is anything floating, sunk, far
  too big or hidden behind something? Is there something to see from every side? Do lights glow at night?
- `film.png`: twelve moments of the film. Does the camera show what the person asked for?

## Their own video or 3D scene

If they already have a video made with code (HTML/HyperFrames or Remotion) or a `.glb` or `.gltf` scene, there is
nothing to draw: `KINEMA studio <their folder or file>` opens it with the same buttons. For writing a camera script
in the Kinema language itself, use the kinema tools, starting with `kinema_describe`.
