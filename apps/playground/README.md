# Kinema playground

A small page that exercises the compiler and the Three.js player.

```bash
npm install
npm run playground          # dev server
npm run playground:build    # static build in apps/playground/dist
```

## Build with buttons

The page opens on the builder, for making a scene without typing or knowing any Kinema words.

- **Add a step** with a picture button. Each says what it does in one plain sentence. The search box
  finds a button from everyday words ("go around", "boing", "bigger"); Enter adds the first match.
- **Change a step** with its controls: drop-downs for which thing and which place, buttons for slow,
  normal and fast and for left or right, sliders for how long and how big, and a checkbox for "at the
  same time as the step before".
- **Reorder** with the ↑ and ↓ buttons, or by dragging. Dragging is never the only way.
- **Undo** and Redo cover every change.
- Every change plays straight away from the step that changed ("Play after every change"; off by default
  when the system asks for reduced motion). "Watch" replays one step.
- A step that cannot work says why on the step itself, in plain words.
- "Show the script this makes" shows the Kinema script; "Write it myself" lets you edit it by hand.

The buttons, labels and descriptions come from `spec/v1.0/everyday-words.json`, the same list AI tools
use. `src/builder.ts` is the model (steps to script, undo, search), tested in `test/builder.test.ts`;
`src/builder-ui.ts` is the screen. The design follows W3C's "Making Content Usable for People with
Cognitive and Learning Disabilities": plain words, labelled controls, consistency, undo. It has been
checked by automated browser runs, not yet by the people it is for.

## Write it myself

- Edit the script on the left; it recompiles as you type and diagnostics appear under the editor.
- Play, pause, scrub, or advance one fixed step (1/60 s). "Fixed step" drives the player from a
  deterministic clock: each rendered frame advances exactly 1/60 s.
- "Dispose player" calls `dispose()`; "Recreate player" builds a new one at the same time.
- The camera panel shows position, target, FOV, roll and the move in progress.
- The stage panel shows the scene, every object, light and sound the scene declares, and a log of
  cues, waits and scene changes. When a script stops at `wait for <event>`, a "Signal" button continues it.
- `?preset=<id>` opens a preset directly: `gallery`, `pan`, `tilt`, `push`, `straight-down`,
  `tilt-past-vertical`, `anchor-override`, `v1-reveal`, `v1-wait`, `v1-scenes`.

`straight-down`, `tilt-past-vertical` and `anchor-override` surface known limits. The playground
reports them; it does not change them.

## Kinema 1.0 (draft)

The playground compiles with the draft 1.0 compiler, so it runs the full language: objects, lights,
audio, `meanwhile`, cues, waits and several scenes with fades. Every v0.1 script is also a 1.0 script
and directs the camera identically.

A script directs things the world already has, by name. The playground world has:

| Kind | Names |
|---|---|
| objects | `statue`, `crate`, `orb`, `door` |
| lights | `key`, `fill`, `spot` |
| sounds | `hum`, `chime`, `theme` (synthesised in the browser; "Mute" silences them) |

A name the world lacks is reported under the camera panel, and those lines play without effect.
