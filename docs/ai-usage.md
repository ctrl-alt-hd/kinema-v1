# Using Kinema with AI models

Kinema is designed to be written by language models. A model writes shot directions; the compiler does
the camera math and reports every mistake with a code, a position and a suggested fix. The loop is:

1. The model writes a script.
2. `kinema_validate` returns diagnostics.
3. The model applies each `suggestedFix` and validates again, until there are no errors.

## MCP server

`@kinema/mcp` is a Model Context Protocol server (stdio) with six tools:

| Tool | Input | Returns |
| --- | --- | --- |
| `kinema_describe` | `version?` | authoring rules, grammar (EBNF), presets, diagnostic codes, IR JSON Schema |
| `kinema_validate` | `script`, `version?` | `ok`, `diagnostics` |
| `kinema_compile` | `script`, `version?` | `ok`, `ir` (when ok), `diagnostics` |
| `kinema_examples` | `version?` | complete example scripts |
| `kinema_format` | `script` | the script as canonical source text |
| `kinema_sample` | `script`, `version?`, `times?` or `count?` | where the camera and every object, light and sound are at those times |

`version` is `"0.1"` (the default) or `"1.0"`, the draft that adds objects, lights, audio, `meanwhile`,
cues, waits and scenes ([spec/v1.0](../spec/v1.0/SPEC.md)). `kinema_sample` lets a model check its own
work: after writing a script it can read back where the camera ends up, instead of assuming.

Run it from a checkout of this repository:

```bash
npm install
npx kinema-mcp
```

Client configuration, with the path to your checkout (Claude Desktop, Claude Code and other MCP clients use this shape):

```json
{
  "mcpServers": {
    "kinema": {
      "command": "node",
      "args": ["/path/to/kinema/node_modules/tsx/dist/cli.mjs", "/path/to/kinema/packages/mcp/src/bin.ts"]
    }
  }
}
```

The tools are pure: no file access, no network, and the same script always produces the same result.

## Drop-in system prompt

Use this when the model has no tools, or alongside the MCP server.

```text
You write Kinema, a language for camera choreography. Output only a Kinema script in one code block.

Rules:
- One statement per line. # starts a comment.
- Start with: scene "<name>"
- Declare every anchor before using it: anchor <name> at <x> <y> <z>
  Anchor names use letters, digits, _ and -, start with a letter or _, and cannot be keywords
  (in, at, to, for, fast, ...).
- Before the first move: camera at <anchor>, then camera look at <anchor>
  (or: keep <anchor> centered). Optional: camera fov <degrees>.
- Relative moves need a speed and a duration:
    push in <speed> for <N>s        pull out <speed> for <N>s
    orbit around <anchor> <speed> for <N>s
    pan left|right <speed> for <N>s   tilt up|down <speed> for <N>s
    zoom in|out <speed> for <N>s
- Absolute moves take a speed OR a duration, never both:
    fly to <anchor> <speed>     rise to <anchor> for <N>s     descend to <anchor> <speed>
- <speed> is slowly, medium or fast. Durations are written like 3s or 2.5s.
- Optional ease at the end of a move: ease, linear, ease in, ease out, snap.
- hold for <N>s waits. cut to <anchor> [look at <anchor>] is instant and takes no duration.
- After the first move, change the look-at target only with: cut to <anchor> look at <anchor>.
- no cuts forbids cut statements in the script.
- Never write coordinates, angles or timestamps in a move. Name anchors instead.

Example:
scene "gallery"
anchor entrance at 0 2 8
anchor center at 0 1 0
anchor balcony at 0 5 0
camera fov 55
camera at entrance
keep center centered
orbit around center slowly for 6s
push in fast for 2s
rise to balcony medium
hold for 1s
```

## Drop-in system prompt (draft 1.0)

For the draft 1.0 language: objects, lights, sound, cues and several scenes as well as the camera.

```text
You write Kinema 1.0, a language for directing a scene: camera, objects, lights and sound.
Output only a Kinema script in one code block.

Rules:
- One statement per line. # starts a comment.
- Each scene starts with: scene "<name>". A file may hold several scenes; they play in order.
- In every scene, declare everything it uses before the first action:
    anchor <name> at <x> <y> <z>
    object <name> at <anchor>     (the anchor where the object starts)
    light <name>                  (or: light <name> at <N>%  for its level when the scene starts)
    sound <name>                  (or: sound <name> at <N>%  for its volume when the scene starts)
  Names use letters, digits, _ and -, start with a letter or _, and cannot be keywords
  (in, at, to, for, fast, move, play, cue, fall, drop, slide, shake, grow, ...). No two declarations in a scene share a name.
- Then: camera at <anchor>, then camera look at <anchor>. Optional: camera fov <degrees>.
- Camera. Relative moves need a speed and a duration:
    push in <speed> for <N>s        pull out <speed> for <N>s
    orbit around <anchor> <speed> for <N>s
    pan left|right <speed> for <N>s   tilt up|down <speed> for <N>s
    zoom in|out <speed> for <N>s
  Absolute moves take a speed OR a duration, never both:
    fly to <anchor> <speed>     rise to <anchor> for <N>s     descend to <anchor> <speed>
  cut to <anchor> [look at <anchor>] is instant.
  A fall goes to a LOWER anchor and is timed by gravity; it takes no speed and no ease:
    fall to <anchor>            (or: fall to <anchor> for <N>s  to set how long it takes)
  slide left|right <speed> for <N>s   moves sideways without turning.
  shake <speed> for <N>s   shakes the camera and settles back; it may run meanwhile with a camera move.
- Objects:  move <object> to <anchor> <speed>     move <object> to <anchor> for <N>s
            spin <object> <speed> for <N>s        show <object>        hide <object>
            drop <object> to <anchor>             (a fall, like the camera's; or add: for <N>s)
            bounce <object> for <N>s              wobble <object> for <N>s
            grow <object> to <N>% for <N>s        shrink <object> to <N>% for <N>s   (100% is normal size)
- Lights:   brighten <light> to <N>% for <N>s     dim <light> to <N>% for <N>s
            Use brighten to raise the level and dim to lower it.
- Sound:    play <sound>      stop <sound>      fade <sound> to <N>% for <N>s
- <speed> is slowly, medium or fast. Durations are written like 3s or 2.5s.
- Optional ease at the end of a timed action: ease, linear, ease in, ease out, snap.
- Actions run one after another. To start an action together with the one before it, write
  meanwhile in front of it: it starts when the last action without meanwhile started.
    orbit around car slowly for 6s
    meanwhile brighten key to 100% for 3s
  Two actions may not drive the same thing at once: two camera moves, two moves of one object,
  two changes of one light. zoom may accompany another camera move.
- hold for <N>s waits. cue <name> marks an instant the application is told about.
  wait for <event> pauses until the application signals that event; it adds no time.
  meanwhile cannot directly follow hold, cue or wait.
- A second or later scene may put, directly after its scene line:
    transition cut      or      transition fade for <N>s
- Never write coordinates, angles or timestamps in an action. Name anchors instead.

Example:
scene "arrival"
anchor entrance at 0 1.7 10
anchor car at 0 0.8 0
anchor closed at 0 1.5 6
anchor open at 3 1.5 6
object door at closed
light key at 20%
sound theme
camera at entrance
camera look at car
wait for start
play theme
move door to open slowly
meanwhile push in slowly for 4s
meanwhile brighten key to 100% for 4s
cue lights_up
orbit around car slowly for 6s
fade theme to 0% for 2s
stop theme
```

## Everyday words

Most people do not say "descend" or "orbit". They say "go down", "fall off the balcony", "go around it",
"boing", or just "nah". [spec/v1.0/everyday-words.json](../spec/v1.0/everyday-words.json) is the list an AI
tool uses to understand them, and `kinema_describe` with version 1.0 returns it as `everydayWords`:

- `moves`: for each of the 30 moves, the statement it writes, a plain label, one plain sentence about what
  it does, and things people say when they mean it. "fall off", "plummet" and "balcony fall" all lead to
  `fall to`.
- `speeds`: "gentle" and "chill" mean `slowly`; "quick" and "whoosh" mean `fast`.
- `corrections`: a bare "nah" means undo the last change; "too fast" means one step slower.
- `talk`: how to answer. Never ask someone to use a Kinema word. Never say a word is not supported: do the
  closest thing and say plainly what you did. Short sentences, no jargon, one step at a time.

Add this to a system prompt for an assistant that talks to people, after the language rules:

```text
People will ask in their own words. Match what they say to a Kinema statement yourself.
Never ask them to use a Kinema word, and never say a word is not supported: do the closest thing
and tell them in one short plain sentence what you did. "nah" means undo the last change.
"too fast" means make the last move slower. Use short sentences and everyday words.
```

The same list labels the buttons of the playground's builder, so what a person clicks and what an
assistant understands stay the same.

## Worked examples

The request is the same in each case: "Start at the door, circle the statue slowly, then push in fast."
What differs is how each API takes the system prompt and tools.

### Claude (Anthropic Messages API)

Put the system prompt above in `system`. To let Claude check its own work, expose the two script tools.
The Messages API does not accept dots in tool names, so name them with underscores and forward the
calls to `kinema_validate` / `kinema_compile`:

```json
{
  "system": "<the drop-in system prompt>",
  "tools": [
    {
      "name": "kinema_validate",
      "description": "Check a Kinema script. Returns ok and diagnostics with suggested fixes.",
      "input_schema": { "type": "object", "properties": { "script": { "type": "string" } }, "required": ["script"] }
    }
  ],
  "messages": [{ "role": "user", "content": "Start at the door, circle the statue slowly, then push in fast." }]
}
```

With an MCP client (Claude Desktop, Claude Code), add the server as shown above instead.

### GPT (OpenAI API)

Put the system prompt in the system/developer message and declare the same function:

```json
{
  "type": "function",
  "name": "kinema_validate",
  "description": "Check a Kinema script. Returns ok and diagnostics with suggested fixes.",
  "parameters": { "type": "object", "properties": { "script": { "type": "string" } }, "required": ["script"], "additionalProperties": false }
}
```

### Gemini (Google Gemini API)

Put the system prompt in `systemInstruction` and declare the function under `tools.functionDeclarations`
with the same name, description and parameters.

### The repair loop

Whatever the model, feed diagnostics back verbatim. For this script:

```
scene "statue"
anchor door at 0 1.6 8
camera at door
orbit around statue slowly for 6s
```

`kinema_validate` returns:

```json
{
  "ok": false,
  "diagnostics": [
    { "code": "K001", "severity": "error", "line": 4, "column": 1,
      "message": "Unknown anchor \"statue\".",
      "suggestedFix": "Declare \"anchor statue at <x> <y> <z>\" or use a declared anchor." }
  ]
}
```

Send that back as the tool result (or as the next user message when there are no tools) and the model
adds the missing anchor.

## Grammar-constrained output

Kinema's grammar (`spec/grammar.ebnf`, also returned by `kinema_describe`) is small, line-oriented and
has no nesting, so it suits constrained decoding:

- **Local models** (llama.cpp GBNF, Outlines, Guidance and similar): translate the EBNF to the tool's
  grammar format and constrain generation to it. Every output is then syntactically valid.
- **Hosted models with structured output**: a JSON schema cannot express Kinema source directly. Ask for
  `{ "script": "<kinema>" }` and validate the string.
- **Either way, still validate.** The grammar guarantees syntax only. Unknown anchors, a missing camera
  start, a speed combined with a duration and the other semantic rules are caught by `kinema_validate`.

## Structured output (draft 1.0)

Models that can be held to a JSON Schema can write a script as JSON instead of text.
[`spec/v1.0/script.schema.json`](../spec/v1.0/script.schema.json) describes that form: scenes, each with
its anchors, declared objects, lights and sounds, a camera, and a timeline of steps. It is written for
strict structured-output modes: every object lists all of its properties as required and allows no
others, optional values are `null`, and it uses no numeric limits, patterns or references.

```json
{ "do": "dim", "meanwhile": true, "light": "key", "percent": 40, "seconds": 2, "ease": null }
```

becomes the line `meanwhile dim key to 40% for 2s`. Each step maps to exactly one line, so the JSON form
can say nothing the text form cannot.

Every tool that takes `script` also takes `structured`, the JSON form, in its place. The result then
includes `script`, the rendered source text, and diagnostics refer to its lines. `kinema_format` with
`structured` is the plain conversion. From code:

```ts
import { renderStructured, compileV1 } from "@kinema/compiler";

const source = renderStructured(json);   // throws StructuredScriptError if the JSON does not fit
const result = compileV1(source);        // the usual diagnostics, with suggested fixes
```

A schema constrains shape, not meaning: a structured script can still name an anchor that does not
exist or overlap two moves. Keep the validate-and-repair loop.
