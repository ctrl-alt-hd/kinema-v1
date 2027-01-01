# Kinema for flat and layered videos (2D and 2.5D)

Most coded videos are not 3D scenes. They are a flat picture, or a stack of layers, drawn in a
web page and animated on a timeline. This adapter puts a Kinema camera over that picture. It
opens two kinds of video today: **HTML videos** (HyperFrames projects) and **Remotion projects**.

- **2D**: the whole video is one picture. The camera can go closer to a spot, travel across the
  picture, zoom, slide, fall, rise, shake and jump.
- **2.5D**: the top-level parts of the video are layers. Give each a depth (far back, back,
  where it is, forward, very close). When the camera moves, near layers slide more than far ones.
  From the starting view the video looks exactly as it did before. Layers keep their stacking
  order: a far layer is never hidden behind a background that was drawn under it.
- **Turning**: the camera can go around a place, look left, right, up and down, and stand off to one
  side, up high or down low. See [Turning the camera](#turning-the-camera).
- **Moving the parts themselves**: each top-level part of the video is also a thing the script
  can move, drop, bounce, wobble, spin, grow, shrink, hide and show. "Move the sun to the top
  left corner" sends its middle to that point of the picture.
- **3D** scenes: the same studio opens a `.glb` or `.gltf` file. See
  [adapters/gltf](../gltf/README.md#your-own-3d-scene).
- **All the way around with flat drawings**: a cutout world. See [adapters/cutout](../cutout/README.md).

It is the same Kinema script, the same compiler and the same sampler as everywhere else. The
picture lies on the plane z = 0 and is 2 meters tall. Unless a script turns the camera, it looks at
a point far behind the picture, so moving it never turns it.

## Use it with buttons

```
npm run studio -- path/to/my-video
```

`my-video` is the folder of an HTML video (it holds `index.html`) or of a Remotion project. Open
the address it prints. Your video is on the right; the buttons are on the left. Add moves, pick
spots by clicking on the video, set layer depths, press **Save into my video**. Then render the
video the way you always do. The moves are in it.

Everything is written into `my-video/kinema/`:

| File | What it is |
|---|---|
| `camera.kinema` | the script, readable and editable |
| `camera.json` | what the studio needs to open your steps again |
| `camera.js` | HTML videos: one small file that plays the camera in the video's page |
| `KinemaCamera.js`, `kinema-runtime.js`, `KinemaCamera.d.ts` | Remotion: the same camera as a wrapper for your video's component |

and one small edit switches the camera on:

- **HTML video**: one `<script src="kinema/camera.js" data-kinema>` line in `index.html`.
- **Remotion**: `component={MyVideo}` on your `<Composition>` becomes
  `component={withKinemaCamera(MyVideo)}`, plus its import line. If the studio cannot find that
  place with certainty it changes nothing and tells you the one line to change.

**Take the camera moves out** undoes that edit. Your video's own code is not changed otherwise.

## Turning the camera

Layers with a depth shift against each other when the camera goes around them, as real things do.
Each layer itself is flat, so this works for part of the way round:

- **Up to about 45 degrees to a side** looks good; how far exactly depends on where the camera stands and
  how deep the background is. The studio says from which moment it is too far.
- **The edges stay out of sight.** A turned camera soon looks past the edge of a picture. In a script that
  turns the camera, the view zooms in just enough to hide it, at most four times. So a turned shot is
  closer than the same shot straight on. A script that never turns the camera is not changed.
- To circle a place or look from the side, the camera must look at a point of the picture. The studio sets
  that for you when you add such a step ("and looks at").
- All the way around, or straight down from above, would need drawings of the other sides. Kinema does not
  swap drawings by angle.

## What a video needs

- **HTML**: a root element with `data-composition-id`, `data-width` and `data-height`, and a
  paused GSAP timeline in `window.__timelines[<id>]` (the HyperFrames convention). Layers are the
  root's direct children.
- **Remotion**: `npm install` done in the project (the studio builds the preview with the
  project's own `@remotion/bundler`), and the entry in `src/index.ts`. Layers are the direct
  children of your component's top element. A project with several compositions gets a
  drop-down; one camera is saved per project.

## Limits

- The things that can be moved are the top-level parts of the video (the same parts that can be
  layers). A part inside another part cannot be picked on its own, and nothing is restyled.
- A part's move is added on top of its own animation. If the video already moves the part, it
  ends up where both together put it, not exactly on the spot you chose. Where a part starts is
  measured at the first frame of the video.
- A flat picture has no depth and no side view, so a part's position counts only across and up
  the picture, and "spin" and "wobble" turn it in the picture like a wheel (counter-clockwise),
  about its own turning point. A hidden part is drawn at size 0.
- The parts are moved with the CSS properties `translate`, `scale` and `rotate`. A video that
  sets those same properties on a top-level part itself will have them replaced.
- Lights and sounds in a script do nothing here.
- The camera turns only part of the way round ([why](#turning-the-camera)), and does not roll.
- A video whose root uses its own CSS `transform` will have it replaced while the camera is on.
- The Remotion preview starts the video the way Remotion's own renderer does, which is not a
  public interface and has changed between versions. It was tried by hand with Remotion 4.0.0,
  4.0.100, 4.0.200, 4.0.300, 4.0.400, 4.0.500, 4.0.552 and 4.0.553 (React 18 and 19): each
  opened, played its sound, saved, and rendered frames that match the preview. Remotion 3 is
  refused with a plain message. A future Remotion may need a change here. The saved camera
  itself uses only Remotion's public hooks.
- Sound in the Remotion preview is the video's own `<Audio>` (and the sound of its `<Video>`),
  played by the studio in step with the frame shown, within about a tenth of a second. Looping,
  pitch changes and volumes above 100% are not reproduced; the render is not affected.
- Checked with one HTML test video rendered by HyperFrames 0.10.82 and one Remotion test video
  (one tone as its sound) in the versions above. Nobody has listened to the Remotion sound: the
  check reads that it is playing, at what volume and at what moment.
  Moving parts was checked on the same two test videos: the saved HTML video on its own and a
  HyperFrames render show the part where the preview has it, and so do Remotion 4.0.0 and
  4.0.553 renders. Other tools have not been tried.
