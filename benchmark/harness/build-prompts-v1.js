// Writes benchmark/prompts-v1.md: 50 prompts over every Kinema 1.0 verb group (objects, lights,
// sound, cues and gates, simultaneous steps, several scenes). Each step is written once as a pair:
// what the model is told, and the reference statement. Run: node benchmark/harness/build-prompts-v1.js
import { writeFileSync } from "node:fs";

const WORLD = {
  anchors: ["entrance at 0 1.7 10", "car at 0 0.8 0", "closed at 0 1.5 6", "open at 3 1.5 6", "wheel at 1.4 0.5 1.6",
    "low at 3 0.4 3", "high at 0 5 6", "shelf at -3 1 2", "floor at -3 0 2"],
  subjects: ["object door at closed", "object crate at floor", "object turntable at car", "light key", "light rim", "sound ambience", "sound theme"],
};

// One scene: { cam: [start anchor, look-at anchor, fov?], use: [declarations], steps: [[text, statement], ...] }.
// A statement starting with "meanwhile" has its text prefixed with "At the same time,".
const one = (use, steps, cam = ["entrance", "car"]) => [{ cam, use, steps }];
const P = [
  // ---- objects ----
  one(["object door at closed"], [["Move the door to \"open\" slowly.", "move door to open slowly"]]),
  one(["object door at closed"], [["Move the door to \"open\" in 2 seconds.", "move door to open for 2s"], ["Hold for 1 second.", "hold for 1s"], ["Move the door back to \"closed\" in 2 seconds.", "move door to closed for 2s"]]),
  one(["object crate at floor"], [["Move the crate to \"shelf\" at medium speed, easing out.", "move crate to shelf medium ease out"]]),
  one(["object turntable at car"], [["Spin the turntable slowly for 6 seconds.", "spin turntable slowly for 6s"]]),
  one(["object turntable at car"], [["Spin the turntable fast for 3 seconds with linear motion.", "spin turntable fast for 3s linear"], ["Hold for 1 second.", "hold for 1s"]]),
  one(["object crate at floor"], [["Hide the crate.", "hide crate"], ["Hold for 2 seconds.", "hold for 2s"], ["Show the crate.", "show crate"], ["Hold for 1 second.", "hold for 1s"]]),
  one(["object door at closed", "object crate at floor"], [["Move the door to \"open\" in 3 seconds.", "move door to open for 3s"], ["move the crate to \"shelf\" in 3 seconds.", "meanwhile move crate to shelf for 3s"]]),
  one(["object turntable at car", "object crate at floor"], [["Spin the turntable at medium speed for 4 seconds.", "spin turntable medium for 4s"], ["hide the crate.", "meanwhile hide crate"], ["Then show the crate.", "show crate"], ["Hold for 1 second.", "hold for 1s"]]),
  // ---- lights ----
  one(["light key at 20%"], [["Brighten the key light to 100% over 4 seconds.", "brighten key to 100% for 4s"]]),
  one(["light key"], [["Dim the key light to 0% over 3 seconds.", "dim key to 0% for 3s"], ["Hold for 1 second.", "hold for 1s"]]),
  one(["light key at 0%", "light rim at 0%"], [["Brighten the key light to 100% over 2 seconds.", "brighten key to 100% for 2s"], ["Then brighten the rim light to 150% over 2 seconds.", "brighten rim to 150% for 2s"]]),
  one(["light key", "light rim at 50%"], [["Dim the key light to 30% over 3 seconds, linearly.", "dim key to 30% for 3s linear"], ["brighten the rim light to 200% over 3 seconds, linearly.", "meanwhile brighten rim to 200% for 3s linear"]]),
  one(["light key"], [["Dim the key light to 10% over 2 seconds.", "dim key to 10% for 2s"], ["Hold for 2 seconds.", "hold for 2s"], ["Brighten the key light to 100% over 2 seconds.", "brighten key to 100% for 2s"]]),
  one(["light rim at 0%"], [["Brighten the rim light to 100% over 3 seconds, easing in.", "brighten rim to 100% for 3s ease in"], ["Hold for 1 second.", "hold for 1s"]]),
  one(["light key at 40%"], [["Brighten the key light to 80% over 2 seconds, easing out.", "brighten key to 80% for 2s ease out"], ["Then dim it to 40% over 2 seconds, easing in.", "dim key to 40% for 2s ease in"]]),
  one(["light key", "light rim"], [["Dim the key light to 0% over 4 seconds.", "dim key to 0% for 4s"], ["dim the rim light to 0% over 2 seconds.", "meanwhile dim rim to 0% for 2s"]]),
  // ---- sound ----
  one(["sound theme"], [["Start the theme.", "play theme"], ["Hold for 4 seconds.", "hold for 4s"], ["Stop the theme.", "stop theme"]]),
  one(["sound ambience at 60%"], [["Start the ambience.", "play ambience"], ["Hold for 2 seconds.", "hold for 2s"], ["Fade the ambience to 20% over 3 seconds.", "fade ambience to 20% for 3s"]]),
  one(["sound theme at 0%"], [["Start the theme.", "play theme"], ["Fade it to 100% over 3 seconds.", "fade theme to 100% for 3s"], ["Hold for 2 seconds.", "hold for 2s"]]),
  one(["sound ambience", "sound theme"], [["Start the ambience.", "play ambience"], ["Hold for 2 seconds.", "hold for 2s"], ["Start the theme.", "play theme"], ["Hold for 2 seconds.", "hold for 2s"], ["Stop the ambience.", "stop ambience"], ["Hold for 2 seconds.", "hold for 2s"]]),
  one(["sound theme"], [["Start the theme.", "play theme"], ["Hold for 3 seconds.", "hold for 3s"], ["Fade the theme to 0% over 2 seconds.", "fade theme to 0% for 2s"], ["Stop the theme.", "stop theme"], ["Hold for 1 second.", "hold for 1s"]]),
  one(["sound ambience at 80%"], [["Start the ambience.", "play ambience"], ["Fade it to 30% over 2 seconds, linearly.", "fade ambience to 30% for 2s linear"], ["Then fade it to 80% over 2 seconds, linearly.", "fade ambience to 80% for 2s linear"]]),
  one(["sound theme at 50%"], [["Hold for 1 second.", "hold for 1s"], ["Start the theme.", "play theme"], ["Hold for 2 seconds.", "hold for 2s"], ["Stop the theme.", "stop theme"], ["Hold for 1 second.", "hold for 1s"], ["Start the theme again.", "play theme"], ["Hold for 2 seconds.", "hold for 2s"]]),
  // ---- cues and gates ----
  one([], [["Push in slowly for 3 seconds.", "push in slowly for 3s"], ["Mark a cue named \"halfway\".", "cue halfway"], ["Push in slowly for 3 more seconds.", "push in slowly for 3s"]]),
  one(["object door at closed"], [["Wait for the event \"start\".", "wait for start"], ["Move the door to \"open\" in 3 seconds.", "move door to open for 3s"], ["Mark a cue named \"door_open\".", "cue door_open"]]),
  one(["light key at 20%"], [["Brighten the key light to 100% over 2 seconds.", "brighten key to 100% for 2s"], ["Mark a cue named \"lit\".", "cue lit"], ["Hold for 1 second.", "hold for 1s"], ["Wait for the event \"next\".", "wait for next"], ["Dim the key light to 20% over 2 seconds.", "dim key to 20% for 2s"]]),
  one([], [["Orbit the car slowly for 4 seconds.", "orbit around car slowly for 4s"], ["Mark a cue named \"first\".", "cue first"], ["Orbit the car slowly for 4 more seconds.", "orbit around car slowly for 4s"], ["Mark a cue named \"second\".", "cue second"], ["Hold for 1 second.", "hold for 1s"]]),
  one(["sound theme"], [["Wait for the event \"go\".", "wait for go"], ["Start the theme.", "play theme"], ["Mark a cue named \"music\".", "cue music"], ["Hold for 3 seconds.", "hold for 3s"]]),
  one(["object crate at floor"], [["Hide the crate.", "hide crate"], ["Hold for 1 second.", "hold for 1s"], ["Mark a cue named \"gone\".", "cue gone"], ["Show the crate.", "show crate"], ["Hold for 1 second.", "hold for 1s"], ["Mark a cue named \"back\".", "cue back"]]),
  // ---- camera with other subjects, at the same time ----
  one(["object door at closed"], [["Move the door to \"open\" slowly.", "move door to open slowly"], ["push the camera in slowly for 6 seconds.", "meanwhile push in slowly for 6s"]]),
  one(["light key at 20%"], [["Orbit the car slowly for 6 seconds.", "orbit around car slowly for 6s"], ["brighten the key light to 100% over 3 seconds.", "meanwhile brighten key to 100% for 3s"]]),
  one([], [["Orbit the car slowly for 6 seconds.", "orbit around car slowly for 6s"], ["zoom in slowly for 6 seconds.", "meanwhile zoom in slowly for 6s"]]),
  one(["object turntable at car"], [["Spin the turntable slowly for 8 seconds.", "spin turntable slowly for 8s"], ["fly the camera to \"low\" in 8 seconds.", "meanwhile fly to low for 8s"]]),
  one(["sound theme at 0%"], [["Start the theme.", "play theme"], ["Push in slowly for 4 seconds.", "push in slowly for 4s"], ["fade the theme to 80% over 4 seconds.", "meanwhile fade theme to 80% for 4s"]]),
  one(["object door at closed", "light key at 30%"], [["Move the door to \"open\" in 4 seconds.", "move door to open for 4s"], ["brighten the key light to 100% over 4 seconds.", "meanwhile brighten key to 100% for 4s"], ["pull the camera out slowly for 4 seconds.", "meanwhile pull out slowly for 4s"]]),
  one(["object crate at floor", "light rim at 0%"], [["Fly the camera to \"high\" in 5 seconds.", "fly to high for 5s"], ["move the crate to \"shelf\" in 5 seconds.", "meanwhile move crate to shelf for 5s"], ["Then brighten the rim light to 100% over 2 seconds.", "brighten rim to 100% for 2s"]]),
  one(["object turntable at car", "sound theme"], [["Start the theme.", "play theme"], ["Spin the turntable at medium speed for 6 seconds.", "spin turntable medium for 6s"], ["orbit the camera around the car at medium speed for 6 seconds.", "meanwhile orbit around car medium for 6s"], ["Then stop the theme.", "stop theme"]]),
  one(["light key"], [["Push in fast for 2 seconds.", "push in fast for 2s"], ["dim the key light to 50% over 1 second.", "meanwhile dim key to 50% for 1s"], ["Hold for 1 second.", "hold for 1s"], ["Pull out fast for 2 seconds.", "pull out fast for 2s"], ["brighten the key light to 100% over 1 second.", "meanwhile brighten key to 100% for 1s"]]),
  // ---- several scenes ----
  [{ name: "wide", cam: ["entrance", "car"], use: [], steps: [["Hold for 2 seconds.", "hold for 2s"]] },
   { name: "close", cam: ["low", "car"], use: [], steps: [["Hold for 2 seconds.", "hold for 2s"]] }],
  [{ name: "approach", cam: ["entrance", "car"], use: [], steps: [["Push in slowly for 3 seconds.", "push in slowly for 3s"]] },
   { name: "wheel", cam: ["low", "wheel"], use: [], steps: [["Orbit the wheel slowly for 4 seconds.", "orbit around wheel slowly for 4s"]] }],
  [{ name: "opening", cam: ["entrance", "car"], use: ["object door at closed"], steps: [["Move the door to \"open\" in 3 seconds.", "move door to open for 3s"]] },
   { name: "above", cam: ["high", "car"], use: [], steps: [["Hold for 2 seconds.", "hold for 2s"]] }],
  [{ name: "up", cam: ["entrance", "car"], use: ["light key at 20%"], steps: [["Brighten the key light to 100% over 3 seconds.", "brighten key to 100% for 3s"]] },
   { name: "down", cam: ["low", "car"], use: ["light key"], steps: [["Dim the key light to 0% over 3 seconds.", "dim key to 0% for 3s"]] }],
  [{ name: "music", cam: ["entrance", "car"], use: ["sound theme"], steps: [["Start the theme.", "play theme"], ["Hold for 3 seconds.", "hold for 3s"]] },
   { name: "silence", cam: ["low", "car"], use: [], steps: [["Hold for 2 seconds.", "hold for 2s"], ["Mark a cue named \"end\".", "cue end"]] }],
  [{ name: "one", cam: ["entrance", "car"], use: [], steps: [["Hold for 1 second.", "hold for 1s"]] },
   { name: "two", cam: ["low", "car"], use: [], steps: [["Hold for 1 second.", "hold for 1s"]] },
   { name: "three", cam: ["high", "car"], use: [], steps: [["Hold for 1 second.", "hold for 1s"]] }],
  // ---- everything together ----
  one(["object door at closed", "light key at 20%", "sound ambience at 60%"], [["Start the ambience.", "play ambience"], ["Wait for the event \"start\".", "wait for start"], ["Move the door to \"open\" slowly.", "move door to open slowly"], ["push the camera in slowly for 4 seconds.", "meanwhile push in slowly for 4s"], ["brighten the key light to 100% over 4 seconds.", "meanwhile brighten key to 100% for 4s"], ["When the door has arrived, mark a cue named \"lights_up\".", "cue lights_up"], ["Orbit the car slowly for 6 seconds.", "orbit around car slowly for 6s"], ["Hold for 1 second.", "hold for 1s"]], ["entrance", "car", 45]),
  one(["object turntable at car", "light rim at 0%", "sound theme"], [["Start the theme.", "play theme"], ["Spin the turntable slowly for 6 seconds.", "spin turntable slowly for 6s"], ["brighten the rim light to 150% over 3 seconds.", "meanwhile brighten rim to 150% for 3s"], ["Then fade the theme to 0% over 2 seconds.", "fade theme to 0% for 2s"], ["Stop the theme.", "stop theme"]]),
  one(["object crate at floor", "light key"], [["Hide the crate.", "hide crate"], ["Fly the camera to \"low\" in 3 seconds.", "fly to low for 3s"], ["Show the crate.", "show crate"], ["dim the key light to 40% over 2 seconds.", "meanwhile dim key to 40% for 2s"], ["Hold for 2 seconds.", "hold for 2s"]]),
  [{ name: "arrival", cam: ["entrance", "car"], use: ["object door at closed", "light key at 20%"], steps: [["Move the door to \"open\" in 3 seconds.", "move door to open for 3s"], ["brighten the key light to 100% over 3 seconds.", "meanwhile brighten key to 100% for 3s"], ["Mark a cue named \"open\".", "cue open"]] },
   { name: "detail", cam: ["low", "car"], use: ["object turntable at car"], steps: [["Spin the turntable slowly for 6 seconds.", "spin turntable slowly for 6s"], ["fly the camera to \"wheel\" in 6 seconds, easing out.", "meanwhile fly to wheel for 6s ease out"]] }],
  one(["object door at closed", "object crate at floor", "sound theme at 50%"], [["Start the theme.", "play theme"], ["Move the door to \"open\" in 2 seconds.", "move door to open for 2s"], ["Then move the crate to \"shelf\" in 2 seconds.", "move crate to shelf for 2s"], ["fade the theme to 100% over 2 seconds.", "meanwhile fade theme to 100% for 2s"], ["Mark a cue named \"placed\".", "cue placed"], ["Hold for 1 second.", "hold for 1s"], ["Stop the theme.", "stop theme"]]),
  one(["light key at 0%", "light rim at 0%", "object turntable at car"], [["Wait for the event \"start\".", "wait for start"], ["Brighten the key light to 100% over 2 seconds.", "brighten key to 100% for 2s"], ["brighten the rim light to 100% over 2 seconds.", "meanwhile brighten rim to 100% for 2s"], ["Mark a cue named \"lit\".", "cue lit"], ["Spin the turntable at medium speed for 6 seconds.", "spin turntable medium for 6s"], ["orbit the camera around the car slowly for 6 seconds.", "meanwhile orbit around car slowly for 6s"], ["zoom in slowly for 6 seconds.", "meanwhile zoom in slowly for 6s"], ["Hold for 1 second.", "hold for 1s"]]),
];

const starts = use => use.flatMap(u => {
  const m = /^(light|sound) (\w+) at (\d+)%$/.exec(u);
  return m ? [m[1] === "light" ? `The ${m[2]} light starts at ${m[3]}%.` : `The ${m[2]} sound is set to ${m[3]}% volume.`] : [];
});
const describe = scene => {
  const [start, look, fov] = scene.cam;
  const setup = `The camera starts at "${start}", aimed at "${look}"${fov ? `, with a ${fov} degree field of view` : ""}.`;
  const steps = scene.steps.map(([text, code]) => (code.startsWith("meanwhile ") ? `At the same time, ${text}` : text));
  return [setup, ...starts(scene.use), ...steps].join(" ");
};
const script = (scene, name) => [
  `scene "${name}"`, "", ...WORLD.anchors.map(a => `anchor ${a}`), "",
  ...scene.use, ...(scene.use.length ? [""] : []),
  ...(scene.cam[2] ? [`camera fov ${scene.cam[2]}`] : []), `camera at ${scene.cam[0]}`, `camera look at ${scene.cam[1]}`, "",
  ...scene.steps.map(s => s[1]),
].join("\n");

let out = `# Kinema benchmark prompts: 1.0 verb groups

50 shot prompts over one fixed world, covering what Kinema 1.0 adds to camera moves: objects, lights,
sound, cues and gates, steps that run at the same time, and shots of several scenes. Each prompt is given
to a model twice: once asking for raw Three.js code, once asking for Kinema. The reference script under
each prompt is the ground truth the result is scored against; models never see it.

This file is generated by \`benchmark/harness/build-prompts-v1.js\` and read by the harness.

## Scenes

### showroom

\`\`\`kinema
${[...WORLD.anchors.map(a => `anchor ${a}`), ...WORLD.subjects].join("\n")}
\`\`\`

## Prompts

`;
P.forEach((scenes, i) => {
  const id = `Q${String(i + 1).padStart(2, "0")}`;
  const text = scenes.length === 1
    ? describe(scenes[0])
    : `A shot of ${scenes.length} scenes, joined by cuts. ` + scenes.map((s, k) => `Scene ${k + 1}, named "${s.name}": ${describe(s)}`).join(" ");
  const body = scenes.map((s, k) => script(s, scenes.length === 1 ? id : s.name)).join("\n\n");
  out += `### ${id} · showroom\n\n> ${text}\n\n\`\`\`kinema\n${body}\n\`\`\`\n\n`;
});
writeFileSync(new URL("../prompts-v1.md", import.meta.url), out.trimEnd() + "\n");
console.log(`wrote ${P.length} prompts`);
