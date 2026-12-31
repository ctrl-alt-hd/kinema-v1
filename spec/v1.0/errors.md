# Kinema Diagnostics — v1.0.0 (draft)

Every diagnostic has a code, a severity, a line, a column, a message and a suggested fix.
K001–K014 and W001–W002 are unchanged from v0.1.0 (see `spec/errors.md`), with two notes:

- **K001** also covers anchors named by `object … at`, `move … to` and the other new statements.
- **K013** no longer fires for a second `scene` statement: a file may hold several scenes. It still fires
  when a file has no `scene`, or when a statement other than a comment comes before the first one.

## New errors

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

## New warnings

### W003 — Level, volume or size clamped

A light level outside 0–400 %, a sound volume outside 0–100 % or an object size outside 0–1000 % was clamped.

### W004 — Verb contradicts direction

`dim` raises a light's level or `brighten` lowers it, or `grow` makes an object smaller or `shrink` makes it bigger. The statement is compiled as written.

Fix: use the other verb.
