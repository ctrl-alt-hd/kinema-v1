# Kinema for Python

Plays a compiled Kinema script in any Python program. One file, `kinema.py`, standard library
only, Python 3.8 or newer. Copy the file into your project.

```bash
npm run cli -- compile shot.kinema --v1 -o shot.ir.json
```

```python
import kinema

movie = kinema.load("shot.ir.json")
state = movie.sample_at(1.5)          # seconds from the start
state["camera"]["position"]           # [x, y, z] in meters, y up
state["camera"]["target"]             # the point the camera looks at
state["camera"]["fov"]                # vertical field of view, degrees
state["objects"]["door"]              # position (or None), rotation, scale, visible
state["lights"]["key"]["level"]       # percent
state["sounds"]["theme"]              # volume, playing, startedAt
```

`sample_at` is a pure function of time: ask for any moment, in any order. `sample_frame(frame,
fps)` does the same by frame number. `movie.duration`, `movie.scenes` and `movie.events` (cues and
gates) describe the whole file. What you do with a state is your program's business: set a camera
in pygame, Panda3D or Godot's Python, write keyframes, draw with matplotlib.

Your world can differ from the script:

```python
movie = kinema.load("shot.ir.json",
                    anchors={"door": [2, 1, 0]},            # move a named place
                    object_positions={"prop": [1, 2, 3]})   # where your world has an object the script does not place
```

From the command line:

```bash
python kinema.py sample shot.ir.json 1.5
python kinema.py bake shot.ir.json --fps 30 -o shot.baked.json
```

## Status

A level 2 adapter ([spec/v1.0/ADAPTERS.md](../../spec/v1.0/ADAPTERS.md)): it computes every value
itself from the IR. It passes the runtime conformance check (7 of 7 scripts) and agrees with the
reference runtime at a second frame rate and with a changed world; `npm test` runs this. It does
not compile scripts: that is the compiler's job. It draws nothing and plays no sound: it tells
your program what the state is. It has not been used inside a real project yet.
