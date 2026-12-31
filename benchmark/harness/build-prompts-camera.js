// Writes benchmark/prompts-camera.md from the list below. Each prompt has a shot
// description (what the model is asked for) and a reference Kinema script
// (the ground truth it is scored against). Run: node benchmark/harness/build-prompts-camera.js
import { writeFileSync } from "node:fs";

const SCENES = {
  gallery: ["entrance at 0 2 8", "center at 0 1 0", "altar at 0 1.5 -3", "balcony at 0 5 4", "window at 6 2 0"],
  product: ["product at 0 1 0", "wide at 0 1.5 6", "low at 2 0.4 3", "top at 0 4 0.5", "side at 5 1.2 0", "detail at 0.6 1.1 1.2"],
};

// [scene, start anchor, look-at anchor, fov or 0, shot description, moves separated by |]
const P = [
  ["gallery", "entrance", "center", 55, "Orbit the center slowly for 6 seconds, then push in fast for 2 seconds, then hold for 1 second.", "orbit around center slowly for 6s|push in fast for 2s|hold for 1s"],
  ["gallery", "entrance", "center", 0, "Slowly circle the center for 8 seconds.", "orbit around center slowly for 8s"],
  ["gallery", "entrance", "altar", 0, "Push in at medium speed for 3 seconds, then hold for 2 seconds.", "push in medium for 3s|hold for 2s"],
  ["gallery", "entrance", "center", 55, "Fly to the balcony in 4 seconds, then hold for 1 second.", "fly to balcony for 4s|hold for 1s"],
  ["gallery", "window", "center", 0, "Pull out slowly for 4 seconds.", "pull out slowly for 4s"],
  ["gallery", "entrance", "center", 0, "Pan left at medium speed for 3 seconds, then pan right fast for 2 seconds.", "pan left medium for 3s|pan right fast for 2s"],
  ["gallery", "entrance", "center", 0, "Tilt up slowly for 4 seconds, hold for 1 second, then tilt down slowly for 4 seconds.", "tilt up slowly for 4s|hold for 1s|tilt down slowly for 4s"],
  ["gallery", "entrance", "center", 60, "Zoom in at medium speed for 3 seconds.", "zoom in medium for 3s"],
  ["gallery", "entrance", "center", 40, "Zoom out fast for 2 seconds, then hold for 1 second.", "zoom out fast for 2s|hold for 1s"],
  ["gallery", "entrance", "center", 0, "Rise to the balcony at medium speed.", "rise to balcony medium"],
  ["gallery", "balcony", "center", 0, "Descend to the entrance slowly.", "descend to entrance slowly"],
  ["gallery", "entrance", "center", 0, "Fly to the window fast, then orbit the center at medium speed for 5 seconds.", "fly to window fast|orbit around center medium for 5s"],
  ["gallery", "entrance", "center", 0, "Hold for 2 seconds, then cut to the window looking at the altar, and hold for 2 more seconds.", "hold for 2s|cut to window look at altar|hold for 2s"],
  ["gallery", "window", "altar", 0, "Orbit the altar fast for 3 seconds with linear motion.", "orbit around altar fast for 3s linear"],
  ["gallery", "entrance", "center", 0, "Push in slowly for 5 seconds, easing out.", "push in slowly for 5s ease out"],
  ["gallery", "entrance", "center", 0, "Pull out at medium speed for 2 seconds, easing in, then hold for 1 second.", "pull out medium for 2s ease in|hold for 1s"],
  ["gallery", "entrance", "altar", 50, "Fly to the window in 3 seconds, then push in fast for 1 second.", "fly to window for 3s|push in fast for 1s"],
  ["gallery", "balcony", "center", 0, "Orbit the center at medium speed for 4 seconds, then descend to the entrance in 3 seconds.", "orbit around center medium for 4s|descend to entrance for 3s"],
  ["gallery", "entrance", "center", 0, "Cut to the balcony, hold for 1 second, cut to the window, hold for 1 second. Keep looking at the center throughout.", "cut to balcony|hold for 1s|cut to window|hold for 1s"],
  ["gallery", "window", "center", 0, "Push in fast for 1.5 seconds, then pull out slowly for 4 seconds.", "push in fast for 1.5s|pull out slowly for 4s"],
  ["gallery", "entrance", "center", 70, "Zoom in slowly for 5 seconds, then orbit the center slowly for 5 seconds.", "zoom in slowly for 5s|orbit around center slowly for 5s"],
  ["gallery", "entrance", "center", 0, "Pan right slowly for 6 seconds with linear motion.", "pan right slowly for 6s linear"],
  ["gallery", "entrance", "altar", 0, "Tilt down at medium speed for 2 seconds, then hold for 1 second.", "tilt down medium for 2s|hold for 1s"],
  ["gallery", "entrance", "center", 0, "Fly to the window in 5 seconds with linear motion.", "fly to window for 5s linear"],
  ["gallery", "window", "center", 0, "Orbit the center slowly for 10 seconds, then fast for 2 seconds.", "orbit around center slowly for 10s|orbit around center fast for 2s"],
  ["product", "wide", "product", 45, "Push in slowly for 4 seconds, then orbit the product at medium speed for 6 seconds.", "push in slowly for 4s|orbit around product medium for 6s"],
  ["product", "wide", "product", 0, "Orbit the product fast for 4 seconds.", "orbit around product fast for 4s"],
  ["product", "low", "product", 0, "Rise to the top position in 3 seconds, then hold for 1 second.", "rise to top for 3s|hold for 1s"],
  ["product", "side", "product", 0, "Fly to the detail position at medium speed, then hold for 2 seconds.", "fly to detail medium|hold for 2s"],
  ["product", "wide", "product", 0, "Hold for 1 second, cut to the detail position, hold for 2 seconds, cut to the side, hold for 1 second. Keep looking at the product throughout.", "hold for 1s|cut to detail|hold for 2s|cut to side|hold for 1s"],
  ["product", "detail", "product", 0, "Pull out fast for 2 seconds, then orbit the product slowly for 6 seconds.", "pull out fast for 2s|orbit around product slowly for 6s"],
  ["product", "wide", "product", 35, "Zoom out at medium speed for 4 seconds.", "zoom out medium for 4s"],
  ["product", "side", "product", 0, "Orbit the product at medium speed for 3 seconds, push in at medium speed for 2 seconds, then hold for 1 second.", "orbit around product medium for 3s|push in medium for 2s|hold for 1s"],
  ["product", "top", "product", 0, "Descend to the low position at medium speed, then push in slowly for 3 seconds.", "descend to low medium|push in slowly for 3s"],
  ["product", "wide", "product", 0, "Tilt up fast for 1 second, tilt down fast for 1 second, then hold for 1 second.", "tilt up fast for 1s|tilt down fast for 1s|hold for 1s"],
  ["product", "wide", "product", 0, "Pan left slowly for 4 seconds, then cut to the side looking at the product and hold for 2 seconds.", "pan left slowly for 4s|cut to side look at product|hold for 2s"],
  ["product", "low", "product", 60, "Push in fast for 1 second as an instant snap, then hold for 2 seconds.", "push in fast for 1s snap|hold for 2s"],
  ["product", "wide", "product", 0, "Fly to the side in 2.5 seconds, then fly to the low position in 2.5 seconds.", "fly to side for 2.5s|fly to low for 2.5s"],
  ["product", "side", "product", 0, "Orbit the product slowly for 12 seconds with linear motion.", "orbit around product slowly for 12s linear"],
  ["product", "detail", "product", 30, "Zoom in slowly for 3 seconds, hold for 1 second, then zoom out fast for 1 second.", "zoom in slowly for 3s|hold for 1s|zoom out fast for 1s"],
  ["product", "wide", "product", 0, "Push in at medium speed for 2 seconds, then pull out at medium speed for 2 seconds.", "push in medium for 2s|pull out medium for 2s"],
  ["product", "low", "product", 0, "Fly to the wide position slowly.", "fly to wide slowly"],
  ["product", "wide", "product", 0, "Rise to the top position fast, then orbit the product at medium speed for 4 seconds.", "rise to top fast|orbit around product medium for 4s"],
  ["product", "side", "product", 0, "Hold for half a second, push in fast for 1.5 seconds, then hold for half a second.", "hold for 0.5s|push in fast for 1.5s|hold for 0.5s"],
  ["product", "wide", "product", 50, "One continuous take with no cuts: orbit the product slowly for 5 seconds, push in slowly for 3 seconds, then orbit the product fast for 2 seconds.", "no cuts|orbit around product slowly for 5s|push in slowly for 3s|orbit around product fast for 2s"],
  ["product", "top", "product", 0, "Descend to the detail position in 4 seconds, easing out.", "descend to detail for 4s ease out"],
  ["product", "wide", "product", 0, "Orbit the product at medium speed for 2 seconds, then cut to the low position and orbit the product at medium speed for 2 more seconds.", "orbit around product medium for 2s|cut to low|orbit around product medium for 2s"],
  ["product", "side", "product", 0, "Pan right at medium speed for 2 seconds, then tilt up at medium speed for 2 seconds.", "pan right medium for 2s|tilt up medium for 2s"],
  ["product", "low", "product", 0, "Pull out slowly for 3 seconds, then rise to the side position in 3 seconds.", "pull out slowly for 3s|rise to side for 3s"],
  ["product", "wide", "product", 55, "Push in slowly for 2 seconds, orbit the product slowly for 4 seconds, fly to the side at medium speed, then hold for 1 second.", "push in slowly for 2s|orbit around product slowly for 4s|fly to side medium|hold for 1s"],
];

let out = `# Kinema benchmark prompts

50 shot prompts over two fixed test scenes. Each prompt is given to a model twice: once asking for raw
Three.js camera code, once asking for Kinema. The reference script under each prompt is the ground truth
the result is scored against; models never see it.

This file is generated by \`benchmark/harness/build-prompts-camera.js\` and read by the harness.

## Scenes

`;
for (const [name, anchors] of Object.entries(SCENES)) {
  out += `### ${name}\n\n\`\`\`kinema\n${anchors.map(a => `anchor ${a}`).join("\n")}\n\`\`\`\n\n`;
}
out += "## Prompts\n\n";
P.forEach(([scene, start, look, fov, text, moves], i) => {
  const id = `P${String(i + 1).padStart(2, "0")}`;
  const setup = `The camera starts at "${start}", aimed at "${look}"${fov ? `, with a ${fov} degree field of view` : ""}.`;
  const body = [...(fov ? [`camera fov ${fov}`] : []), `camera at ${start}`, `camera look at ${look}`, "", ...moves.split("|")];
  out += `### ${id} · ${scene}\n\n> ${setup} ${text}\n\n\`\`\`kinema\n${body.join("\n")}\n\`\`\`\n\n`;
});
writeFileSync(new URL("../prompts-camera.md", import.meta.url), out.trimEnd() + "\n");
console.log(`wrote ${P.length} prompts`);
