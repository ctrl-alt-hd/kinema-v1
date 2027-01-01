# Spec reference

A quick reference to Kinema 1.0 (beta). The normative text is [spec/SPEC.md](../spec/SPEC.md); where this
page and the specification disagree, the specification wins.

## Shape of a script

One statement per line. `#` starts a comment. Setup comes first, then actions in the order they happen.

## Setup statements

| Statement | Meaning |
|---|---|
| `scene "<name>"` | Begins a scene. Required, first. A file may hold several; they play in order, and each has its own anchors and declarations. |
| `transition cut` / `transition fade for <N>s` | Directly after the `scene` line of a second or later scene. |
| `world "<path>"` | Optional pointer to the world the script was written for. |
| `anchor <name> at <x> <y> <z>` | Names a point in space, in meters. Y is up. |
| `object <name> [at <anchor>]` | An object the world has. `at` says where it starts. |
| `light <name> [at <N>%]` | A light the world has, and its level when the scene starts. Default 100 %. Range 0–400. |
| `sound <name> [at <N>%]` | A sound the world has, and its volume when the scene starts. Default 100 %. Range 0–100. |
| `camera fov <degrees>` | Starting field of view. Default 50. Range 10–120. |
| `camera at <anchor>` | Starting position. Required. |
| `camera look at <anchor>` | Starting look-at target. |
| `keep <anchor> centered` | Same as `camera look at`. |
| `no cuts` | The script may not contain `cut`. |

`camera look at` and `keep … centered` must come before the first move.

## Camera

| Statement | What it does |
|---|---|
| `push in <speed> for <N>s` | Moves toward the look-at target by a fraction of the distance. |
| `pull out <speed> for <N>s` | Moves away from the look-at target. |
| `orbit [left\|right\|up\|down] around <anchor> <speed> for <N>s` | Circles the anchor at the same distance. No direction word means right. |
| `orbit … around <anchor> by <N> degrees (<speed> \| for <N>s)` | The same, covering an angle: 90 is a quarter circle, 360 a full one. |
| `orbit around <anchor> [by <N> degrees] rising <N> degrees …` | A spiral: gains height on the way round. `lowering` goes down. |
| `loop up\|down around <anchor> <speed>` or `… for <N>s` | One full circle over the top or underneath, upside down half way, back to where it began. |
| `pan left\|right <speed> for <N>s` | Turns the view sideways; the camera stays in place. |
| `tilt up\|down <speed> for <N>s` | Turns the view up or down; the camera stays in place. |
| `zoom in\|out <speed> for <N>s` | Narrows or widens the field of view. |
| `fly to <anchor> <speed>` or `… for <N>s` | Straight line to the anchor. |
| `fly to <anchor> look at <anchor> …` | The same, and the camera turns to look at the second anchor on the way. |
| `rise to <anchor> …`, `descend to <anchor> …` | Same as `fly to`; reads better for vertical moves. |
| `cut to <anchor> [look at <anchor>]` | Instant jump. Takes no duration. |
| `fall to <anchor>` or `… for <N>s` | The camera falls to a lower anchor under gravity. No speed, no ease. |
| `slide left\|right <speed> for <N>s` | The camera moves sideways without turning: 0.5 / 1 / 2 m/s. |
| `shake <speed> for <N>s` | The camera shakes (2 / 5 / 12 cm) and settles back exactly. May accompany another camera move. |

- `<speed>`is `slowly`, `medium` or `fast`. The numbers are in [spec/presets.md](../spec/presets.md).
- Relative moves (push, pull, orbit, pan, tilt, zoom) need a speed **and** a duration. An orbit `by <N> degrees` needs one of the two.
- Absolute moves (fly, rise, descend) take a speed **or** a duration, never both.
- Any move except `hold` and `cut` may end with an ease: `ease` (default), `linear`, `ease in`,
  `ease out`, `snap`.

## Objects

| Statement | What it does |
|---|---|
| `move <object> to <anchor> <speed>` or `… for <N>s` | Straight line to the anchor. |
| `spin <object> <speed> for <N>s` | Turns about the vertical axis, counter-clockwise seen from above. |
| `drop <object> to <anchor>` or `… for <N>s` | Falls to a lower anchor, speeding up under gravity (9.81 m/s²). No speed, no ease. |
| `bounce <object> for <N>s` | Hops on the spot, 0.3 m at first, a little lower each time; ends where it began. |
| `wobble <object> for <N>s` | Rocks 15° side to side about the vertical axis, then settles. |
| `grow <object> to <N>% for <N>s`, `shrink …` | Changes the size. 100 % is the size the world gave it. Range 0–1000. |
| `show <object>`, `hide <object>` | Instant. |

## Lights and sound

| Statement | What it does |
|---|---|
| `brighten <light> to <N>% for <N>s`, `dim <light> to <N>% for <N>s` | Changes the level. |
| `play <sound>`, `stop <sound>` | Instant. |
| `fade <sound> to <N>% for <N>s` | Changes the volume. Does not stop the sound. |

## Timeline

| Statement | What it does |
|---|---|
| `hold for <N>s` | Nothing changes. |
| `cue <name>` | Marks an instant the application is told about. |
| `wait for <event>` | Pauses until the application signals the event. Adds no time. |
| `meanwhile <action>` | Starts the action when the last action without `meanwhile` started. |

Two actions may not drive the same thing at the same time. `zoom` may accompany another camera move.

## Diagnostics

| Code | Meaning |
|---|---|
| K001 | Unknown anchor |
| K002 | `cut` used in a `no cuts` script |
| K003 | No `camera at` |
| K004 | Move needs a look-at target and none is set |
| K005 | Camera is at its look-at target |
| K006 | Duration is not positive |
| K007 | Speed and duration both given on an absolute move |
| K008 | Unknown verb |
| K009 | Missing duration on a relative move |
| K010 | `cut` given a duration |
| K011 | Duplicate anchor |
| K012 | Absolute move with neither speed nor duration |
| K013 | The file does not begin with `scene` |
| K014 | Syntax error |
| K015 | Unknown object, light or sound |
| K016 | Two actions drive the same thing at the same time |
| K017 | `meanwhile` with nothing to accompany |
| K018 | A name declared twice |
| K019 | An object moved by speed from an unknown position |
| K020 | `transition` misplaced, or longer than its scene |
| K021 | Two scenes with the same name |
| K022 | `fall` or `drop` to an anchor that is not lower |
| K023 | An angle that is not greater than zero |
| W001 | Field of view clamped to 10–120 |
| W002 | Camera distance clamped to 0.1 m |
| W003 | Light level, sound volume or object size clamped |
| W004 | `dim` used to raise a level, `brighten` to lower one, or `grow` / `shrink` the wrong way |
| W005 | An orbit that would pass straight above or below its anchor; it stops there |

Details and examples: [spec/errors.md](../spec/errors.md).

## IR and baked tracks

`kinema compile` emits IR 1.0.0 ([schema](../spec/ir.schema.json)): a list of scenes, each with
its camera moves, the actions of every object, light and sound, and its cues and gates.
`kinema bake` samples that at a frame rate into plain tracks ([schema](../spec/baked.schema.json))
for engines that do not implement the language.

Runtimes read the IR or the baked tracks; they never read source.

## Known limits

- Roll is not defined when the camera looks straight up or down.
- Tilt is not clamped at vertical.
- Diagnostics point at the start of the statement, not at the offending word.
