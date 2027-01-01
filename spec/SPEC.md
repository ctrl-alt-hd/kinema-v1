# Kinema Specification — Version 1.0 Beta

**Status:** Beta. Implemented by the parser, the compiler, the runtimes and the tools in this repository. It can still change until it is final; §14 lists what is open.  
**License:** Apache-2.0 (code) · CC-BY-4.0 (this document)

Kinema is a declarative language for describing how experiences unfold in space and time. A source file
compiles to a deterministic, engine-neutral Intermediate Representation (IR) that a runtime executes.

Where this document and any other document disagree, this document wins; for syntax, `grammar.ebnf` wins.

---

## 1. Scope

A Kinema script directs a scene: the camera, and the objects, lights and sounds the scene declares by
name, over time. It can mark instants for the application (cues), pause for it (waits), and hold several
scenes with transitions between them.

Kinema does not describe geometry, materials, shaders, physics or assets. Those belong to the world, the
application's own code, that a script is attached to.

## 2. Versioning

Kinema uses semantic versioning, `MAJOR.MINOR.PATCH`, for the language and the IR together. An IR document
carries the version it was compiled for in `spec`.

- **Major:** may remove something or change its meaning.
- **Minor:** adds statements, action types, subject kinds or optional IR fields. Every script that was
  valid stays valid and keeps its meaning.
- **Patch:** clarifies, and changes no behavior.

The 1.0.0 IR is frozen when 1.0 is final. A runtime must ignore subject kinds and optional fields it does
not know, and must report which lanes it ignored.

## 3. Design rules

These rules are why a script can be checked line by line and written reliably by a model. Extensions must
keep them.

1. One statement per line. No nesting, variables, loops, conditionals or functions.
2. Subjects are referred to by name. Coordinates appear only in `anchor` declarations.
3. Speeds are words with normative presets; durations are explicit.
4. A script without `wait` has exactly one duration, computed by the compiler.
5. Kinema does not author the world. Objects, lights and sounds exist in the world; a script declares the
   names it will direct and a runtime binds them.

## 4. Lexical structure and grammar

Source files are UTF-8 with LF or CRLF line endings.

- **Lines:** each statement occupies one line. Blank lines are ignored. Indentation has no meaning.
- **Comments:** `#` to the end of the line. Comments do not appear in the IR.
- **Names:** `[a-zA-Z_][a-zA-Z0-9_-]*`.
- **Strings:** double-quoted. `\"` is a literal quote; there are no other escapes.
- **Numbers:** optional `-`, digits, optionally `.` and digits. Write `0.5`, not `.5`.
- **Durations:** a number immediately followed by `s` (`4s`, `2.5s`).
- **Percentages:** a number immediately followed by `%` (`40%`).

The keywords are lowercase. They are reserved and cannot be used as names:

```
scene world anchor camera at look keep centered fov push pull in out orbit around pan left right
tilt up down zoom fly to rise descend hold for cut no cuts slowly medium fast ease linear snap
object light sound move spin show hide dim brighten play stop fade meanwhile cue wait transition
fall slide shake drop bounce wobble grow shrink by degrees rising lowering loop
```

The grammar is [grammar.ebnf](grammar.ebnf), and it is normative.

## 5. Scenes and setup

### 5.1 Scenes

A file contains one or more scenes. `scene "<name>"` begins a scene and must come before any other
statement (K013); every following statement belongs to it until the next `scene`. Scene names are unique
in a file (K021). Each scene needs at least one action, hold, cue or wait (K014).

Declarations are per scene: anchors, objects, lights, sounds, cues, the camera's start and `no cuts` do
not carry over.

Scenes play in file order. A scene after the first may begin with one `transition` statement, directly
after its `scene` line (K020 otherwise):

- `transition cut` (the default): the new scene replaces the old one instantly.
- `transition fade for <N>s`: during the first N seconds of the new scene, the runtime cross-fades from
  the final frame of the previous scene. The fade does not add time; it overlays the start of the scene,
  and must not be longer than the scene (K020).

### 5.2 Setup statements

| Statement | Meaning |
|---|---|
| `world "<path>"` | Optional. Records which world module the script was written for. The compiler does not open it. |
| `anchor <name> at <x> <y> <z>` | Names a point in space, in meters, with Y up. Names are unique in a scene (K011). An anchor may be declared anywhere in its scene. |
| `camera at <anchor>` | Where the camera starts. Required in every scene (K003). |
| `camera look at <anchor>` | What the camera looks at. Must come before the scene's first move, hold or cut (K014); if there are several, the last one wins. |
| `keep <anchor> centered` | The same as `camera look at <anchor>`. |
| `camera fov <degrees>` | The starting vertical field of view. 50 if omitted. Clamped to 10–120 (W001). |
| `no cuts` | The scene may not contain a `cut` statement (K002). Scene transitions are not cuts. |

A statement that names an anchor the scene does not declare is an error (K001). To re-aim the camera after
the first move, use `cut to <anchor> look at <anchor>` for an instant re-aim, or `fly to <anchor> look at
<anchor>` to turn on the way.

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
| camera | pose | push in, pull out, orbit, loop, pan, tilt, fly to, rise to, descend to, fall to, slide, cut |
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

Every timed action states how long it takes, or a speed from which the compiler works it out. The numbers
behind `slowly`, `medium` and `fast` are in [presets.md](presets.md) and are normative. Durations must be
greater than zero (K006).

An action that accepts an ease applies it to its progress, `t` from 0 to 1:

| Keyword | In the IR | Definition |
|---|---|---|
| `ease` (also when none is written) | `"smoothstep"` | `t²(3 − 2t)` |
| `linear` | `"linear"` | `t` |
| `ease in` | `"ease-in"` | `t³` |
| `ease out` | `"ease-out"` | `1 − (1 − t)³` |
| `snap` | `"snap"` | `0` at `t = 0`, `1` for all `t > 0` |

### 8.1 Camera

**Relative moves** start from the camera's state when the move begins. They need a speed and a duration
(K009), except an orbit by a number of degrees, and a look-at target for all but `zoom` (K004).

| Statement | Meaning |
|---|---|
| `push in <speed> for <N>s [ease]` | Moves toward the look-at target. The rate is a fraction of the distance at the start of the move, per second. |
| `pull out <speed> for <N>s [ease]` | Moves away from the look-at target, at the same rates. |
| `orbit [left\|right\|up\|down] around <anchor> …` | Circles the anchor at constant distance: see "Orbits" below. |
| `loop up\|down around <anchor> …` | One full circle over the top or underneath: see "Loops" below. |
| `pan left\|right <speed> for <N>s [ease]` | Turns the view sideways. The camera stays in place; the look-at point moves. |
| `tilt up\|down <speed> for <N>s [ease]` | Turns the view up or down. The camera stays in place; the look-at point moves. |
| `zoom in\|out <speed> for <N>s [ease]` | Narrows or widens the field of view, within 10–120 degrees. |

`push in` stops 0.1 m from the look-at target, and a push or pull that starts nearer than that is treated
as starting at 0.1 m (W002). A camera exactly on its target has no direction to move in (K005).

**Orbits** keep the camera at the same distance from the anchor. The look-at point does not move.

| Statement | Meaning |
|---|---|
| `orbit around <anchor> <speed> for <N>s [ease]` | Goes to the camera's right, at constant height: counter-clockwise seen from above. |
| `orbit left around …`, `orbit right around …` | The camera goes to its left (clockwise seen from above) or to its right. |
| `orbit up around …`, `orbit down around …` | Goes over the top or underneath, along the circle that passes straight above the anchor. |
| `… around <anchor> by <N> degrees (<speed> \| for <N>s)` | Covers that angle: 90 is a quarter circle, 360 a full one. It takes a speed or a duration: not both (K007), and not neither (K012). With a speed, the duration is the angle divided by the rate. |
| `… rising <N> degrees`, `… lowering <N> degrees` | Before the speed or duration, and only when going left or right: also gains or loses that angle of height on the way, which makes a spiral. |

Angles are greater than zero (K023); the words say which way. The camera's height angle, seen from the
anchor, stays within 89.9 degrees above or below: an orbit that would go further ends there, and still takes
its whole duration (W005). To go past that point, use a loop. A camera exactly above or below the
anchor counts as being on the +z side of it.

With turn angle `T` and height angle `C` (positive is right and up), a camera that starts at distance `r`,
heading `h = atan2(x, z)` and height angle `e` from the anchor is, at eased progress `u`, at heading
`h + T·u` and height angle `e + (e' − e)·u`, where `e'` is `e + C` held within ±89.9.

**Loops** take the camera all the way over the top of the anchor, or underneath it, and back: always one full
circle, ending exactly where it began.

| Statement | Meaning |
|---|---|
| `loop up around <anchor> (<speed> \| for <N>s) [ease]` | Goes up and over first. Half way, the camera is on the other side and upside down. |
| `loop down around <anchor> (<speed> \| for <N>s) [ease]` | The same circle the other way: underneath first. |

A loop takes a speed or a duration: not both (K007), and not neither (K012). With a speed, it lasts 360 degrees
divided by the orbit rate. The camera, the point it looks at and the direction that is up in the picture all
turn about the anchor as one piece, by `+360·u` degrees for `up` and `−360·u` for `down`, about the horizontal
axis `(−cos h, 0, sin h)`, right-handed, where `h = atan2(x, z)` is the camera's heading from the anchor when
the loop starts. The direction that is up starts as that of an upright camera; for one that looks straight down
it starts as −z, and straight up, as +z. A loop is the only move that changes which way up the picture is.

**Absolute moves** go to a named anchor. They take a speed or a duration: not both (K007), and not neither
(K012). With a speed, the duration is the distance divided by the rate.

| Statement | Meaning |
|---|---|
| `fly to <anchor> [look at <anchor>] (<speed> \| for <N>s) [ease]` | Straight line to the anchor. With `look at`, the point the camera looks at moves in a straight line, at the same eased progress, from where it is to that anchor. |
| `rise to <anchor> …`, `descend to <anchor> …` | Compile like `fly to`. The word tells the reader the move is upward or downward. |

**Holds and cuts:**

| Statement | Meaning |
|---|---|
| `hold for <N>s` | Nothing changes for N seconds. |
| `cut to <anchor> [look at <anchor>]` | Puts the camera at the anchor instantly, and re-aims it if asked. Takes no duration and no speed (K010). |

`zoom` drives its own channel, so it may accompany another camera move:

```kinema
orbit around car slowly for 6s
meanwhile zoom in slowly for 6s
```

**Falling, sliding and shaking:**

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

Every problem is reported as a diagnostic with a code, a severity, a line, a column, a message and a
suggested fix. [errors.md](errors.md) lists them all.

- **Errors**, K001–K023: the script does not compile. A word that starts no statement is K008, and any
  other line that does not match the grammar is K014 unless a more specific code applies.
- **Warnings**, W001–W005: the script compiles, with the adjustment the warning describes.

## 10. Compilation

For each scene, in order:

1. Collect declarations; check names (K001, K011, K015, K018).
2. Walk timed statements, assigning start and end from the cursor rules of §7.
3. Per channel, order actions by start time, check overlap (K016), and resolve each from the state the
   previous one left.
4. Emit the scene with times relative to its own start, then set its `start` and `end` in file time.

The file's `duration` is the sum of scene durations. Numbers are rounded to 6 decimal places. The same
source always produces the same IR, byte for byte, and every IR matches the schema.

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
unique within a scene. [ir.schema.json](ir.schema.json) is the normative schema.

### 11.2 Action types

| Lane | Types |
|---|---|
| camera | `push_in`, `pull_out` (`speed`, `rate`, `unit: "fraction/s"`, `ease`); `orbit` (`around`, `direction?`, `angle?`, `climb?`, `speed?`, `rate?`, `unit: "deg/s"`, `ease`); `loop` (`around`, `direction`, `speed?`, `rate?`, `unit: "deg/s"`, `ease`); `pan`, `tilt`, `zoom` (`direction`, `speed`, `rate`, `unit: "deg/s"`, `ease`); `fly_to`, `rise_to`, `descend_to` (`target`, `speed?`, `rate?`, `unit: "m/s"`, `ease`); `hold`; `cut` (`target`, `lookAt?`); `fall_to` (`target`, `rate?: 9.81`, `unit: "m/s2"`); `slide` (`direction`, `speed`, `rate`, `unit: "m/s"`, `ease`); `shake` (`speed`, `amplitude`, `unit: "m"`) |
| object | `move_to` (`target`, `speed?`, `rate?`, `unit: "m/s"`, `ease`), `spin` (`speed`, `rate`, `unit: "deg/s"`, `ease`), `show`, `hide`, `drop_to` (`target`, `rate?: 9.81`, `unit: "m/s2"`), `bounce` (`height`, `hops`, `unit: "m"`), `wobble` (`angle`, `swings`, `unit: "deg"`), `scale` (`verb`, `from`, `to`, `unit: "%"`, `ease`) |
| light | `level` (`verb`, `from`, `to`, `unit: "%"`, `ease`) |
| sound | `play`, `stop`, `volume` (`from`, `to`, `unit: "%"`, `ease`) |

`fall_to` and `drop_to` carry `rate` when gravity set the duration and omit it when the script did.

An `orbit` carries `direction`, `angle` and `climb` when the script states them. Without `direction` it goes
right; without `angle` it covers `rate × duration` degrees. `climb` is negative for `lowering`.

A `loop` always covers 360 degrees, so it carries no angle.

A move that was given only a duration carries no `speed` and no `rate`. `rate` is always a number, never a speed
word. A scene whose camera never moves has an empty camera lane.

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
the checker and the wording of a claim are in [conformance/README.md](../conformance/README.md).

## 14. Open points before 1.0.0 is final

1. Whether `spin` needs a direction word.
2. Whether a light needs colour, and a sound needs looping, in 1.0 or in 1.x.
3. Whether `at <cue>` is needed in addition to `meanwhile`.
4. Whether the runtime tolerances in `conformance/README.md` hold up once an engine that computes in
   32-bit floats over large coordinates is checked against them.

## 15. Governance

The specification is open. Anyone may implement it, without asking. New statements and IR fields are
proposed in `RFCs/` and accepted as [GOVERNANCE.md](../GOVERNANCE.md) describes.
