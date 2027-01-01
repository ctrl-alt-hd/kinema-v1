"""Kinema for Blender: turns baked Kinema tracks into keyframes.

    kinema bake shot.kinema --fps 24 -o shot.baked.json
    blender scene.blend --python kinema_blender.py -- shot.baked.json

or, from Python inside Blender:

    import kinema_blender
    report = kinema_blender.load("shot.baked.json")

It writes only to the scene camera and to the objects and lights the script
declares, which it finds by name. It creates no objects. Everything it cannot
do is listed in the report it returns, never skipped silently.

Kinema is right-handed with y up; Blender is right-handed with z up. A Kinema
point (x, y, z) is the Blender point (x, -z, y).
"""

import json
import math
import sys

import bpy
from mathutils import Matrix, Vector

bl_info = {
    "name": "Kinema baked tracks",
    "author": "The Kinema Authors",
    "version": (1, 0, 0),
    "blender": (4, 2, 0),
    "location": "File > Import > Kinema baked tracks (.json)",
    "description": "Keyframes the camera, objects and lights from a baked Kinema script",
    "category": "Import-Export",
}

FIRST_FRAME = 1


def to_blender(p):
    """Kinema (x, y, z), y up -> Blender (x, -z, y), z up."""
    return Vector((p[0], -p[2], p[1]))


def _key(owner, path, frame, constant=False):
    owner.keyframe_insert(data_path=path, frame=frame)
    if not constant:
        return
    action = owner.animation_data.action if owner.animation_data else None
    for curve in _curves(action):
        if curve.data_path == path:
            for point in curve.keyframe_points:
                if abs(point.co[0] - frame) < 1e-6:
                    point.interpolation = "CONSTANT"


def _curves(action):
    """F-curves of an action, for Blender versions with and without layered actions."""
    if action is None:
        return []
    if getattr(action, "fcurves", None) is not None and len(action.fcurves):
        return list(action.fcurves)
    found = []
    for layer in getattr(action, "layers", []):
        for strip in layer.strips:
            for bag in getattr(strip, "channelbags", []):
                found.extend(bag.fcurves)
    return found


def _linear(owner):
    """Rows are exact samples, so nothing between two rows should overshoot."""
    action = owner.animation_data.action if owner.animation_data else None
    for curve in _curves(action):
        for point in curve.keyframe_points:
            if point.interpolation != "CONSTANT":
                point.interpolation = "LINEAR"


def apply_baked(baked, scene=None, camera=None):
    """Keyframes `scene` from baked Kinema tracks. Returns a report dict."""
    if baked.get("format") != "kinema-baked" or not str(baked.get("version", "")).startswith("1."):
        raise ValueError("Not a Kinema baked-tracks file (format kinema-baked, version 1.x).")
    scene = scene or bpy.context.scene
    camera = camera or scene.camera
    if camera is None or camera.type != "CAMERA":
        raise ValueError("The scene has no camera. Add one, or pass camera=.")

    fps = float(baked["fps"])
    if abs(fps - round(fps)) < 1e-9:
        scene.render.fps, scene.render.fps_base = int(round(fps)), 1.0
    else:
        scene.render.fps, scene.render.fps_base = int(math.ceil(fps)), math.ceil(fps) / fps
    frame_of = lambda file_time: FIRST_FRAME + file_time * fps
    scene.frame_start = FIRST_FRAME
    scene.frame_end = int(math.ceil(frame_of(baked["duration"]) - 1e-9))

    report = {"frames": scene.frame_end - scene.frame_start + 1, "unbound": [], "markers": [], "notes": []}

    def mark(name, file_time):
        scene.timeline_markers.new(name, frame=int(round(frame_of(file_time))))
        report["markers"].append(name)

    # Bind every declared subject once, and remember how it was found.
    def bind(kind, wanted_type):
        bound = {}
        for name in sorted({n for s in baked["scenes"] for n in s[kind]}):
            obj = bpy.data.objects.get(name)
            if obj is None or (wanted_type and obj.type != wanted_type):
                report["unbound"].append(f"{kind[:-1]} {name}")
            else:
                bound[name] = obj
        return bound

    objects = bind("objects", None)
    lights = bind("lights", "LIGHT")
    for name in sorted({n for s in baked["scenes"] for n in s["sounds"]}):
        report["unbound"].append(f"sound {name}")
    if any(s["sounds"] for s in baked["scenes"]):
        report["notes"].append("Sounds are not played in Blender: each play and stop is a timeline marker.")
    if any(s["transition"]["type"] == "fade" for s in baked["scenes"]):
        report["notes"].append("Fades are not rendered: each is a timeline marker. Scenes change with a cut.")

    object_base = {n: (o.location.copy(), o.rotation_euler.z, o.hide_render, o.scale.copy()) for n, o in objects.items()}
    light_base = {n: o.data.energy for n, o in lights.items()}

    camera.rotation_mode = "QUATERNION"
    camera.data.sensor_fit = "VERTICAL"
    previous = None

    for s in baked["scenes"]:
        mark(s["name"], s["start"])
        if s["transition"]["type"] == "fade":
            mark(f"fade:{s['transition']['duration']}s", s["start"])
        first = frame_of(s["start"])
        frames = [frame_of(s["start"] + t) for t in s["times"]]

        for i, frame in enumerate(frames):
            position = to_blender(s["camera"]["position"][i])
            aim = to_blender(s["camera"]["target"][i]) - position
            camera.location = position
            # A Blender camera looks along its -Z with +Y up.
            quat = aim.to_track_quat("-Z", "Y")
            # In a scene with a loop the file says what is up in the picture.
            if "up" in s["camera"]:
                across = aim.cross(to_blender(s["camera"]["up"][i]))
                if across.length > 1e-6 * aim.length:
                    back, right = -aim.normalized(), across.normalized()
                    quat = Matrix((right, back.cross(right), back)).transposed().to_quaternion()
            if previous is not None and previous.dot(quat) < 0:
                quat.negate()
            previous = quat.copy()
            camera.rotation_quaternion = quat
            camera.data.lens = camera.data.sensor_height / 2 / math.tan(math.radians(s["camera"]["fov"][i]) / 2)
            _key(camera, "location", frame)
            _key(camera, "rotation_quaternion", frame)
            _key(camera.data, "lens", frame)

        for name, obj in objects.items():
            base_location, base_turn, base_hidden, base_scale = object_base[name]
            track = s["objects"].get(name)
            # A subject this scene does not declare is held as it was found, for the whole scene.
            rows = frames if track else [first]
            for i, frame in enumerate(rows):
                at = track["position"][i] if track else None
                obj.location = to_blender(at) if at is not None else base_location
                obj.rotation_euler.z = base_turn + (math.radians(track["rotation"][i]) if track else 0.0)
                # Size is a percentage of the size the object was found with.
                obj.scale = base_scale * (track["scale"][i] / 100.0 if track else 1.0)
                hidden = (not track["visible"][i]) if track else base_hidden
                obj.hide_render = hidden
                obj.hide_viewport = hidden
                _key(obj, "location", frame, constant=not track)
                _key(obj, "rotation_euler", frame, constant=not track)
                _key(obj, "scale", frame, constant=not track)
                _key(obj, "hide_render", frame, constant=True)
                _key(obj, "hide_viewport", frame, constant=True)

        for name, obj in lights.items():
            track = s["lights"].get(name)
            rows = frames if track else [first]
            for i, frame in enumerate(rows):
                obj.data.energy = light_base[name] * (track["level"][i] / 100.0 if track else 1.0)
                _key(obj.data, "energy", frame, constant=not track)

        for name, sound in s["sounds"].items():
            for play in sound["plays"]:
                mark(f"play:{name}", s["start"] + play["start"])
                if play["end"] is not None:
                    mark(f"stop:{name}", s["start"] + play["end"])

    for event in baked["events"]:
        mark(f"{event['type']}:{event['name']}", event["time"])

    for owner in [camera, camera.data, *objects.values(), *(o.data for o in lights.values())]:
        _linear(owner)
    scene.frame_set(FIRST_FRAME)
    return report


def load(path, scene=None, camera=None):
    with open(path, encoding="utf-8") as handle:
        return apply_baked(json.load(handle), scene=scene, camera=camera)


class IMPORT_SCENE_OT_kinema(bpy.types.Operator):
    bl_idname = "import_scene.kinema"
    bl_label = "Import Kinema baked tracks"
    bl_options = {"REGISTER", "UNDO"}

    filepath: bpy.props.StringProperty(subtype="FILE_PATH")
    filter_glob: bpy.props.StringProperty(default="*.json", options={"HIDDEN"})

    def execute(self, context):
        try:
            report = load(self.filepath, scene=context.scene)
        except (OSError, ValueError, KeyError) as error:
            self.report({"ERROR"}, f"Kinema: {error}")
            return {"CANCELLED"}
        for line in report["notes"]:
            self.report({"INFO"}, f"Kinema: {line}")
        if report["unbound"]:
            self.report({"WARNING"}, "Kinema: this scene has no " + ", ".join(report["unbound"]))
        return {"FINISHED"}

    def invoke(self, context, event):
        context.window_manager.fileselect_add(self)
        return {"RUNNING_MODAL"}


def _menu(self, context):
    self.layout.operator(IMPORT_SCENE_OT_kinema.bl_idname, text="Kinema baked tracks (.json)")


def register():
    bpy.utils.register_class(IMPORT_SCENE_OT_kinema)
    bpy.types.TOPBAR_MT_file_import.append(_menu)


def unregister():
    bpy.types.TOPBAR_MT_file_import.remove(_menu)
    bpy.utils.unregister_class(IMPORT_SCENE_OT_kinema)


if __name__ == "__main__":
    arguments = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if arguments:
        result = load(arguments[0])
        print(json.dumps(result, indent=2))
    else:
        register()
