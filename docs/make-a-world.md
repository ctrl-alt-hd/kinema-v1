# Make a world by asking for it

You say what you want to see. An AI draws it. You move the camera around it with buttons.

## With Claude Code

Add Kinema once. Type this in Claude Code:

```
/plugin install kinema --marketplace ctrl-alt-hd/kinema-v1
```

If your Claude Code is older and does not know that line, use these two:

```
/plugin marketplace add ctrl-alt-hd/kinema-v1
/plugin install kinema@kinema
```

You also need [Node.js](https://nodejs.org), version 20 or newer. Chrome, Edge or Chromium on your computer is a
plus: Claude then looks at its own drawings and fixes them before you see them.

Then ask, in your own words. Short is fine:

> Make me a Kinema world: a small island with a lighthouse, a house and a boat. I want the camera to go all
> the way around it, then up over the top.

The first time, Claude asks whether it may use Kinema and write files. Say yes.

Claude draws every side, places the drawings, adds the first camera moves, checks its work, and opens
Kinema Studio. That takes some minutes. Then it is yours: move things on the map, change the moves with
the buttons, and press **Save my video**.

That saves your film as a page: open `index.html` and click the picture to play it. For an MP4, ask Claude to
render it, or run `npx hyperframes render` in the folder.

More things you can say:

- "Make me a Kinema world: a snowy village street at night with lights in the windows."
- "Add a red car to my world and let it drive past the shop."
- "Make it get dark while the camera goes around."
- "Do a loop over the whole island."
- "Open my world again."
- "Open my own video in Kinema Studio."

## With another AI

Any AI that can write files can make the drawings. Copy this, and change the first line:

```text
Make a cutout world for Kinema Studio. The scene: A SMALL ISLAND WITH A LIGHTHOUSE, A HOUSE, TREES AND A BOAT.

Make a folder called my-world. Inside it, make a folder called art.

In art, draw each thing as its own SVG file:
- One thing per file, see-through background, no text. Give each <svg> a width, a height and a viewBox.
- Crop it tight. The bottom of the picture is where the thing touches the ground.
- The same style, colors and light direction in every drawing. Shade large shapes with gradients. No black outlines.
- Simple names: house.svg, tree.svg, boat.svg. That file is the front.

Draw more sides, so the camera can go around:
- Anything with a front and a back: add house-right.svg and house-back.svg. A left side is not needed: the
  right one is used, mirrored.
- "Right" means the right-hand side as seen by someone looking at the front.
- All sides of a thing at the same scale: a boat that is 300 high from the front is 300 high from the right.
- Everything that stands up: add a view from straight above, like tree-top.svg.
- Anything up in the air: add a view from straight below, like balloon-below.svg.
- Flat ground (an island, a road, a path): one drawing seen from straight above, with the near side at the bottom.
- A house with a slanted roof: front and back show the gable up to its point. The right side is only as high as
  the walls. The top is one half of the roof, with the ridge at the top of the picture.

For night, add files ending in -night, like house-night.svg and house-right-night.svg. The same size as the day
picture, with only the glowing parts (windows, lamps). Leave the rest see-through.

Do not draw the sky or the sea. Do not animate anything. Do not add camera moves. Do not make an index.html.
```

Then, from a [copy of this repository](../README.md#install):

1. Open the folder: `npm run studio -- path/to/my-world`
2. Add the drawings and place them on the map.
3. Add the camera moves with the buttons.
4. Press **Save my video**.

An AI that can run commands can do those steps too. These are the same ones the add-on for Claude uses:

```bash
npx kinema world check my-world               # what is wrong with the drawings and the world
npx kinema world places my-world              # what the camera moves can use
npx kinema world make my-world moves.json     # write the video
npx kinema world look my-world                # pictures of it from all sides, to check the work
```

The rules it follows are in [the add-on's instructions](../plugins/kinema/skills/world/SKILL.md). Any AI can read them.

## What to expect

- The drawings are as good as the AI that makes them. Ask for changes the way you would ask a person: "the boat
  is too small", "make the roof blue".
- It is a pop-up book, not a 3D model. Each side is a flat picture that changes over as the camera goes by.
  See [what it cannot do](../adapters/cutout/README.md#what-it-cannot-do).
- Claude Code in the cloud makes the world too, but the studio opens only on your own computer.
