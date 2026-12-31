# Kinema Specification — Version 1.0.0 (beta)

**Status:** Beta. Implemented by the parser, the compiler, the runtimes and the tools in this repository; the command line and the MCP tools use 0.1.0 unless told otherwise. Nothing here is normative until it replaces `spec/SPEC.md`.  
**Builds on:** Kinema 0.1.0 (`spec/SPEC.md`). Everything in 0.1.0 holds unless this document changes it.

Kinema is a declarative language for describing how experiences unfold in space and time. A source file
compiles to a deterministic, engine-neutral Intermediate Representation (IR) that a runtime executes.

---

## 1. What 1.0 adds

| | 0.1.0 | 1.0.0 |
|---|---|---|
| Verb groups | camera | camera, objects, lights, audio |
| Timeline | one action at a time | actions may run together (`meanwhile`) |
| Interaction | none | cues and waits |
| Scenes | one per file | several per file, with transitions |
| IR | one scene, one camera lane | scenes, each with a lane per subject |

## 2. Compatibility

1. Every program valid in 0.1.0 is valid in 1.0.0 and directs the camera identically, with one exception:
   a 0.1.0 program that uses one of the new reserved words (§4) as an anchor name must rename that anchor.
2. A 0.1.0 IR document converts to 1.0.0 without loss (§11.3).
3. The 1.0.0 IR is frozen on release. 1.x versions only add optional fields, new action types and new
   subject kinds. A runtime must ignore subject kinds and optional fields it does not know, and must
   report which lanes it ignored.

## 3. Design rules

These rules are why a script can be checked line by line and written reliably by a model. Extensions must
keep them.

1. One statement per line. No nesting, variables, loops, conditionals or functions.
2. Subjects are referred to by name. Coordinates appear only in `anchor` declarations.
3. Speeds are words with normative presets; durations are explicit.
4. A script without `wait` has exactly one duration, computed by the compiler.
5. Kinema does not author the world. Objects, lights and sounds exist in the world; a script declares the
   names it will direct and a runtime binds them.

## 4. Lexical structure

As 0.1.0, plus the percent literal: a number immediately followed by `%` (`40%`). The new keywords are
reserved and cannot be used as names: `object light sound move spin show hide dim brighten play stop fade
meanwhile cue wait transition fall slide shake drop bounce wobble grow shrink`.

## 5. Scenes

A file contains one or more scenes. `scene "<name>"` begins a scene; every following statement belongs to
it until the next `scene`. Scene names are unique in a file (K021).

Declarations are per scene: anchors, objects, lights, sounds, cues, the camera's start and `no cuts` do
not carry over. Each scene needs `camera at` (K003).

Scenes play in file order. A scene after the first may begin with one `transition` statement, directly
after its `scene` line (K020 otherwise):

- `transition cut` (the default): the new scene replaces the old one instantly.
- `transition fade for <N>s`: during the first N seconds of the new scene, the runtime cross-fades from
  the final frame of the previous scene. The fade does not add time; it overlays the start of the scene, and must not be longer than the scene
  (K020).

## 6. Subjects

| Declaration | Meaning |
|---|---|
| `object <name>` | The world provides an object with this name. |
| `object <name> at <anchor>` | As above, and the object starts at the anchor. The runtime places it there when the scene starts. |
| `light <name> [at <N>%]` | The world provides a light. Level is a percentage of its authored intensity. Default 100 %. |
| `sound <name> [at <N>%]` | The world provides a sound. Volume in percent. Default 100 %. Sounds start stopped. |

Names of objects, lights, sounds and cues share one namespace per scene (K018). Anchors keep their own
namespace, so an anchor and an object may share a name.

A runtime that cannot bind a declared name must report it when it attaches, before playback.

## 7. The timeline

Each scene has a clock starting at 0 and a **cursor**, also starting at 0.

- A timed statement without `meanwhile` starts at the cursor. The cursor then moves to its end. The
  statement becomes the **lead**.
- `meanwhile <action>` starts when the current lead started. It does not move the cursor and does not
  become the lead. There must be a lead (K017).
- `hold for <N>s` moves the cursor forward N seconds. `hold`, `cue` and `wait` clear the lead.
- The scene's duration is the latest end of any action, or the cursor if that is later.

Instant actions (`cut`, `show`, `hide`, `play`, `stop`) have zero duration.

### 7.1 Channels

Each action drives one channel of one subject:

| Subject | Channel | Actions |
|---|---|---|
| camera | pose | push in, pull out, orbit, pan, tilt, fly to, rise to, descend to, fall to, slide, cut |
| camera | fov | zoom |
| camera | shake | shake |
| object | position | move, drop, bounce |
| object | rotation | spin, wobble |
| object | size | grow, shrink |
| object | visibility | show, hide |
| light | level | dim, brighten |
| sound | playback | play, stop |
| sound | volume | fade |

`hold` drives no channel: it only moves the cursor. Two actions on the same channel of the same subject must not overlap in time (K016). Intervals are
half-open: an action may start at the instant another ends. Within a channel, each action starts from the
state the previous one left.

### 7.2 Cues and waits

- `cue <name>` marks the cursor's current time. A runtime reports the cue when playback reaches it.
- `wait for <event>` places a gate at the cursor's current time. During interactive playback the runtime
  stops the clock at the gate until the host signals that event. Event names are free identifiers.

Cues and gates that share an instant act in the order they are written: a cue written before a gate is
reported when playback reaches the gate, one written after it once the gate opens. A signal that arrives while playback is not stopped at that gate is ignored.

Gates do not add time. Seeking, sampling and export address scene time directly and ignore gates, so a
script with waits still has one computed duration and one pose per instant.

## 8. Verb groups

### 8.1 Camera

Unchanged from 0.1.0 §5–§6, with one relaxation that follows from channels: `zoom` drives the `fov`
channel, so it may accompany a move on the `pose` channel.

```kinema
orbit around car slowly for 6s
meanwhile zoom in slowly for 6s
```

Three camera statements are new:

| Statement | Meaning |
|---|---|
| `fall to <anchor>` | Straight line to an anchor that is lower than the camera (K022 otherwise), starting from rest and speeding up: the distance covered grows with the square of the time. The duration is that of a real fall through the height difference `h`: `√(2h ÷ 9.81)` seconds. |
| `fall to <anchor> for <N>s` | The same curve, stretched or squeezed to N seconds. |
| `slide left\|right <speed> for <N>s` | Moves the camera sideways by rate × N meters without turning it: the look-at point moves with it. Sideways is horizontal and at a right angle to the view direction; for a camera that looks straight up or down it is the x axis. |
| `shake <speed> for <N>s` | Shakes the camera and returns it exactly to where it was. The speed word says how hard. |

A fall takes no speed and no ease: gravity sets both. `slide` accepts an ease.

`shake` drives its own channel, so it may accompany any other camera action, and it does not change
where later moves start. At `s` seconds into a shake that lasts `N` seconds, with amplitude `A` meters
(`presets.md`), the camera position is displaced by

```
x = A · e · sin(2π · 7 · s)
y = A · e · sin(2π · 9 · s + 1)
z = A · e · sin(2π · 5 · s + 2)        where e = sin(π · s ÷ N)
```

and the look-at point is not displaced. The displacement is zero at both ends, so a shake never makes
the camera jump.

### 8.2 Objects

| Statement | Meaning |
|---|---|
| `move <object> to <anchor> <speed>` | Straight line to the anchor; duration is distance ÷ rate. Needs a known start (K019). |
| `move <object> to <anchor> for <N>s` | Straight line to the anchor in N seconds. |
| `spin <object> <speed> for <N>s` | Rotates about the vertical axis through the object's origin, counter-clockwise seen from above, by rate × N degrees. |
| `drop <object> to <anchor>` | As the camera's `fall to`: straight line to a lower anchor (K022), speeding up from rest, timed by gravity. Needs a known start (K019). |
| `drop <object> to <anchor> for <N>s` | The same curve in N seconds. |
| `bounce <object> for <N>s` | Hops on the spot and ends where it began. `H` hops, each lower than the last: at fraction `u` of the way through, the object is `0.3 · (1 − u) · |sin(π · H · u)|` meters above its position, where `H` is N ÷ 0.5 rounded, and at least 1. An object whose position is not known does not move. |
| `wobble <object> for <N>s` | Rocks about the vertical axis and ends as it began: `15 · (1 − u) · sin(2π · S · u)` degrees from its rotation, with `S` swings counted like hops. |
| `grow <object> to <N>% for <N>s` / `shrink …` | Changes size from its current value to the target, as a percentage of the size the world gave the object. The two verbs compile identically; the one that contradicts the direction is W004. Sizes are clamped to 0–1000 % (W003). |
| `show <object>` / `hide <object>` | Makes the object visible or invisible, instantly. |

`move`, `spin`, `grow` and `shrink` accept an ease; `drop`, `bounce` and `wobble` have a fixed shape and take none. After a `move`, the object's position is the target anchor. An object declared
without `at` starts where the world has it; if the runtime cannot tell, the object appears at the target
when the move completes.

A subject keeps the state the world gave it in any scene that does not declare it: when a scene ends, a
runtime puts the subjects that the next scene does not declare back as it found them.

### 8.3 Lights

`dim <light> to <N>% for <N>s` and `brighten <light> to <N>% for <N>s` change the level from its current
value to the target, with an optional ease. The two verbs compile identically; using the one that
contradicts the direction is W004. Levels are clamped to 0–400 % (W003).

### 8.4 Audio

| Statement | Meaning |
|---|---|
| `play <sound>` | Starts the sound from its beginning, at its current volume. |
| `stop <sound>` | Stops it. |
| `fade <sound> to <N>% for <N>s` | Changes volume from its current value to the target, with an optional ease. Clamped to 0–100 % (W003). |

Fading to 0 % does not stop a sound. A sound's own length is not known to the compiler and does not
affect the scene's duration.

## 9. Validation

All 0.1.0 checks apply per scene. In addition: K015–K022 and W003–W004 as defined in `errors.md`.
`no cuts` forbids camera `cut` statements in its scene; scene transitions are not cuts.

## 10. Compilation

For each scene, in order:

1. Collect declarations; check names (K001, K011, K015, K018).
2. Walk timed statements, assigning start and end from the cursor rules of §7.
3. Per channel, order actions by start time, check overlap (K016), and resolve each from the state the
   previous one left. Camera `pose` resolution is 0.1.0 §10.
4. Emit the scene with times relative to its own start, then set its `start` and `end` in file time.

The file's `duration` is the sum of scene durations. Numbers are rounded to 6 decimal places.

## 11. Intermediate representation

### 11.1 Shape

```
{ language: "kinema", spec: "1.0.0", duration, scenes: [ scene, … ] }

scene = {
  name, world?, start, end, duration,
  transition: { type: "cut", duration: 0 } | { type: "fade", duration },
  anchors: { name: [x, y, z] },
  camera:  { fov, start: { position, lookAt? }, moves: [ … ] },
  objects?: { name: { at?, visible, actions: [ … ] } },
  lights?:  { name: { level, actions: [ … ] } },
  sounds?:  { name: { volume, actions: [ … ] } },
  events?: [ { type: "cue" | "wait", name, time } ],
  constraints?: { noCuts }
}
```

`events` lists cues and gates in source order; for a gate, `name` is the event it waits for.

Every action has `id`, `type`, `start`, `end` and `duration`, in seconds from the start of its scene.
Camera move ids are `m1, m2, …`; all other action ids are `a1, a2, …`, both in source order. Ids are
unique within a scene. `spec/v1.0/ir.schema.json` is the normative schema.

### 11.2 Action types

| Lane | Types |
|---|---|
| camera | the eleven 0.1.0 move types, unchanged; `fall_to` (`target`, `rate?: 9.81`, `unit: "m/s2"`), `slide` (`direction`, `speed`, `rate`, `unit: "m/s"`, `ease`), `shake` (`speed`, `amplitude`, `unit: "m"`) |
| object | `move_to` (`target`, `speed?`, `rate?`, `unit: "m/s"`, `ease`), `spin` (`speed`, `rate`, `unit: "deg/s"`, `ease`), `show`, `hide`, `drop_to` (`target`, `rate?: 9.81`, `unit: "m/s2"`), `bounce` (`height`, `hops`, `unit: "m"`), `wobble` (`angle`, `swings`, `unit: "deg"`), `scale` (`verb`, `from`, `to`, `unit: "%"`, `ease`) |
| light | `level` (`verb`, `from`, `to`, `unit: "%"`, `ease`) |
| sound | `play`, `stop`, `volume` (`from`, `to`, `unit: "%"`, `ease`) |

`fall_to` and `drop_to` carry `rate` when gravity set the duration and omit it when the script did.

`hold` appears in the camera lane, as in 0.1.0, so the camera lane of a 0.1.0 script is identical in both
versions. A scene whose camera never moves has an empty camera lane. A scene needs at least one
action, hold, cue or wait (K014).

### 11.3 Converting a 0.1.0 document

Wrap it: the 0.1.0 `scene`, `world`, `anchors`, `camera` and `constraints` become one scene object with
`name` = `scene`, `start` = 0, `end` = `duration`, and `transition` = cut. Set `spec` to `"1.0.0"`.
Nothing else changes.

## 12. Runtimes and adapters

A conforming runtime, for any engine, provides:

1. **Binding:** resolve each declared object, light and sound name to something in the world, and report
   any it cannot.
2. **Sampling:** for any scene time, the camera pose and field of view, each object's position, rotation
   about the vertical axis and visibility, each light's level and each sound's volume. Sampling is a pure
   function of time.
3. **Playback:** play, pause, seek, loop; stop at gates and resume on a signal; report cues and the end.
4. **Scope:** write only to the camera and the subjects the script declares.

A runtime may implement a subset of subject kinds. It must then state which, and must ignore the others
without failing.

[ADAPTERS.md](ADAPTERS.md) is the adapter protocol: coordinates and units, the baked-tracks format for
engines without a sampler of their own, the duties above in full, and how an adapter is checked.

## 13. Conformance and certification

An implementation is **Kinema 1.0 conforming** when it passes every fixture in the 1.0 conformance suite
for the parts it implements:

- *compiler conformance:* source → IR, and source → diagnostics;
- *runtime conformance:* IR → sampled state at the suite's sample times, within the stated tolerances.

A conformance claim states the suite version, the parts covered and the fixtures passed. The tolerances,
the checker and the wording of a claim are in [conformance/README.md](../../conformance/README.md).

## 14. Open points before 1.0.0 is final

1. Whether `spin` needs a direction word.
2. Whether a light needs colour, and a sound needs looping, in 1.0 or in 1.x.
3. Whether `at <cue>` is needed in addition to `meanwhile`.
4. Whether the runtime tolerances in `conformance/README.md` hold up once an engine that computes in
   32-bit floats over large coordinates is checked against them.
