# Kinema for Unity: skeleton

**Status: skeleton. This code has not been compiled or run.** It was written against the adapter protocol
([spec/v1.0/ADAPTERS.md](../../spec/v1.0/ADAPTERS.md)) without a Unity editor to hand. Treat it as a starting point for
whoever takes this adapter on, not as a working plugin.

`KinemaBakedPlayer.cs` is a baked-playback adapter (protocol level 1): it reads the output of
`kinema bake` and applies one blended row per frame to a camera and to the GameObjects, Lights and
AudioSources whose names the script declares.

Intended use: import the baked `.json` as a TextAsset, add the component to any GameObject, assign the
asset and a camera. Needs `com.unity.nuget.newtonsoft-json`.

Coordinates: a Kinema point (x, y, z) becomes the Unity point (x, y, -z); a turn of +a° becomes -a°.

## To make it a real adapter

1. Compile it in a Unity project and fix what does not build.
2. Run the runtime conformance check: play each file in `conformance/v1.0/baked/` and compare the
   camera, objects and lights with the rows, within the tolerances in `conformance/README.md`.
3. Decide how fades between scenes are drawn; the skeleton changes scene with a cut.
4. `GameObject.Find` does not see inactive objects; replace it with a lookup that suits the project.
