# Kinema for After Effects: skeleton

**Status: skeleton. This script has not been run in After Effects.** It was written against the adapter
protocol ([spec/v1.0/ADAPTERS.md](../../spec/v1.0/ADAPTERS.md)) without After Effects to hand. Treat it as a starting point
for whoever takes this adapter on, not as a working script.

`kinema_import.jsx` is a baked-import adapter (protocol level 1): it reads the output of `kinema bake`
and writes one keyframe per row on a new two-node camera, and on the 3D layers and light layers whose
names the script declares. Scenes, cues and waits become composition markers.

Coordinates: a Kinema point (x, y, z) in meters becomes (cx + 100x, cy − 100y, −100z) in pixels, where
(cx, cy) is the centre of the composition. Change `PIXELS_PER_METER` at the top of the script to rescale.

Not imported: sounds, fades between scenes (a cut is used), and waits (a marker only).

## To make it a real adapter

1. Run it in After Effects and fix what fails; the property match names are from memory.
2. Check the camera against `conformance/v1.0/baked/`: at each row's time, the camera's position, point
   of interest and angle of view should match within the tolerances in `conformance/README.md`.
3. Keying the light's intensity reads its value at import time as 100 %; confirm that is the right base.
