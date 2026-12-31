# Kinema for Unreal Engine: skeleton

**Status: skeleton. This code has not been compiled or run.** It was written against the adapter protocol
([spec/v1.0/ADAPTERS.md](../../spec/v1.0/ADAPTERS.md)) without Unreal Engine to hand. Treat it as a starting point for
whoever takes this adapter on, not as a working plugin.

`UKinemaBakedPlayerComponent` is a baked-playback adapter (protocol level 1): it reads the output of
`kinema bake` and applies one blended row per tick to a camera actor and to the actors whose names the
script declares (their light and audio components for lights and sounds).

Intended use: add both files to a module that depends on `Json`, add the component to any actor, set
`BakedFile` and `Camera`.

Coordinates: a Kinema point (x, y, z) in meters becomes the Unreal point (-z, x, y) × 100 in
centimeters, so a camera with no look-at target faces +X. A turn of +a° becomes -a° of yaw. Field of
view is converted from vertical to horizontal with the camera's aspect ratio.

## To make it a real adapter

1. Build it in an Unreal project and fix what does not compile.
2. Run the runtime conformance check: play each file in `conformance/v1.0/baked/` and compare the
   camera, objects and lights with the rows, within the tolerances in `conformance/README.md`.
3. Decide how fades between scenes are drawn; the skeleton changes scene with a cut.
4. A Sequencer exporter (a Level Sequence with one key per row) would suit offline rendering better than
   a ticking component.
