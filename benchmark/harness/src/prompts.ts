// Reads the prompt files: the fixed scenes and the shot prompts of one set.
//   camera: benchmark/prompts-camera.md  50 camera shots
//   scene:  benchmark/prompts-scene.md   50 shots over objects, lights, sound, cues and several scenes

import { readFileSync } from "node:fs";

export type PromptSet = "camera" | "scene";
export const SETS: PromptSet[] = ["camera", "scene"];
const FILES: Record<PromptSet, string> = { "camera": "../../prompts-camera.md", "scene": "../../prompts-scene.md" };

export interface BenchPrompt {
  id: string;
  set: PromptSet;
  scene: string;
  /** What the model is asked for. */
  text: string;
  /** Complete reference Kinema script: the ground truth. */
  reference: string;
  /** Anchor declarations of the scene, as Kinema statements. */
  anchorLines: string[];
  /** What the world holds besides anchors, as Kinema declarations (set scene only). */
  subjectLines: string[];
}

const fence = /```kinema\n([\s\S]*?)```/;

export function loadPrompts(set: PromptSet = "camera"): BenchPrompt[] {
  const file = FILES[set];
  const text = readFileSync(new URL(file, import.meta.url), "utf8");
  const [scenePart, promptPart] = text.split("\n## Prompts\n");
  if (!promptPart) throw new Error(`${file}: missing '## Prompts' section`);

  const scenes = new Map<string, string[]>();
  for (const block of scenePart.split("\n### ").slice(1)) {
    const name = block.slice(0, block.indexOf("\n")).trim();
    scenes.set(name, fence.exec(block)![1].trim().split("\n"));
  }

  return promptPart.split("\n### ").slice(1).map(block => {
    const [id, scene] = block.slice(0, block.indexOf("\n")).split("·").map(s => s.trim());
    const lines = scenes.get(scene);
    if (!lines) throw new Error(`${file}: ${id} uses unknown scene "${scene}"`);
    const anchorLines = lines.filter(l => l.startsWith("anchor "));
    const quote = /^> (.*)$/m.exec(block);
    const body = fence.exec(block);
    if (!quote || !body) throw new Error(`${file}: ${id} is missing its description or reference script`);
    return {
      id, set, scene, text: quote[1], anchorLines,
      subjectLines: lines.filter(l => !l.startsWith("anchor ")),
      // Set scene references are whole files (they may hold several scenes); set camera gives the body only.
      reference: body[1].startsWith("scene ") ? body[1].trim() + "\n" : `scene "${id}"\n\n${anchorLines.join("\n")}\n\n${body[1].trim()}\n`,
    };
  });
}
