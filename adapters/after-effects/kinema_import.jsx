// Kinema for After Effects: skeleton. NOT RUN IN AFTER EFFECTS. See README.md in this folder.
//
// File > Scripts > Run Script File..., with a composition open. Reads baked
// Kinema tracks (`kinema bake`) and keyframes a two-node camera, plus the 3D
// layers and light layers whose names the script declares.
//
// Kinema is right-handed, y up, meters. A composition is in pixels with y
// down and z away from the viewer: a Kinema point (x, y, z) becomes
// (cx + x * scale, cy - y * scale, -z * scale), with (cx, cy) the centre of
// the composition and `scale` in pixels per meter.

(function kinemaImport() {
    var PIXELS_PER_METER = 100;

    var comp = app.project.activeItem;
    if (!(comp && comp instanceof CompItem)) { alert("Kinema: open a composition first."); return; }
    var file = File.openDialog("Kinema baked tracks (.json)", "*.json");
    if (!file) return;
    file.open("r");
    var text = file.read();
    file.close();
    // ExtendScript has no JSON object in older versions; baked tracks are plain JSON written by `kinema bake`.
    var baked = (typeof JSON !== "undefined") ? JSON.parse(text) : eval("(" + text + ")");
    if (baked.format !== "kinema-baked") { alert("Kinema: not a baked-tracks file."); return; }

    function point(p) {
        return [comp.width / 2 + p[0] * PIXELS_PER_METER, comp.height / 2 - p[1] * PIXELS_PER_METER, -p[2] * PIXELS_PER_METER];
    }
    function layerNamed(name) {
        for (var i = 1; i <= comp.numLayers; i++) if (comp.layer(i).name === name) return comp.layer(i);
        return null;
    }

    app.beginUndoGroup("Import Kinema baked tracks");
    comp.duration = Math.max(comp.duration, baked.duration);
    var unbound = [];

    var camera = comp.layers.addCamera("Kinema camera", [comp.width / 2, comp.height / 2]);
    var position = camera.property("Position");
    var interest = camera.property("Point of Interest");
    var roll = camera.property("Z Rotation");
    var zoom = camera.property("ADBE Camera Options Group").property("ADBE Camera Zoom");

    for (var s = 0; s < baked.scenes.length; s++) {
        var scene = baked.scenes[s];
        var lastScene = s === baked.scenes.length - 1;
        comp.markerProperty.setValueAtTime(scene.start, new MarkerValue(scene.name));

        for (var k = 0; k < scene.times.length; k++) {
            // A scene owns [start, end): its last row gives way to the next scene's first.
            if (k === scene.times.length - 1 && !lastScene && scene.times.length > 1) continue;
            var t = scene.start + scene.times[k];
            position.setValueAtTime(t, point(scene.camera.position[k]));
            interest.setValueAtTime(t, point(scene.camera.target[k]));
            // A camera that aims at a point keeps itself upright. In a loop it is upside down past the top or bottom.
            if (scene.camera.up) roll.setValueAtTime(t, scene.camera.up[k][1] < 0 ? 180 : 0);
            // Kinema's field of view is vertical: zoom = half the height over tan(half the angle).
            zoom.setValueAtTime(t, (comp.height / 2) / Math.tan(scene.camera.fov[k] * Math.PI / 360));
        }

        for (var name in scene.objects) {
            if (!scene.objects.hasOwnProperty(name)) continue;
            var layer = layerNamed(name);
            if (!layer || !layer.threeDLayer) { if (unbound.join("|").indexOf("object " + name) < 0) unbound.push("object " + name); continue; }
            var track = scene.objects[name];
            // Size is a percentage of the size the layer has now.
            var size = layer.property("Scale").valueAtTime(0, false);
            for (var j = 0; j < scene.times.length; j++) {
                var at = scene.start + scene.times[j];
                if (track.position[j] !== null) layer.property("Position").setValueAtTime(at, point(track.position[j]));
                // Counter-clockwise seen from above; with y pointing down that is a positive Y rotation.
                layer.property("Y Rotation").setValueAtTime(at, track.rotation[j]);
                layer.property("Scale").setValueAtTime(at, [size[0] * track.scale[j] / 100, size[1] * track.scale[j] / 100, size[2] * track.scale[j] / 100]);
                layer.property("Opacity").setValueAtTime(at, track.visible[j] ? 100 : 0);
            }
        }

        for (var lightName in scene.lights) {
            if (!scene.lights.hasOwnProperty(lightName)) continue;
            var light = layerNamed(lightName);
            if (!light || !(light instanceof LightLayer)) { if (unbound.join("|").indexOf("light " + lightName) < 0) unbound.push("light " + lightName); continue; }
            var intensity = light.property("ADBE Light Options Group").property("ADBE Light Intensity");
            var base = intensity.value;
            for (var m = 0; m < scene.times.length; m++) {
                intensity.setValueAtTime(scene.start + scene.times[m], base * scene.lights[lightName].level[m] / 100);
            }
        }
    }

    for (var e = 0; e < baked.events.length; e++) {
        comp.markerProperty.setValueAtTime(baked.events[e].time, new MarkerValue(baked.events[e].type + ":" + baked.events[e].name));
    }
    app.endUndoGroup();

    alert("Kinema: imported " + baked.scenes.length + " scene(s), " + baked.duration + " s." +
        (unbound.length ? "\nThis composition has no " + unbound.join(", ") + "." : "") +
        "\nSounds and fades are not imported; cues and waits are composition markers.");
})();
