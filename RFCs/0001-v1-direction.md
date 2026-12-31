# RFC 0001: Direction for v1.0

- **Status:** Draft. Implemented in the 1.0 beta; the specification in `spec/` is what counts. Every syntax example below is a sketch for discussion.
- **Affects:** grammar, IR, diagnostics, presets, tooling

> History: "v0.1" below is an early camera-only version of the language. It is now part of 1.0 and is not
> published on its own.

## Summary

v0.1 covers one verb group, camera choreography, on one runtime, Three.js. This RFC sets out the direction
for v1.0: more verb groups under the same grammar, a cue system, multi-scene composition, a frozen IR
1.0.0, a second reference runtime and an adapter protocol for other engines. It is the umbrella; each part
below needs its own RFC with full grammar, meaning, IR and fixtures before it is implemented.

## Motivation

The goal for v1.0 is a language for how experiences unfold in space and time, not only how a camera
moves. The table is the stated target.

| | v0.1 | v1.0 |
|---|---|---|
| Category | Camera choreography for Three.js | Spatial-temporal intent language |
| Verb groups | Camera | Camera, objects, lights, audio, sequence, cues |
| IR | Single scene, single lane | Multi-scene, multi-lane, cue-bound |
| Runtimes | Three.js reference | Three.js reference, Blender, adapter skeletons |
| Adapters | None | Adapter protocol and 4 skeletons (Unity, Unreal, After Effects, glTF) |
| AI tooling | 4 MCP tools | 6 MCP tools and a structured-output schema |
| Benchmark | Camera prompts | 50 prompts across all verb groups |
| Governance | Stated | Full policy, working RFC process, certification |

## Design principles carried over from v0.1

These are what make the language checkable and writable by a model. v1.0 keeps all of them.

1. One statement per line; no nesting, variables, loops or functions.
2. Things are referred to by name. Numbers appear in declarations, not in actions.
3. Speeds are words with normative presets; durations are explicit.
4. Every script valid in v0.1 stays valid and keeps its meaning.
5. Every mistake is a diagnostic with a code, a position and a suggested fix.
6. The IR is engine-neutral JSON. Runtimes read the IR, never the source.
7. Kinema never authors the world. It directs things that already exist in it.

## Parts

Each part becomes its own RFC. The sketches show intent only.

### A. Lanes

Today moves run one after another in a single implicit camera lane. Other verb groups need to run at the
same time as the camera. Proposal: every statement belongs to a lane decided by its subject (camera, a
named object, a named light, a named sound). Statements in the same lane run in order; lanes run in
parallel. A `then` / `meanwhile` distinction or an explicit `at <time>` anchor is an open question (see
below).

### B. Objects

Refer to things the world already contains, by name, and move them with the same vocabulary as the camera.

```
object door
move door to open_position slowly
spin statue fast for 4s
show banner
hide banner
```

Kinema would not create geometry. An `object` statement declares that the world provides something with
that name; a runtime reports a missing one when it attaches.

### C. Lights

```
light key
dim key slowly for 3s
brighten key to 80% for 2s
```

### D. Audio

```
sound theme
play theme
fade out theme for 2s
```

### E. Cues

Named points that tie the timeline to events, in both directions: the script can wait for one, and a
runtime can report one.

```
cue reveal
wait for click
at reveal play theme
```

This is what makes a script interactive rather than a fixed-length clip, and it changes what `duration`
means. That needs care: v0.1's guarantee that a script has one computed duration must still hold for
scripts without waits.

### F. Scenes and transitions

Several `scene` blocks in one file, with a named transition between them.

```
scene "lobby"
...
transition to "gallery" with fade for 1s
```

### G. IR 1.0.0

Generalise the IR from `camera.moves` to a list of lanes, each with a subject and timed actions, plus
cues and scenes. Requirements:

- A v0.1 IR document can be converted to 1.0.0 mechanically.
- Unknown verb groups are skippable: a runtime that implements only the camera group can still play the
  camera lane of any document and must say which lanes it ignored.
- Once 1.0.0 is published it is frozen; 1.x only adds.

### H. Adapter protocol and runtimes

Define what a runtime must provide, independent of engine: resolve a name to an object, read and write a
small set of properties (transform, field of view, intensity, gain, visibility), and report time. The
Three.js runtime is refactored onto that protocol; Blender is the second full implementation; Unity,
Unreal, After Effects and glTF start as skeletons with the conformance tests they must pass.

### I. Certification

A published procedure by which any implementation can run the conformance suite and state
"Kinema v1.0 compliant", with the exact suite version and results.

### J. AI tooling

Two more MCP tools and a JSON schema for structured output. Which two is open; candidates are a formatter
tool and a tool that explains a compiled IR in plain language.

## Compatibility

Additive. v0.1 scripts are single-lane camera scripts in v1.0 and compile to an IR that converts to the
1.0.0 shape without loss.

## What cannot be designed here

Some v1.0 goals are outcomes, not features, and are met only by other people's work:

- at least three independent implementations,
- named companies or studios that have integrated the IR,
- benchmark results across at least three model families.

The project can make these easy (clear spec, conformance suite, adapter skeletons, a runnable benchmark)
but cannot produce them, and must never claim them before they are real.

## Open questions

1. **Concurrency syntax.** Implicit lanes by subject, explicit `meanwhile`, or absolute `at 3s` markers?
   This is the most consequential choice: it decides whether scripts stay readable as a shot list.
2. **Waits and duration.** How is a script with `wait for` scrubbed, looped and benchmarked?
3. **Naming world objects.** How does a script learn which names a world provides, so that a model does
   not invent them?
4. **Units for non-spatial verbs.** Percent, decibels, lumens, or presets only?
5. **Order of work.** Which verb group is specified first. Suggested: lanes and objects, since lights and
   audio reuse the same machinery.
