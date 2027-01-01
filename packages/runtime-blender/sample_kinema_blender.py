"""Writes what Blender shows, in the baked-tracks form, for the runtime conformance check.

    python sample_kinema_blender.py <reference dir> <output dir>

For each reference file it imports the tracks into an empty Blender scene, then reads the state
Blender evaluates at every row (converted back to Kinema's axes) and writes it under the same name.
`tsx conformance/certify.ts runtime --samples <output dir> --without sounds` compares the two.
"""

import json
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kinema_blender  # noqa: E402
from test_kinema_blender import build_world, LIGHT_ENERGY  # noqa: E402


def to_kinema(v):
    """Blender (x, y, z), z up -> Kinema (x, z, -y), y up."""
    return [v[0], v[2], -v[1]]


def sample(baked):
    scene, camera = build_world(baked)
    turn = {o.name: o.rotation_euler.z for o in bpy.data.objects}
    size = {o.name: o.scale.x for o in bpy.data.objects}
    kinema_blender.apply_baked(baked, scene=scene)
    fps = baked["fps"]
    out = {"format": "kinema-baked", "version": baked["version"], "units": baked["units"], "fps": fps,
           "duration": baked["duration"], "scenes": [], "events": []}
    for index, s in enumerate(baked["scenes"]):
        row = {"name": s["name"], "start": s["start"], "end": s["end"], "transition": s["transition"], "times": s["times"],
               "camera": {"position": [], "target": [], "up": [], "fov": []},
               "objects": {n: {"position": [], "rotation": [], "scale": [], "visible": []} for n in s["objects"]},
               "lights": {n: {"level": []} for n in s["lights"]}, "sounds": {}}
        for i, t in enumerate(s["times"]):
            frame = kinema_blender.FIRST_FRAME + (s["start"] + t) * fps
            whole = math.floor(frame + 1e-6)
            scene.frame_set(whole, subframe=max(0.0, frame - whole))
            world = camera.matrix_world
            forward = world.to_quaternion() @ Vector((0, 0, -1))
            row["camera"]["position"].append(to_kinema(world.translation))
            row["camera"]["target"].append(to_kinema(world.translation + forward))
            row["camera"]["up"].append(to_kinema(world.to_quaternion() @ Vector((0, 1, 0))))
            row["camera"]["fov"].append(math.degrees(camera.data.angle_y))
            for name, track in s["objects"].items():
                obj = bpy.data.objects[name]
                # Where the script never places an object it stays where the world has it: null.
                row["objects"][name]["position"].append(None if track["position"][i] is None else to_kinema(obj.location))
                row["objects"][name]["rotation"].append(math.degrees(obj.rotation_euler.z - turn[name]))
                row["objects"][name]["scale"].append(obj.scale.x / size[name] * 100.0)
                row["objects"][name]["visible"].append(not obj.hide_render)
            for name in s["lights"]:
                row["lights"][name]["level"].append(bpy.data.objects[name].data.energy / LIGHT_ENERGY.get(name, 100.0) * 100.0)
        out["scenes"].append(row)
    # Cues and gates, read back from the timeline markers.
    by_frame = {}
    for marker in scene.timeline_markers:
        kind, _, name = marker.name.partition(":")
        if kind in ("cue", "wait"):
            by_frame.setdefault((kind, name), marker.frame)
    for event in baked["events"]:
        frame = by_frame.get((event["type"], event["name"]))
        if frame is not None and frame == round(kinema_blender.FIRST_FRAME + event["time"] * fps):
            out["events"].append(event)
    return out


if __name__ == "__main__":
    source, target = sys.argv[-2], sys.argv[-1]
    os.makedirs(target, exist_ok=True)
    for name in sorted(os.listdir(source)):
        if name.endswith(".baked.json"):
            with open(os.path.join(source, name), encoding="utf-8") as handle:
                result = sample(json.load(handle))
            with open(os.path.join(target, name), "w", encoding="utf-8") as handle:
                json.dump(result, handle)
            print("sampled", name)
