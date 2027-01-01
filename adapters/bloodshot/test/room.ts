// The glTF adapter's test room with two lights and a tilted group in it, and a script that directs them.
import { writeScene } from "@kinema/adapter-gltf";
import { demoScene } from "../../gltf/test/fixture.js";

/** `size` 0.01 is the same room, lights included, built 100 times smaller. Below about 0.0001 Bloodshot refuses it as it is. */
export function litRoom(size = 1): Uint8Array {
  const scene = demoScene();
  const at = scene.json.nodes.length;
  scene.json.nodes.push(
    { name: "bulb", translation: [1.5, 3, 2.5], extensions: { KHR_lights_punctual: { light: 0 } } },
    { name: "beam", translation: [-3, 4, 3], rotation: [-0.3535534, -0.3535534, -0.1464466, 0.8535534], extensions: { KHR_lights_punctual: { light: 1 } } },
    { name: "my shelf", translation: [1, 0.5, 2], rotation: [0, 0.258819, 0, 0.9659258], children: [at + 3, at + 4] },
    { name: "cup", mesh: 2, translation: [0.4, 0.4, 0], scale: [0.2, 0.2, 0.2] },
    { name: "book", mesh: 4, translation: [-0.3, 0.45, 0], scale: [0.3, 0.3, 0.1] },
  );
  scene.json.scenes[0].nodes.push(at, at + 1, at + 2);
  scene.json.extensionsUsed = ["KHR_lights_punctual"];
  scene.json.extensions = { KHR_lights_punctual: { lights: [
    { type: "point", color: [1, 0.85, 0.7], intensity: 40 },
    { type: "spot", color: [0.7, 0.8, 1], intensity: 200, spot: { innerConeAngle: 0.3, outerConeAngle: 0.45 } },
  ] } };
  if (size !== 1) {
    for (const root of scene.json.scenes[0].nodes) {
      const node = scene.json.nodes[root];
      node.translation = node.translation.map((v: number) => v * size);
      node.scale = (node.scale ?? [1, 1, 1]).map((v: number) => v * size);
    }
    for (const light of scene.json.extensions.KHR_lights_punctual.lights) light.intensity *= size * size;
  }
  return writeScene(scene);
}

/** A tall post without lights of its own, with or without a small ornament in front of its top. */
export function post(ornament: boolean): Uint8Array {
  const scene = demoScene();
  scene.json.nodes = [
    { name: "post", mesh: 1, scale: [0.8, 9, 0.8] },
    { name: "ornament", mesh: 2, translation: [0, 4, 0.6], scale: [0.2, 0.2, 0.2] },
  ];
  scene.json.scenes[0].nodes = ornament ? [0, 1] : [0];
  delete scene.json.animations;
  return writeScene(scene);
}

export const SCRIPT = `scene "room"
anchor front at 0 2 8
anchor middle at 0 0.8 0
anchor side at 6 3 4
anchor high at 1 1.6 2
object Robot
object my_shelf
object cup
object Lamp
light bulb
light beam at 50%
sound hum at 60%
camera at front
camera look at middle
play hum
fly to side for 2s
meanwhile move my_shelf to high for 2s
meanwhile spin Robot fast for 2s
meanwhile dim bulb to 20% for 2s
cue turned
grow cup to 250% for 1s
meanwhile spin cup medium for 1s
hide Lamp
fade hum to 0% for 1s

scene "close"
anchor near at -1 2 4
anchor robot at -2.2 0.6 1
object Robot
camera at near
camera look at robot
hold for 1s
`;

// `tsx adapters/bloodshot/test/room.ts <folder>` writes room.glb and room.kinema to try by hand.
if (process.argv[1]?.endsWith("room.ts") && process.argv[2]) {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(`${process.argv[2]}/room.glb`, litRoom());
  writeFileSync(`${process.argv[2]}/room.kinema`, SCRIPT);
}
