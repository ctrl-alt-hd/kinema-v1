# Kinema benchmark harness

Measures whether a model directs a scene more reliably by writing Kinema than by writing raw Three.js code.

## Method

- **Prompts:** two sets of 50 shot descriptions, each with a reference Kinema script that defines the
  correct result.
  - *Camera set*, [`../prompts-camera.md`](../prompts-camera.md): camera shots over two fixed scenes.
  - *Scene set*, [`../prompts-scene.md`](../prompts-scene.md): objects, lights, sound, cues and gates, steps that
    run at the same time, and shots of several scenes, over one fixed world.
- **Conditions:** every prompt is given to every model twice.
  - *Raw Three.js:* the model writes `createShot(...)` returning `{ duration, update, events }`. Its
    instructions spell out every convention and preset number (`src/conditions.ts`).
  - *Kinema:* the model writes a Kinema script, using the drop-in prompt published in `docs/ai-usage.md`.
- **Execution:** both answers are turned into the state of the whole world over time and sampled at the
  same 60 times (`src/execute.ts`). Three.js answers run against real Three.js cameras, objects and lights.
- **Scores** (`src/score.ts`), each against the reference:
  - ran at all, and ran on the first try
  - camera: anchor drift (m), aim error (°), FOV error (°)
  - the scene set also: object position (m) and turn (°), light level and audible sound volume (percentage
    points), whether objects are visible and sounds playing when they should be, and whether cues and
    gates match in kind, name, order and time
  - rule violations: non-finite state, FOV outside 10–120°, duration off by more than 5%, wrong
    visibility, wrong playing state, wrong cues or gates
  - correct shot: ran, no violations, and inside every tolerance at every sample (camera 0.25 m, 2° of
    aim, 1° of FOV; objects 0.25 m and 2°; lights and volumes 2 points; cues and gates 0.1 s)
- **The two sets are reported separately** and never pooled.
- **Not measured:** human preference (it needs human raters), and fades between scenes (how a fade is
  drawn is the runtime's choice).

## Running it

```bash
npm install
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
export OPENAI_API_KEY=...      # for openai:<model id>
export GEMINI_API_KEY=...      # for google:<model id>

npm run benchmark -- --set all --model anthropic:claude-opus-5-6 --model openai:<model id> --model google:<model id>
```

Options: `--set camera|scene|all` (which prompts; default camera), `--limit N` (first N prompts of each set), `--repairs N` (let the model fix a failed answer N times; default 0),
`--concurrency N`, `--report` (rebuild `results.md` from existing raw files).

Each run appends one JSON line per trial to `../results/<timestamp>.jsonl` and rebuilds
[`../results.md`](../results.md) from all raw files. The report is generated; do not edit it by hand.

## Cautions

- A full run of one set is 100 model calls per model, and of both 200. It costs real money.
- Model-written Three.js code is executed locally with `node:vm`. That limits what it can reach and how long
  it runs, but it is not a security boundary.
- The Anthropic provider sets no fallback model, so a refusal is recorded as a failed trial instead of being
  answered by a different model.
- The OpenAI and Google providers call their public REST APIs directly and have not been run against the
  live services from this repository yet.
