# Kinema Diagnostics

Every diagnostic has a `code`, a `severity`, a `line`, a `column`, a `message` and a `suggestedFix`.

## Errors (compilation fails)

### K001 — Unknown anchor

**Message:** `Unknown anchor "<name>".`  
**Cause:** A statement names an anchor that its scene does not declare.  
**Example:**

```
camera at missing
```

**Fix:** `Declare "anchor missing at <x> <y> <z>" or use a declared anchor.`

### K002 — No-cuts constraint violated

**Message:** `Cut is not allowed because "no cuts" is declared.`  
**Cause:** A `cut` statement appears in a scene that contains `no cuts`.  
**Fix:** `Remove the cut, or remove "no cuts" from the file.`

### K003 — Camera has no starting position

**Message:** `Missing required "camera at <anchor>" statement.`  
**Cause:** A scene has no `camera at` statement.  
**Fix:** `Add "camera at <anchor>" before the first move.`

### K004 — Move without a look-at target

**Message:** `Orbit requires a look-at target.`  
**Cause:** `orbit`, `loop`, `push in`, `pull out`, `pan` or `tilt` is used in a scene with no `camera look at` or
`keep <anchor> centered`. The message names the move.  
**Fix:** `Add "camera look at <anchor>" or "keep <anchor> centered" before the orbit.`

### K005 — Camera and target coincide

**Message:** `Camera position is within 0.1 m of the look-at target.`  
**Cause:** A `push in` or `pull out` begins with the camera exactly on the look-at target, so there is no
direction to move in. (Near the target but not on it is W002.)  
**Fix:** `Move the camera away from the target, or choose a different target.`

### K006 — Non-positive duration

**Message:** `Duration must be greater than zero.`  
**Cause:** A `for` duration is `0s` or negative, or a move by speed goes to where the camera or object
already is.  
**Fix:** `Use a positive duration such as "for 1s".`

### K007 — Speed and duration both given on absolute move

**Message:** `An absolute move takes either a speed or "for <duration>", not both.`  
**Cause:** `fly to altar fast for 3s`.  
**Fix:** `Remove one of "fast" or "for 3s".`  
Also raised for `orbit around car by 90 degrees fast for 3s` and `loop up around car fast for 3s`.

### K008 — Unknown verb

**Message:** `Unknown verb "<token>".`  
**Cause:** A line starts with a word that is not a Kinema statement or
move verb.  
**Fix:** `Valid verbs: scene, world, transition, anchor, object, light, sound, camera, keep, no cuts, cue, wait,
hold, cut, push, pull, orbit, loop, pan, tilt, zoom, fly, rise, descend, move, spin, show, hide, dim, brighten,
play, stop, fade, fall, slide, shake, drop, bounce, wobble, grow, shrink.`

### K009 — Relative move missing duration

**Message:** `Relative move "<verb>" requires "for <duration>".`  
**Cause:** `push in fast` without a duration.  
**Fix:** `Add a duration, e.g. "for 2s".`

### K010 — Cut given duration or speed

**Message:** `"cut" is instantaneous and cannot take a duration or speed.`  
**Cause:** `cut to altar for 2s` or `cut to altar fast`.  
**Fix:** `Remove the duration or speed; use "cut to altar".`

### K011 — Duplicate anchor name

**Message:** `Anchor "<name>" is declared more than once.`  
**Cause:** Two `anchor` statements in one scene use the same name.  
**Fix:** `Rename one of the anchors.`

### K012 — Absolute move missing target rate or duration

**Message:** `Absolute move must specify either a speed or "for <duration>".`  
**Cause:** `fly to altar`, `orbit around altar by 90 degrees`, or `loop up around altar`.  
**Fix:** `Add a speed ("slowly", "medium", "fast") or a duration ("for 3s").`

### K013 — File does not begin with a scene

**Message:** `A file must begin with a "scene" statement.`  
**Cause:** The file has no `scene`, or another statement comes before the first one. Comments may come
first.  
**Fix:** `Add "scene \"<name>\"" as the first statement.`

### K014 — Syntax error

**Message:** `Syntax error: expected <what>, found <token>.`  
**Cause:** A line starts with a valid verb but does not match
`grammar.ebnf` and no more specific code applies, e.g. `anchor a at 1 2`
or `hold for 2`. Also raised when a scene contains no action,
hold, cue or wait, and when `camera look at` or `keep <anchor> centered` appears after
the first move (re-aim with `cut to <anchor> look at <anchor>` instead).  
**Fix:** `Names the expected token, e.g. "Durations are a number immediately followed by "s"".`

### K015 — Unknown object, light or sound

A statement names a subject that the scene has not declared.

```kinema
dim key to 40% for 2s      # K015: no "light key" in this scene
```

Fix: declare it (`object <name>`, `light <name>` or `sound <name>`) or use a declared name.

### K016 — Overlapping actions on the same channel

Two actions drive the same channel of the same subject at the same time.

```kinema
orbit around center slowly for 6s
meanwhile push in fast for 2s        # K016: both move the camera
```

Fix: remove `meanwhile` so the actions run one after the other, or shorten one of them.

### K017 — `meanwhile` with nothing to accompany

`meanwhile` is used before any action in the scene, or directly after `hold`, `cue` or `wait`.

Fix: put the statement after the action it should run alongside, or remove `meanwhile`.

### K018 — Duplicate name

Two objects, lights, sounds or cues in one scene share a name, or a name is used for more than one kind
of subject.

Fix: rename one of them.

### K019 — Object position unknown

`move <object> to <anchor> <speed>` needs the object's starting position to compute a duration, and the
object was declared without `at`.

Fix: declare `object <name> at <anchor>`, or give the move a duration (`for <N>s`).

### K020 — Misplaced transition

`transition` appears in the first scene, or is not the first statement of its scene. Also reported when a
fade is longer than the scene it opens.

Fix: put `transition` directly after the `scene` line of the second or a later scene.

### K021 — Duplicate scene name

Two scenes in one file share a name.

Fix: rename one of them.

### K022 — Fall or drop to an anchor that is not lower

`fall to` and `drop` go down. The target anchor is level with, or above, where the camera or object is.

Fix: pick a lower anchor, or use `fly to` (camera) or `move` (object) for a move that is not a fall.

### K023 — Angle not greater than zero

**Message:** `An angle must be greater than zero.`  
**Cause:** `orbit around car by 0 degrees slowly`, or a negative angle.  
**Fix:** `Use a positive number, and "left", "right", "up", "down", "rising" or "lowering" to say which way.`

## Warnings (compilation succeeds)

### W001 — FOV clamped

**Message:** `FOV <value> is outside [10, 120]; clamped to <clamped>.`  
**Effect:** The value is clamped before emission.

### W002 — Minimum distance clamped

**Message:** `Camera distance to target is <value> m; clamped to 0.1 m.`  
**Effect:** The move's start state is adjusted before computation.

### W003 — Level, volume or size clamped

A light level outside 0–400 %, a sound volume outside 0–100 % or an object size outside 0–1000 % was clamped.

### W004 — Verb contradicts direction

`dim` raises a light's level or `brighten` lowers it, or `grow` makes an object smaller or `shrink` makes it bigger. The statement is compiled as written.

Fix: use the other verb.

### W005 — Orbit stopped at the top or bottom

**Message:** `The orbit would pass straight above "<anchor>"; it stops there.`  
**Effect:** The camera's height angle is held at 89.9 degrees, above or below.

Fix: use fewer degrees or less time, go all the way over with `loop up`, or go around with `orbit left` or `orbit right`.
