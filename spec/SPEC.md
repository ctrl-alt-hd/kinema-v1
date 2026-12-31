# Kinema Specification — Version 0.1.0

**Status:** Normative  
**Version:** 0.1.0  
**Date:** 2026-01-01  
**License:** Apache-2.0 (code) · CC-BY-4.0 (this document)

Kinema is a declarative language for describing how experiences unfold in
space and time. A Kinema source file compiles to a deterministic, engine-
agnostic Intermediate Representation (IR) that a runtime can execute.

This document is normative. Where this document and any other document
disagree, this document wins.

---

## 1. Scope

Kinema v0.1 defines a single **verb group**: camera choreography. A source
file describes a scene, named anchors in 3D space, a starting camera state,
and a sequence of camera moves in time.

Kinema v0.1 does not describe: geometry, meshes, materials, shaders,
lighting, physics, audio, user interaction, or assets. Those belong to the
world (user code) that Kinema attaches to.

The language is deliberately small. Future versions add verb groups as
additive statement types. Scripts that conform to v0.1 must remain valid
in future versions.

---

## 2. Conformance

A **conforming parser** must parse every program that matches `grammar.ebnf`
and reject every program that does not.

A **conforming compiler** must:

1. Accept every program accepted by the parser.
2. Emit diagnostics for every violation of §9 (Validation), with the
   correct error code, line, column, and message.
3. Emit IR matching `ir.schema.json` for every valid program.
4. Produce byte-identical IR for byte-identical input.

A **conforming runtime** must execute the IR deterministically: given the
same IR and the same anchor values, the camera state at time `t` is
identical across runs, platforms, and frame rates.

An implementation is **Kinema v0.1 conformant** when it passes the full
conformance suite at `conformance/`.

---

## 3. Lexical Structure

Source files are UTF-8, LF or CRLF line endings.

- **Comments:** `#` to end of line. Comments do not appear in the IR.
- **Whitespace:** spaces and tabs. Indentation is cosmetic; it has no
  semantic effect.
- **Line orientation:** each statement occupies one line.
- **Blank lines:** ignored.
- **Identifiers:** `[a-zA-Z_][a-zA-Z0-9_-]*`.
- **Strings:** double-quoted. Escape `\"` for a literal quote. No other
  escapes are defined in v0.1.
- **Numbers:** optional `-`, digits, optional `.` and digits. Leading `.`
  is not permitted (write `0.5`, not `.5`).
- **Keywords:** all lowercase. `scene`, `world`, `anchor`, `camera`,
  `at`, `look`, `keep`, `centered`, `fov`, `push`, `pull`, `in`, `out`,
  `orbit`, `around`, `pan`, `left`, `right`, `tilt`, `up`, `down`,
  `zoom`, `fly`, `to`, `rise`, `descend`, `hold`, `for`, `cut`,
  `no`, `cuts`, `slowly`, `medium`, `fast`, `ease`, `linear`, `snap`.
  Keywords are reserved: they cannot be used as anchor names.
- **Time:** a duration literal is a number immediately followed by `s`
  (`4s`, `2.5s`).

---

## 4. Grammar

See `grammar.ebnf`. The EBNF is normative. Natural-language descriptions
in this document clarify semantics but do not override the EBNF.

---

## 5. Statements

A program is a sequence of statements. Exactly one `scene` statement is
required. A `camera at` statement is required. All other statements are
optional.

### 5.1 `scene "<name>"`

Names the scene. Exactly one per file. The name appears in the IR.

### 5.2 `world "<path>"`

Optional. Records a path to the world module the runtime will load.
Compilation does not access the path.

### 5.3 `anchor <name> at <x> <y> <z>`

Declares a named 3D point in meters. `<x>`, `<y>`, `<z>` are numbers.
Anchor names must be unique within a file. Duplicate anchor names produce
error **K011**.

Anchors may be declared anywhere in the file. All anchors are resolved
before any move executes.

### 5.4 `camera fov <deg>`

Sets the field of view in degrees. `<deg>` must be a number in
`[10, 120]`. Out-of-range values produce warning **W001** and are clamped.

If omitted, FOV defaults to 50.

### 5.5 `camera at <anchor>`

Sets the camera's starting position. Required. The anchor must exist.

### 5.6 `camera look at <anchor>`

Sets the persistent look-at target. This is a setup statement: it must
appear before the first move, hold or cut (error **K014** otherwise). If
several appear, the last one before the first move wins. To re-aim the
camera later, use `cut to <anchor> look at <anchor>`; an instant re-aim is
a cut, so it is subject to `no cuts`.

### 5.7 `keep <anchor> centered`

Alias for `camera look at <anchor>`.

### 5.8 `no cuts`

Constraint. If present anywhere in the file, any `cut` statement produces
error **K002**.

### 5.9 `hold for <duration>`

A move that changes nothing for `<duration>` seconds.

### 5.10 `cut to <anchor> [look at <anchor>]`

An instantaneous camera repositioning. `cut` may not take a duration or
speed (error **K010**). The optional `look at` clause sets the look-at
target from the cut moment forward.

---

## 6. Moves

A move is a statement that advances time. Every move has an `id` (assigned
by the compiler, `m1`, `m2`, ...), a `start`, an `end`, and a `duration`.

Relative moves compute their end state from the camera state at the moment
the move begins. Absolute moves move the camera to a named anchor.

### 6.1 Relative moves

Syntax: `<verb> [object] <speed> for <duration> [ease]`

| Verb | Effect |
|---|---|
| `push in <speed> for <duration> [ease]` | Move camera toward look-at target |
| `pull out <speed> for <duration> [ease]` | Move camera away from look-at target |
| `orbit around <anchor> <speed> for <duration> [ease]` | Orbit camera around anchor |
| `pan left\|right <speed> for <duration> [ease]` | Rotate camera yaw |
| `tilt up\|down <speed> for <duration> [ease]` | Rotate camera pitch |
| `zoom in\|out <speed> for <duration> [ease]` | Change camera FOV |

Rules:

- `speed` is required and must be `slowly`, `medium`, or `fast`.
- `for <duration>` is required (error **K009** if missing).
- For orbit: a look-at target must be active (error **K004** if not).
- For push/pull: distance to look-at must be at least 0.1 m at the start
  of the move (error **K005** if not).

### 6.2 Absolute moves

Syntax: `<verb> to <anchor> (<speed> | for <duration>) [ease]`

| Verb | Effect |
|---|---|
| `fly to <anchor> (<speed> \| for <duration>) [ease]` | Linear travel to anchor |
| `rise to <anchor> (<speed> \| for <duration>) [ease]` | Same as fly (semantic intent: vertical) |
| `descend to <anchor> (<speed> \| for <duration>) [ease]` | Same as fly (semantic intent: downward) |

Rules:

- Exactly one of `speed` or `for <duration>` must be given (error
  **K007** if both, error **K012** if neither).
- If `speed` is given, the compiler computes `duration` from the distance
  between the camera's position at move start and the target anchor, using
  the preset rate from §7.
- If `for <duration>` is given, the effective rate is
  `distance / duration` and the runtime interpolates linearly over the
  given duration.
- The target anchor must exist (error **K001**).

### 6.3 `hold for <duration>`

A hold is a move with no state change and no ease. Holds do not require a
speed.

### 6.4 `cut to <anchor> [look at <anchor>]`

A cut is an instantaneous move with `duration = 0`. In the IR, `start`
equals `end`. Cuts do not use ease.

If the file contains `no cuts` (K002).

---

## 7. Numeric Presets

The full preset table is at `presets.md`. This section is normative for
defaults.

| Move | slowly | medium (default) | fast |
|---|---|---|---|
| push / pull | 5%/s | 10%/s | 20%/s |
| orbit | 10°/s | 20°/s | 40°/s |
| pan | 7.5°/s | 15°/s | 30°/s |
| tilt | 5°/s | 10°/s | 20°/s |
| zoom | 2.5°/s | 5°/s | 10°/s |
| fly / rise / descend | 0.5 m/s | 1.0 m/s | 2.0 m/s |

- Push/pull rates are fractions of the distance from the camera to the
  look-at target at the start of the move, per second.
- Zoom rates are degrees of FOV change per second.
- Clamps: minimum distance to target 0.1 m; FOV 10°–120°; 1 unit = 1 m.
- Out-of-range clamps produce warnings **W001** (FOV) and **W002**
  (minimum distance).

---

## 8. Easing

Easing is a function `e: [0, 1] → [0, 1]` applied to the normalized
progress `t` of a move. Default easing is `smoothstep` when the `ease`
modifier is omitted.

| Keyword | Definition |
|---|---|
| `ease` | `e(t) = t²(3 − 2t)` (smoothstep) |
| `linear` | `e(t) = t` |
| `ease in` | `e(t) = t³` |
| `ease out` | `e(t) = 1 − (1 − t)³` |
| `snap` | `e(0) = 0`, `e(t) = 1` for all `t > 0` |

Note: in source syntax `ease in` and `ease out` are two tokens each.
`snap` is a single token. In the IR these become `"smoothstep"`,
`"linear"`, `"ease-in"`, `"ease-out"`, `"snap"`.

---

## 9. Validation

Validation runs after parsing and before IR emission. All diagnostics
carry `line`, `column`, `code`, `message`, and `suggestedFix`.

### 9.1 Errors (compilation fails)

See `errors.md` for the complete list, examples, and messages. Codes
**K001–K014** are errors.

### 9.2 Warnings (compilation succeeds)

| Code | Condition | Effect |
|---|---|---|
| W001 | `camera fov` value outside `[10, 120]` | Clamped to nearest bound |
| W002 | Camera distance to target below `0.1 m` at move start | Clamped to `0.1 m` |

Warnings appear in diagnostics but do not fail compilation.

---

## 10. Compilation Pipeline

```
source text
→ lexer
→ parser          → AST
→ validator       → diagnostics (errors + warnings)
→ resolver        → resolved camera state and computed durations
→ emitter         → IR object
→ schema check    → validate IR against ir.schema.json
```

Order of operations:

1. Parse all statements into an AST.
2. Collect all `anchor` declarations. Duplicate names → K011.
3. Verify `scene` appears exactly once → else K013.
4. Verify `camera at` appears once → else K003.
5. Assign default FOV (50) if `camera fov` absent. Clamp → W001.
6. Set initial look-at target (from `camera look at` or `keep`) if any.
7. Walk statements in order, maintaining a running camera state:
   - For each move: check preconditions (K001, K004, K005, K009, K010,
     K007, K012). Compute start state from running state. Compute end
     state and duration. Update running state. Assign `id` (m1, m2, ...).
   - For each `look at` / `keep` after the first move: error K014. The
     look-at target changes only through `cut ... look at`, `pan` and
     `tilt`.
   - For `no cuts`: record constraint.
8. Emit IR with root `duration` = end of last move.
9. Validate emitted IR against `ir.schema.json`. A failure here is an
   internal compiler bug.

---

## 11. Intermediate Representation

The IR is a JSON object. Its schema is `ir.schema.json`. Key invariants:

- `language` is the string `"kinema"`.
- `spec` is the string `"0.1.0"`.
- `anchors` is a map from name to `[x, y, z]`.
- `camera.fov` is a number in `[10, 120]`.
- `camera.start` has `position` (anchor name) and optional `lookAt`.
- `camera.moves` is an ordered array. Each move has `id`, `type`,
  `start`, `end`, `duration`.
- Moves are contiguous: for consecutive moves `i` and `i+1`,
  `moves[i].end === moves[i+1].start`.
- `moves[0].start === 0`.
- Root `duration === moves[last].end`.
- Relative moves carry `speed`, `rate`, and `unit`.
- Absolute moves carry `target`; `speed`/`rate` present only if the
  source used a speed.
- `hold` carries only `duration`, `start`, `end`, `id`, `type`.
- `cut` carries `target`, optional `lookAt`, `duration: 0`,
  `start === end`.
- No unresolved preset keywords appear as `rate`; `rate` is always a
  number.

---

## 12. Versioning

Kinema uses semantic versioning for the IR: `MAJOR.MINOR.PATCH`.

- `MAJOR` increments when a change breaks backward compatibility of the
  IR or the grammar.
- `MINOR` increments when new statement types or new optional IR fields
  are added.
- `PATCH` increments for documentation or clarification changes that do
  not change behavior.

v0.1 is pre-1.0: MINOR versions may introduce breaking changes.

---

## 13. Governance

- The spec is open. Independent implementations are explicitly allowed
  and encouraged. No permission is required to implement Kinema.
- New statements or IR fields are proposed via the `RFCs/` directory and
  accepted by the maintainers per `GOVERNANCE.md`.
- The reference implementation is Apache-2.0. Any conformant
  implementation may use the Kinema name for compliance claims.

---

## 14. Change log

- **0.1.0** — Initial specification. Camera verb group. Anchor, camera,
  look-at, keep-centered, moves (relative and absolute), hold, cut,
  no-cuts constraint. IR schema. Error codes K001–K014, warnings
  W001–W002.
