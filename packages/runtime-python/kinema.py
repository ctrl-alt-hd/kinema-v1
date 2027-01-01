"""Kinema for Python: plays a compiled Kinema script. One file, standard library only.

A compiled script (`kinema compile shot.kinema -o shot.ir.json`) is a function from time to
state: where the camera is, and how each object, light and sound stands. This module is that
function. What you do with the state is up to your program: move a camera in a game engine, draw a
frame, write keyframes.

    import kinema
    movie = kinema.load("shot.ir.json")
    state = movie.sample_at(1.5)            # seconds
    state["camera"]["position"]             # [x, y, z] in meters, y up
    state["camera"]["target"]               # the point it looks at
    state["camera"]["fov"]                  # vertical field of view, degrees
    state["objects"]["door"]                # position (or None), rotation, scale, visible

    python kinema.py bake shot.ir.json --fps 30 -o shot.baked.json

This is a level 2 adapter (spec/ADAPTERS.md): it computes every value itself from the IR, with
the arithmetic of the reference runtime (packages/runtime, packages/compiler/src/geometry.ts).
"""

import json
import math
import sys

__all__ = ["load", "Sampler"]

MIN_DISTANCE = 0.1
ORBIT_MAX_ELEVATION = 89.9  # degrees: an orbit stops this close to straight above or below
FOV_MIN, FOV_MAX = 10.0, 120.0
UP = (0.0, 1.0, 0.0)
FORWARD = (0.0, 0.0, -1.0)  # with nothing to look at, the camera faces -Z

EASINGS = {
    "smoothstep": lambda t: t * t * (3 - 2 * t),
    "linear": lambda t: t,
    "ease-in": lambda t: t * t * t,
    "ease-out": lambda t: 1 - (1 - t) ** 3,
    "snap": lambda t: 1.0 if t > 0 else 0.0,
}


# ---- vectors -------------------------------------------------------------------------------

def _sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def _add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def _scale(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def _dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def _cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def _length(a): return math.sqrt(_dot(a, a))
def _lerp(a, b, u): return a + (b - a) * u
def _lerp3(a, b, u): return (_lerp(a[0], b[0], u), _lerp(a[1], b[1], u), _lerp(a[2], b[2], u))


def _normalize(a):
    l = _length(a)
    return (0.0, 0.0, 0.0) if l < 1e-9 else _scale(a, 1 / l)


def _rotate_y(v, degrees):
    """Turns v about the vertical axis: counter-clockwise seen from above."""
    r = math.radians(degrees)
    c, s = math.cos(r), math.sin(r)
    return (v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c)


def _orbit(move, position, center, u):
    """Around the vertical axis through center, and over the top; the distance to center never changes."""
    angle = move["angle"] if "angle" in move else move["rate"] * move["duration"]
    direction = move.get("direction", "right")
    climb = {"up": angle, "down": -angle}.get(direction, move.get("climb", 0))
    turn = {"up": 0, "down": 0, "left": -angle}.get(direction, angle)
    v = _sub(position, center)
    if climb == 0:
        return _add(center, _rotate_y(v, turn * u))
    start = math.degrees(math.atan2(v[1], math.hypot(v[0], v[2])))
    end = max(-ORBIT_MAX_ELEVATION, min(ORBIT_MAX_ELEVATION, start + climb))
    elevation = math.radians(_lerp(start, end, u))
    heading = math.atan2(v[0], v[2]) + math.radians(turn * u)
    r = _length(v)
    level = r * math.cos(elevation)
    return _add(center, (level * math.sin(heading), r * math.sin(elevation), level * math.cos(heading)))


def _rotate_about(v, axis, degrees):
    r = math.radians(degrees)
    c, s = math.cos(r), math.sin(r)
    return _add(_add(_scale(v, c), _scale(_cross(axis, v), s)), _scale(axis, _dot(axis, v) * (1 - c)))


def _upright_up(position, look_at):
    """What is up in the picture of an upright camera. Straight down that is -z, straight up +z."""
    back = _normalize(_sub(position, look_at))
    if _length(back) < 1e-9:
        return UP
    across = _normalize(_cross(UP, back))
    return _normalize(_cross(back, (1.0, 0.0, 0.0) if _length(across) < 1e-9 else across))


def _loop(move, position, look_at, center, u):
    """The whole camera turns around center as one piece, along the circle that passes straight above it."""
    v = _sub(position, center)
    heading = math.atan2(v[0], v[2])
    axis = (-math.cos(heading), 0.0, math.sin(heading))
    def turn(w): return _rotate_about(w, axis, (360 if move["direction"] == "up" else -360) * u)
    return _add(center, turn(v)), _add(center, turn(_sub(look_at, center))), turn(_upright_up(position, look_at))


def _tilt(position, look_at, degrees):
    distance = _length(_sub(look_at, position))
    direction = _normalize(_sub(look_at, position))
    if _length(direction) < 1e-9:
        return look_at
    right = _normalize(_cross(direction, (0.0, 1.0, 0.0)))
    r = math.radians(degrees)
    c, s = math.cos(r), math.sin(r)
    turned = _add(_add(_scale(direction, c), _scale(_cross(right, direction), s)), _scale(right, _dot(right, direction) * (1 - c)))
    return _add(position, _scale(_normalize(turned), distance))


def _right_of(position, look_at):
    forward = _sub(look_at, position) if look_at is not None else FORWARD
    right = _normalize(_cross(forward, (0.0, 1.0, 0.0)))
    return (1.0, 0.0, 0.0) if _length(right) < 1e-9 else right


def _shake_offset(amplitude, seconds, duration):
    if seconds <= 0 or seconds >= duration:
        return (0.0, 0.0, 0.0)
    envelope = math.sin(math.pi * seconds / duration)
    def wave(hz, phase): return amplitude * envelope * math.sin(2 * math.pi * hz * seconds + phase)
    return (wave(7, 0), wave(9, 1), wave(5, 2))


# ---- the camera ----------------------------------------------------------------------------

def _advance(move, state, points, u):
    """The camera `u` of the way (0 to 1, already eased) through `move`, starting from `state`.
    A state is (position, look_at or None, fov, up). Up is +y except during a loop."""
    position, look_at, fov, up = state
    kind = move["type"]
    amount = move.get("rate", 0) * move["duration"] * u
    if kind == "cut":
        if u <= 0:
            return state
        return (points[move["target"]], points[move["lookAt"]] if move.get("lookAt") else look_at, fov, up)
    if kind == "orbit":
        return (_orbit(move, position, points[move["around"]], u), look_at, fov, up)
    if kind == "loop":
        if look_at is None or u <= 0 or u >= 1:
            return state  # it ends exactly where it began
        position, look_at, up = _loop(move, position, look_at, points[move["around"]], u)
        return (position, look_at, fov, up)
    if kind in ("push_in", "pull_out"):
        if look_at is None:
            return state
        d = _length(_sub(position, look_at))
        if d < 1e-9:
            return state
        fraction = move["rate"] * move["duration"]
        start = max(d, MIN_DISTANCE)
        end = max(start * (1 - fraction) if kind == "push_in" else start * (1 + fraction), MIN_DISTANCE)
        away = _normalize(_sub(position, look_at))
        return (_add(look_at, _scale(away, start + (end - start) * u)), look_at, fov, up)
    if kind == "pan":
        if look_at is None:
            return state
        angle = amount if move["direction"] == "left" else -amount
        return (position, _add(position, _rotate_y(_sub(look_at, position), angle)), fov, up)
    if kind == "tilt":
        if look_at is None:
            return state
        return (position, _tilt(position, look_at, amount if move["direction"] == "up" else -amount), fov, up)
    if kind == "zoom":
        change = move["rate"] * move["duration"] * (-1 if move["direction"] == "in" else 1)
        end = max(FOV_MIN, min(FOV_MAX, fov + change))
        return (position, look_at, fov + (end - fov) * u, up)
    if kind in ("fly_to", "rise_to", "descend_to"):
        if move.get("lookAt"):  # the point it looks at travels in a straight line too
            look_at = _lerp3(look_at if look_at is not None else _add(position, FORWARD), points[move["lookAt"]], u)
        return (_lerp3(position, points[move["target"]], u), look_at, fov, up)
    if kind == "fall_to":
        # From rest under gravity: distance grows with the square of time.
        return (_lerp3(position, points[move["target"]], u * u), look_at, fov, up)
    if kind == "slide":
        offset = _scale(_right_of(position, look_at), amount if move["direction"] == "right" else -amount)
        return (_add(position, offset), _add(look_at, offset) if look_at is not None else None, fov, up)
    return state  # hold, shake


def _lane(actions, initial, step):
    """Actions in start order on one channel, each continuing from the state the one before left."""
    starts = [initial]
    for a in actions:
        starts.append(step(a, starts[-1], 1.0))

    def at(t):
        i = 0
        # Every action that has ended by t counts in full, so an instant at time T is in effect at T.
        while i < len(actions) and t >= actions[i]["end"]:
            i += 1
        if i == len(actions):
            return starts[i]
        a = actions[i]
        if t <= a["start"]:
            return starts[i]
        return step(a, starts[i], EASINGS[a.get("ease", "linear")]((t - a["start"]) / a["duration"]))
    return at


def _point(value, name):
    p = (value["x"], value["y"], value["z"]) if isinstance(value, dict) else tuple(value[:3])
    if len(p) != 3 or not all(isinstance(n, (int, float)) and math.isfinite(n) for n in p):
        raise ValueError('Kinema: anchor "%s" is not a finite [x, y, z] point.' % name)
    return (float(p[0]), float(p[1]), float(p[2]))


def _scene_sampler(scene, anchors, object_positions):
    points = {name: _point(v, name) for name, v in scene["anchors"].items()}
    for name, v in anchors.items():
        if name in points:
            points[name] = _point(v, name)

    def need(name):
        if name is not None and name not in points:
            raise ValueError('Kinema: scene "%s" references unknown anchor "%s".' % (scene["name"], name))

    camera = scene["camera"]
    need(camera["start"]["position"])
    need(camera["start"].get("lookAt"))
    for m in camera["moves"]:
        for key in ("around", "target", "lookAt"):
            need(m.get(key))

    initial = (points[camera["start"]["position"]],
               points[camera["start"]["lookAt"]] if camera["start"].get("lookAt") else None, float(camera["fov"]), UP)
    def step(m, state, u): return _advance(m, state, points, u)
    # Where the camera is and what it looks at is one channel; the lens is another; shakes ride on top.
    pose = _lane([m for m in camera["moves"] if m["type"] not in ("zoom", "hold", "shake")], initial, step)
    lens = _lane([m for m in camera["moves"] if m["type"] == "zoom"], initial, step)
    shakes = [m for m in camera["moves"] if m["type"] == "shake"]

    def shake(t):
        for m in shakes:
            if m["start"] < t < m["end"]:
                return _shake_offset(m["amplitude"], t - m["start"], m["duration"])
        return (0.0, 0.0, 0.0)

    def object_lanes(name, o):
        if o.get("at") is not None:
            need(o["at"])
        for a in o["actions"]:
            if a["type"] in ("move_to", "drop_to"):
                need(a["target"])
        world = object_positions.get(name)
        start = points[o["at"]] if o.get("at") is not None else (_point(world, name) if world is not None else None)
        def of(*kinds): return [a for a in o["actions"] if a["type"] in kinds]

        def position(a, at, u):
            if a["type"] == "bounce":
                if at is None or u >= 1:
                    return at
                return (at[0], at[1] + a["height"] * (1 - u) * abs(math.sin(math.pi * a["hops"] * u)), at[2])
            along = u * u if a["type"] == "drop_to" else u  # a drop starts from rest
            if at is None:
                # With no known start an object cannot travel: it is at its target when the move ends.
                return points[a["target"]] if u >= 1 else None
            return _lerp3(at, points[a["target"]], along)

        def rotation(a, degrees, u):
            if a["type"] == "wobble":
                return degrees + (a["angle"] * (1 - u) * math.sin(2 * math.pi * a["swings"] * u) if u < 1 else 0.0)
            return degrees + a["rate"] * a["duration"] * u

        return (
            _lane(of("move_to", "drop_to", "bounce"), start, position),
            _lane(of("spin", "wobble"), 0.0, rotation),
            _lane(of("scale"), 100.0, lambda a, _was, u: _lerp(a["from"], a["to"], u)),
            _lane(of("show", "hide"), bool(o["visible"]), lambda a, was, u: (a["type"] == "show") if u >= 1 else was),
        )

    objects = {name: object_lanes(name, o) for name, o in scene.get("objects", {}).items()}
    lights = {name: _lane(l["actions"], float(l["level"]), lambda a, _was, u: _lerp(a["from"], a["to"], u))
              for name, l in scene.get("lights", {}).items()}
    sounds = {name: (
        _lane([a for a in s["actions"] if a["type"] == "volume"], float(s["volume"]), lambda a, _was, u: _lerp(a["from"], a["to"], u)),
        _lane([a for a in s["actions"] if a["type"] in ("play", "stop")], None,
              lambda a, was, u: (a["start"] if a["type"] == "play" else None) if u >= 1 else was),
    ) for name, s in scene.get("sounds", {}).items()}

    def at(t):
        position, look_at, _, up = pose(t)
        out = {
            "camera": {
                "position": list(_add(position, shake(t))),
                "target": list(look_at if look_at is not None else _add(position, FORWARD)),
                "up": list(up),
                "fov": lens(t)[2],
            },
            "objects": {}, "lights": {}, "sounds": {},
        }
        for name, (where, turn, size, visible) in objects.items():
            p = where(t)
            out["objects"][name] = {"position": list(p) if p is not None else None, "rotation": turn(t), "scale": size(t), "visible": visible(t)}
        for name, level in lights.items():
            out["lights"][name] = {"level": level(t)}
        for name, (volume, started) in sounds.items():
            since = started(t)
            out["sounds"][name] = {"volume": volume(t), "playing": since is not None, "startedAt": since}
        return out
    return at


class Sampler:
    """A compiled Kinema script, ready to be asked for its state at any time.

    `anchors` moves named places ({"door": [x, y, z]}); timing stays as compiled. `object_positions`
    says where your world has the objects that the script does not place.
    """

    def __init__(self, ir, anchors=None, object_positions=None):
        if not isinstance(ir, dict) or ir.get("language") != "kinema" or "scenes" not in ir:
            raise ValueError("Kinema: this is not compiled Kinema (run: kinema compile file.kinema).")
        self._ir = ir
        self._scenes = self._ir["scenes"]
        self._samplers = [_scene_sampler(s, anchors or {}, object_positions or {}) for s in self._scenes]
        self.duration = float(self._ir["duration"])
        self.scenes = [{"name": s["name"], "start": s["start"], "end": s["end"]} for s in self._scenes]
        #: Cues and gates in file time, in the order the script has them.
        self.events = [{"type": e["type"], "name": e["name"], "scene": s["name"], "time": s["start"] + e["time"]}
                       for s in self._scenes for e in s.get("events", [])]

    def sample_at(self, seconds):
        """The state at a time in the whole file. Times before the start or after the end are held."""
        t = min(max(seconds, 0.0), self.duration) if math.isfinite(seconds) else 0.0
        i = 0
        # A scene owns its start but not its end; the last scene also owns the final instant.
        while i < len(self._scenes) - 1 and t >= self._scenes[i]["end"]:
            i += 1
        return self.sample_scene(i, t - self._scenes[i]["start"])

    def sample_frame(self, frame, fps):
        return self.sample_at(frame / fps)

    def sample_scene(self, index, seconds):
        """The state of one scene at a time counted from that scene's own start."""
        scene = self._scenes[index]
        t = min(max(seconds, 0.0), scene["duration"]) if math.isfinite(seconds) else 0.0
        out = {"sceneIndex": index, "scene": scene["name"], "sceneTime": t}
        out.update(self._samplers[index](t))
        fade = scene["transition"]["type"] == "fade" and t < scene["transition"]["duration"]
        out["transition"] = {"type": "fade", "progress": t / scene["transition"]["duration"]} if fade else None
        return out

    def bake(self, fps=30.0):
        """The whole script as rows at a fixed frame rate: the baked-tracks form (spec/ADAPTERS.md)."""
        if not (0 < fps <= 1000):
            raise ValueError("Kinema: fps must be a number from just above 0 to 1000.")
        def r6(n): return round(n * 1e6) / 1e6
        def r3(v): return [r6(v[0]), r6(v[1]), r6(v[2])]
        scenes = []
        for index, scene in enumerate(self._scenes):
            # The frame grid belongs to the file; each scene also gets its own first and last instant.
            times = [0]
            k = math.floor(scene["start"] * fps + 1e-9) + 1
            while k / fps < scene["end"] - 1e-9:
                local = r6(k / fps - scene["start"])
                if local > 1e-9:
                    times.append(local)
                k += 1
            if scene["duration"] > 1e-9:
                times.append(scene["duration"])
            rows = [self.sample_scene(index, t) for t in times]
            sounds = {}
            for name, s in scene.get("sounds", {}).items():
                plays = []
                for a in s["actions"]:
                    if a["type"] == "play":
                        if plays and plays[-1]["end"] is None:
                            plays[-1]["end"] = a["start"]
                        plays.append({"start": a["start"], "end": None})
                    elif a["type"] == "stop" and plays and plays[-1]["end"] is None:
                        plays[-1]["end"] = a["start"]
                sounds[name] = {"volume": [r6(x["sounds"][name]["volume"]) for x in rows], "plays": plays}
            scenes.append({
                "name": scene["name"], "start": scene["start"], "end": scene["end"], "transition": scene["transition"], "times": times,
                "camera": {"position": [r3(x["camera"]["position"]) for x in rows], "target": [r3(x["camera"]["target"]) for x in rows],
                           **({"up": [r3(x["camera"]["up"]) for x in rows]} if any(m["type"] == "loop" for m in scene["camera"]["moves"]) else {}),
                           "fov": [r6(x["camera"]["fov"]) for x in rows]},
                "objects": {name: {
                    "position": [r3(x["objects"][name]["position"]) if x["objects"][name]["position"] is not None else None for x in rows],
                    "rotation": [r6(x["objects"][name]["rotation"]) for x in rows],
                    "scale": [r6(x["objects"][name]["scale"]) for x in rows],
                    "visible": [x["objects"][name]["visible"] for x in rows],
                } for name in scene.get("objects", {})},
                "lights": {name: {"level": [r6(x["lights"][name]["level"]) for x in rows]} for name in scene.get("lights", {})},
                "sounds": sounds,
            })
        return {"format": "kinema-baked", "version": "1.0.0",
                "units": {"length": "m", "angle": "deg", "up": "+y", "handedness": "right", "level": "%"},
                "fps": fps, "duration": self._ir["duration"], "scenes": scenes,
                "events": [{**e, "time": r6(e["time"])} for e in self.events]}


def load(path, anchors=None, object_positions=None):
    """Reads a compiled script from a file (`kinema compile file.kinema -o file.ir.json`)."""
    with open(path, encoding="utf-8") as handle:
        return Sampler(json.load(handle), anchors, object_positions)


def _main(argv):
    usage = ("Usage: python kinema.py bake <file.ir.json> [--fps N] [-o out.json] [--anchor NAME X Y Z] [--place OBJECT X Y Z]\n"
             "       python kinema.py sample <file.ir.json> <seconds>\n"
             "--anchor moves a named place. --place says where your world has an object the script does not place.")
    if len(argv) < 2 or argv[0] not in ("bake", "sample") or (argv[0] == "sample" and len(argv) < 3):
        print(usage, file=sys.stderr)
        return 2
    anchors, places = {}, {}
    for flag, into in (("--anchor", anchors), ("--place", places)):
        for i, word in enumerate(argv):
            if word == flag:
                into[argv[i + 1]] = [float(n) for n in argv[i + 2:i + 5]]
    movie = load(argv[1], anchors, places)
    if argv[0] == "sample":
        print(json.dumps(movie.sample_at(float(argv[2])), indent=2))
        return 0
    fps = float(argv[argv.index("--fps") + 1]) if "--fps" in argv else 30.0
    text = json.dumps(movie.bake(fps))
    if "-o" in argv:
        with open(argv[argv.index("-o") + 1], "w", encoding="utf-8") as handle:
            handle.write(text + "\n")
    else:
        print(text)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(_main(sys.argv[1:]))
    except (ValueError, KeyError, OSError) as problem:
        print(problem, file=sys.stderr)
        sys.exit(1)
