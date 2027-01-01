// The checks that need Bloodshot itself:  npm run test:bloodshot -- <your copy of Bloodshot>
// 1. A model enlarged with --scale gives the same picture as one built at that size.
// 2. The lights added to a model without any reach all of it, small parts or not.
// 3. Kinema's runtime check: what the film shows at every row of the reference tracks.
// 4. Every part of a model, at several moments, stands where Three.js puts it for the same script.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { readScene } from "@kinema/adapter-gltf";
import { attachToThree } from "@kinema/runtime-three";
import { bakeForModel } from "../src/index.js";
import { litRoom, post, SCRIPT } from "./room.js";

if (!process.argv[2]) { console.error("Usage: npm run test:bloodshot -- <your copy of Bloodshot>"); process.exit(2); }
(globalThis as any).ProgressEvent ??= class extends Event {};
const home = resolve(process.argv[2]), root = resolve(import.meta.dirname, "../../.."), dir = mkdtempSync(join(tmpdir(), "kinema-bloodshot-test-"));
const film = (...args: string[]) => execFileSync(join(home, "target/kinema"), args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
try {
  const model = litRoom(), at = (name: string) => join(dir, name);
  writeFileSync(at("room.glb"), model);
  writeFileSync(at("room.kinema"), SCRIPT);
  // The command itself: copies the film in, builds it and draws one picture.
  const picture = (name: string, scale = "1", script = "room"): Buffer => {
    execFileSync("npx", ["tsx", join(root, "adapters/bloodshot/src/bin.ts"), at(`${script}.kinema`), "--model", at(`${name}.glb`), "--bloodshot", home,
      "--scale", scale, "-o", at(`${name}.png`), "--samples", "16", "--", "--size", "320x180", "--scale", "1", "--at", "1s"], { stdio: "inherit" });
    return execFileSync("ffmpeg", ["-loglevel", "error", "-i", at(`${name}.png`), "-f", "rawvideo", "-pix_fmt", "gray", "-"]);
  };
  // The same room built far too small for Bloodshot, and enlarged with --scale, gives the same picture: places and light.
  writeFileSync(at("small.glb"), litRoom(0.00005));
  const normal = picture("room"), enlarged = picture("small", "20000");
  if (normal.length !== 320 * 180) throw new Error("the picture is not 320 by 180");
  const apart = normal.reduce((sum, v, i) => sum + Math.abs(v - enlarged[i]), 0) / normal.length;
  if (apart > 1.5) throw new Error(`the enlarged room looks different: ${apart.toFixed(1)} of 255 per pixel`);
  console.log(`An enlarged model gives the same picture (${apart.toFixed(2)} of 255 per pixel apart).`);

  writeFileSync(at("post.kinema"), 'scene "post"\nanchor front at 0 1 14\nanchor middle at 0 0 0\ncamera at front\ncamera look at middle\nhold for 2s\n');
  writeFileSync(at("plain.glb"), post(false));
  writeFileSync(at("fancy.glb"), post(true));
  // The middle of the lower half of the picture: the post, well below the ornament.
  const light = (name: string) => picture(name, "1", "post").reduce((sum, v, i) => sum + (i > 320 * 100 && i < 320 * 140 && Math.abs(i % 320 - 160) < 3 ? v : 0), 0);
  const plain = light("plain"), fancy = light("fancy");
  if (Math.abs(fancy / plain - 1) > 0.05) throw new Error(`a small ornament changes the light on the post: ${plain} became ${fancy}`);
  console.log(`A small part does not draw the added lights away from a large one (${plain} and ${fancy}).`);

  const references = join(root, "conformance/baked");
  const samples = mkdtempSync(at("samples-"));
  for (const name of readdirSync(references)) film("sample", join(references, name), join(samples, name));
  execFileSync("npx", ["tsx", join(root, "conformance/certify.ts"), "runtime", "--samples", samples], { cwd: root, stdio: "inherit" });

  writeFileSync(at("room.json"), JSON.stringify(bakeForModel(SCRIPT, model)));
  const gltf = await new GLTFLoader().parseAsync(model.slice().buffer, "");
  const three = attachToThree(SCRIPT, { camera: new THREE.PerspectiveCamera(), scene: gltf.scene });
  let compared = 0, worst = 0;
  for (const frame of [0, 20, 45, 70, 89, 105, 125]) {
    film("--export-glb", at("frame.glb"), "--at", `f${frame}`, "--set", `script=${at("room.json")}`, "--set", `model=${at("room.glb")}`);
    const shown = (await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(at("frame.glb"))).buffer, "")).scene;
    shown.updateMatrixWorld(true);
    three.apply(three.timeline.sampleAt(frame / 30));
    gltf.scene.updateMatrixWorld(true);
    for (const node of readScene(model).json.nodes) {
      if (node.mesh === undefined) continue;
      const want = gltf.scene.getObjectByName(node.name)!, got = shown.getObjectByName(node.name);
      let visible = true;
      want.traverseAncestors(a => { visible &&= a.visible; });
      if ((visible && want.visible) !== !!got) throw new Error(`frame ${frame}: ${node.name} is ${got ? "shown" : "hidden"}`);
      if (!got) continue;
      const error = Math.max(...want.matrixWorld.elements.map((v, i) => Math.abs(v - got.matrixWorld.elements[i])));
      if (error > 1e-4) throw new Error(`frame ${frame}: ${node.name} is off by ${error}`);
      worst = Math.max(worst, error); compared++;
    }
  }
  console.log(`${compared} placements agree with Three.js (largest difference ${worst.toExponential(1)} m).`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
