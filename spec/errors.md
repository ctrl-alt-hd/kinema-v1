# Kinema Diagnostics — v0.1.0

Every diagnostic includes `code`, `severity`, `line`, `column`,
`message`, and `suggestedFix`.

## Errors (compilation fails)

### K001 — Unknown anchor

**Message:** `Unknown anchor "<name>".`  
**Cause:** A statement references an anchor that is not declared.  
**Example:**

```
camera at missing
```

**Fix:** `Declare "anchor missing at <x> <y> <z>" or use a declared anchor.`

---

### K002 — No-cuts constraint violated

**Message:** `Cut is not allowed because "no cuts" is declared.`  
**Cause:** A `cut` statement appears in a file that contains `no cuts`.  
**Fix:** `Remove the cut, or remove "no cuts" from the file.`

---

### K003 — Camera has no starting position

**Message:** `Missing required "camera at <anchor>" statement.`  
**Cause:** No `camera at` statement in the file.  
**Fix:** `Add "camera at <anchor>" before the first move.`

---

### K004 — Orbit without look-at

**Message:** `Orbit requires a look-at target.`  
**Cause:** An orbit move appears before any `camera look at` or
`keep <anchor> centered`.  
**Fix:** `Add "camera look at <anchor>" or "keep <anchor> centered" before the orbit.`

---

### K005 — Camera and target coincide

**Message:** `Camera position is within 0.1 m of the look-at target.`  
**Cause:** A `push in` or `push out` begins when the camera is already at
or near the look-at target.  
**Fix:** `Move the camera away from the target, or choose a different target.`

---

### K006 — Non-positive duration

**Message:** `Duration must be greater than zero.`  
**Cause:** A `for` duration is `0s` or negative.  
**Fix:** `Use a positive duration such as "for 1s".`

---

### K007 — Speed and duration both given on absolute move

**Message:** `An absolute move takes either a speed or "for <duration>", not both.`  
**Cause:** `fly to altar fast for 3s`.  
**Fix:** `Remove one of "fast" or "for 3s".`

---

### K008 — Unknown verb

**Message:** `Unknown verb "<token>".`  
**Cause:** A line starts with a word that is not a Kinema statement or
move verb.  
**Fix:** `Valid verbs: scene, world, anchor, camera, keep, hold, cut,
no cuts, push, pull, orbit, pan, tilt, zoom, fly, rise, descend.`

---

### K009 — Relative move missing duration

**Message:** `Relative move "<verb>" requires "for <duration>".`  
**Cause:** `push in fast` without a duration.  
**Fix:** `Add a duration, e.g. "for 2s".`

---

### K010 — Cut given duration or speed

**Message:** `"cut" is instantaneous and cannot take a duration or speed.`  
**Cause:** `cut to altar for 2s` or `cut to altar fast`.  
**Fix:** `Remove the duration or speed; use "cut to altar".`

---

### K011 — Duplicate anchor name

**Message:** `Anchor "<name>" is declared more than once.`  
**Cause:** Two `anchor` statements use the same name.  
**Fix:** `Rename one of the anchors.`

---

### K012 — Absolute move missing target rate or duration

**Message:** `Absolute move must specify either a speed or "for <duration>".`  
**Cause:** `fly to altar`.  
**Fix:** `Add a speed ("slowly", "medium", "fast") or a duration ("for 3s").`

---

### K013 — Missing or duplicate scene statement

**Message:** `A file must contain exactly one "scene" statement.`  
**Cause:** Zero or more than one `scene` statement.  
**Fix:** `Add exactly one "scene \"<name>\"" statement.`

---

### K014 — Syntax error

**Message:** `Syntax error: expected <what>, found <token>.`  
**Cause:** A line starts with a valid verb but does not match
`grammar.ebnf` and no more specific code applies, e.g. `anchor a at 1 2`
or `hold for 2`. Also raised when the script contains no move, hold or
cut, and when `camera look at` or `keep <anchor> centered` appears after
the first move (re-aim with `cut to <anchor> look at <anchor>` instead).  
**Fix:** `Names the expected token, e.g. "Durations are a number immediately followed by "s"".`

---

## Warnings (compilation succeeds)

### W001 — FOV clamped

**Message:** `FOV <value> is outside [10, 120]; clamped to <clamped>.`  
**Effect:** The value is clamped before emission.

### W002 — Minimum distance clamped

**Message:** `Camera distance to target is <value> m; clamped to 0.1 m.`  
**Effect:** The move's start state is adjusted before computation.
