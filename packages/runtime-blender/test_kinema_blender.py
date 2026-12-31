"""Checks the Blender runtime against baked tracks, inside Blender's own Python.

    python test_kinema_blender.py <baked.json> [<baked.json> ...]

Needs the `bpy` module (pip install bpy), or run it with Blender:
    blender --background --python test_kinema_blender.py -- <baked.json>

For every row of every scene it sets the Blender frame and compares what
Blender evaluates (camera position, aim and field of view; object position,
turn and visibility; light energy) with the baked value.
"""

import json
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kinema_blender  # noqa: E402

TOLERANCE = 1e-4
LIGHT_ENERGY = {"key": 2.0, "rim": 40.0, "spot": 500.0}


def build_world(baked):
    """An empty scene holding a camera and everything the script declares."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    names = lambda kind: sorted({n for s in baked["scenes"] for n in s[kind]})
    for i, name in enumerate(names("objects")):
        obj = bpy.data.objects.new(name, None)
        obj.location = (10 + i, 20, 30)
        obj.rotation_euler.z = 0.25
        scene.collection.objects.link(obj)
    for name in names("lights"):
        data = bpy.data.lights.new(name, "POINT")
        data.energy = LIGHT_ENERGY.get(name, 100.0)
        scene.collection.objects.link(bpy.data.objects.new(name, data))
    return scene, camera


def check(path):
    with open(path, encoding="utf-8") as handle:
        baked = json.load(handle)
    scene, camera = build_world(baked)
    object_names = sorted({n for s in baked["scenes"] for n in s["objects"]})
    base = {n: (bpy.data.objects[n].location.copy(), bpy.data.objects[n].rotation_euler.z, bpy.data.objects[n].scale.copy()) for n in object_names}
    report = kinema_blender.apply_baked(baked, scene=scene)
    fps = baked["fps"]
    failures, rows = [], 0

    def near(label, actual, expected, tolerance=TOLERANCE):
        if abs(actual - expected) > tolerance:
            failures.append(f"{label}: {actual} != {expected}")

    for index, s in enumerate(baked["scenes"]):
        last_scene = index == len(baked["scenes"]) - 1
        for i, t in enumerate(s["times"]):
            # A scene owns [start, end): its last instant belongs to the next scene, except in the last scene.
            if i == len(s["times"]) - 1 and not last_scene:
                continue
            frame = kinema_blender.FIRST_FRAME + (s["start"] + t) * fps
            whole = math.floor(frame + 1e-6)
            scene.frame_set(whole, subframe=max(0.0, frame - whole))
            rows += 1
            where = f"{os.path.basename(path)} {s['name']} t={t}"

            position = kinema_blender.to_blender(s["camera"]["position"][i])
            world = camera.matrix_world
            for axis in range(3):
                near(f"{where} camera position[{axis}]", world.translation[axis], position[axis])
            aim = (kinema_blender.to_blender(s["camera"]["target"][i]) - position).normalized()
            forward = (world.to_quaternion() @ Vector((0, 0, -1))).normalized()
            # Blender stores 32-bit floats, so compare the angle between the two directions: under 0.01 degrees.
            near(f"{where} camera aim (deg)", math.degrees(math.atan2(forward.cross(aim).length, forward.dot(aim))), 0.0, 0.01)
            near(f"{where} fov", math.degrees(camera.data.angle_y), s["camera"]["fov"][i], 1e-3)
            # The camera stays level (no roll) whenever the view is not vertical.
            if abs(aim.z) < 0.999:
                right = world.to_quaternion() @ Vector((1, 0, 0))
                near(f"{where} camera roll", right.z, 0.0, 1e-5)

            for name, track in s["objects"].items():
                obj = bpy.data.objects[name]
                at = track["position"][i]
                expected = kinema_blender.to_blender(at) if at is not None else base[name][0]
                for axis in range(3):
                    near(f"{where} {name} position[{axis}]", obj.location[axis], expected[axis])
                near(f"{where} {name} turn", obj.rotation_euler.z, base[name][1] + math.radians(track["rotation"][i]))
                for axis in range(3):
                    near(f"{where} {name} scale[{axis}]", obj.scale[axis], base[name][2][axis] * track["scale"][i] / 100.0)
                if obj.hide_render != (not track["visible"][i]):
                    failures.append(f"{where} {name} visible: {not obj.hide_render} != {track['visible'][i]}")
            for name in object_names:
                if name not in s["objects"]:
                    obj = bpy.data.objects[name]
                    for axis in range(3):
                        near(f"{where} {name} (not in scene) position[{axis}]", obj.location[axis], base[name][0][axis])
            for name in LIGHT_ENERGY:
                if name in bpy.data.objects and name not in s["lights"]:
                    near(f"{where} light {name} (not in scene)", bpy.data.objects[name].data.energy, LIGHT_ENERGY[name])
            for name, track in s["lights"].items():
                energy = LIGHT_ENERGY.get(name, 100.0) * track["level"][i] / 100.0
                near(f"{where} light {name}", bpy.data.objects[name].data.energy, energy, max(TOLERANCE, energy * 1e-5))

    markers = {m.name: m.frame for m in scene.timeline_markers}
    for s in baked["scenes"]:
        if markers.get(s["name"]) != round(kinema_blender.FIRST_FRAME + s["start"] * fps):
            failures.append(f"{path}: scene marker {s['name']}")
    for event in baked["events"]:
        if f"{event['type']}:{event['name']}" not in markers:
            failures.append(f"{path}: marker for {event}")
    expected_end = math.ceil(kinema_blender.FIRST_FRAME + baked["duration"] * fps - 1e-9)
    if scene.frame_end != expected_end:
        failures.append(f"{path}: frame_end {scene.frame_end} != {expected_end}")
    sounds = sorted({f"sound {n}" for s in baked["scenes"] for n in s["sounds"]})
    if report["unbound"] != sounds:
        failures.append(f"{path}: unbound {report['unbound']} != {sounds}")
    return rows, failures, report


def check_operator_and_errors(path):
    """The import operator works headless, and bad input is refused with a reason."""
    failures = []
    with open(path, encoding="utf-8") as handle:
        baked = json.load(handle)
    build_world(baked)
    kinema_blender.register()
    try:
        if bpy.ops.import_scene.kinema(filepath=path) != {"FINISHED"}:
            failures.append("operator did not finish")
    finally:
        kinema_blender.unregister()
    for bad, reason in [({"format": "other"}, "Not a Kinema baked-tracks file")]:
        try:
            kinema_blender.apply_baked(bad)
            failures.append("accepted a file that is not baked tracks")
        except ValueError as error:
            if reason not in str(error):
                failures.append(f"unexpected message: {error}")
    scene, camera = build_world(baked)
    scene.camera = None
    try:
        kinema_blender.apply_baked(baked, scene=scene)
        failures.append("accepted a scene with no camera")
    except ValueError:
        pass
    # A world that lacks a declared subject is reported, not an error.
    scene, camera = build_world({"scenes": [{"objects": {}, "lights": {}}]})
    report = kinema_blender.apply_baked(baked, scene=scene)
    declared = sorted({f"{kind[:-1]} {n}" for s in baked["scenes"] for kind in ("objects", "lights") for n in s[kind]})
    if not set(declared) <= set(report["unbound"]):
        failures.append(f"missing subjects not reported: {report['unbound']}")
    return failures


if __name__ == "__main__":
    paths = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    if not paths:
        sys.exit("usage: test_kinema_blender.py <baked.json> ...")
    total, problems = 0, []
    for p in paths:
        rows, failures, report = check(p)
        total += rows
        problems += failures
        print(f"{'ok  ' if not failures else 'FAIL'} {os.path.basename(p)}: {rows} rows, {report['frames']} frames, "
              f"{len(report['markers'])} markers, unbound: {report['unbound'] or 'none'}")
    problems += check_operator_and_errors(paths[0])
    for line in problems[:40]:
        print("  ✗", line)
    print(f"Blender {bpy.app.version_string}: {total} rows checked, {len(problems)} failed")
    sys.exit(1 if problems else 0)
