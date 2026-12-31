# Kinema for C++

Plays a compiled Kinema script in any C++ program. One header, `kinema.hpp`, C++17, standard
library only. Copy the header into your project.

```bash
npm run cli -- compile shot.kinema --v1 -o shot.ir.json
```

```cpp
#include "kinema.hpp"

kinema::Sampler movie = kinema::Sampler::fromFile("shot.ir.json");
kinema::Sample s = movie.sampleAt(1.5);     // seconds from the start
s.camera.position;                          // {x, y, z} in meters, y up
s.camera.target;                            // the point the camera looks at
s.camera.fov;                               // vertical field of view, degrees
s.objects.at("door").rotation;              // degrees about the vertical axis
s.objects.at("door").position;              // std::optional: empty when the script does not place it
s.lights.at("key").level;                   // percent
s.sounds.at("theme").playing;
```

`sampleAt` is a pure function of time: ask for any moment, in any order, from any thread once the
`Sampler` is built. `sampleFrame(frame, fps)` does the same by frame number. `duration()`,
`scenes()` and `events()` (cues and gates) describe the whole file. What you do with a state is
your program's business: set the camera of your own engine, raylib, SDL or OpenGL code, or write
keyframes. `Sampler::fromText` takes the JSON as a string, for programs that embed it.

Your world can differ from the script:

```cpp
kinema::Points anchors{{"door", {2, 1, 0}}};        // move a named place
kinema::Points places{{"prop", {1, 2, 3}}};         // where your world has an object the script does not place
auto movie = kinema::Sampler::fromFile("shot.ir.json", anchors, places);
```

A small command-line tool comes with it:

```bash
c++ -std=c++17 -O2 kinema_bake.cpp -o kinema_bake
./kinema_bake sample shot.ir.json 1.5
./kinema_bake bake shot.ir.json --fps 30 -o shot.baked.json
```

Kinema's axes are right-handed with +Y up, in meters. If your engine differs, convert where you
apply the state: the table is in [spec/v1.0/ADAPTERS.md](../../spec/v1.0/ADAPTERS.md) §1.

## Status

A level 2 adapter: it computes every value itself from the IR. It builds with no warnings under
`-Wall -Wextra -pedantic` (GCC 13 and Clang), passes the runtime conformance check (7 of 7
scripts) and agrees with the reference runtime at a second frame rate and with a changed world;
`npm test` runs this. It was also run once under the address and undefined-behaviour sanitizers
with no reports. Not tried with MSVC. It does not compile scripts, draws nothing and plays no
sound. It has not been used inside a real engine or project yet.
