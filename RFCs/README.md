# Kinema RFCs

Changes to the language go through an RFC: a short design document, discussed in a pull request, before
anything is implemented. The process is described in [GOVERNANCE.md](../GOVERNANCE.md).

An RFC here is a **proposal**. Nothing in this directory is part of the language until it is accepted and
merged into `spec/`.

## Index

| RFC | Title | Status |
|---|---|---|
| [0001](0001-v1-direction.md) | Direction for v1.0: more verb groups, cues, scenes, engine adapters | Draft; specified in [spec/v1.0](../spec/v1.0/SPEC.md); compiler, Three.js and Blender runtimes, adapter protocol and certification implemented; not frozen |

## Template

Copy this into `RFCs/NNNN-short-title.md`.

```markdown
# RFC NNNN: Title

- **Status:** Draft
- **Affects:** grammar | IR | diagnostics | presets | tooling

## Summary
One paragraph.

## Motivation
What can't be expressed today, with an example of the script someone wants to write.

## Design
- Grammar: the new or changed productions.
- Meaning: what each statement does, precisely enough to implement twice and get the same result.
- IR: new fields, with schema fragments.
- Diagnostics: new codes, each with a trigger and a suggested fix.

## Compatibility
Does every currently valid script keep its meaning? Does every current IR document stay valid?

## Conformance
The fixtures that would be added.

## Alternatives and open questions
```
