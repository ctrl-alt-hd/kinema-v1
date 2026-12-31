# Kinema — the language of moving scenes: an AI-native way to direct 3D cameras

*Draft. Do not publish until the items under "Before publishing" are done.*

> KINEMA is the language of moving scenes. Write the shot. Kinema handles the camera math —
> deterministically, portably, in a form AI can reliably write.

Directing a camera in a 3D scene today means choosing between two bad options. You can write the math
yourself: quaternions, easing curves, keyframes, a timeline that only works in one engine. Or you can
ask a video model for a shot and get pixels that are different every time, ignore half your instructions,
and cannot be edited.

Kinema is a third option. You write the shot the way a director would say it:

```kinema
camera at entrance
keep center centered

orbit around center slowly for 6s
push in fast for 2s
rise to balcony medium
hold for 1s
```

A compiler checks it and turns it into a small, open, engine-neutral description of the camera path. A
runtime plays that path in your real-time scene. The same script gives the same shot every time. Change
`slowly` to `fast` and exactly one move changes.

## Why it matters for AI

Language models are good at intent and bad at 3D math. Kinema lets them stay on the side they are good at.
A model writes six readable lines; the compiler does the geometry; and when the model gets something
wrong, it is told so in a form it can act on:

```
4:1 error K001: Unknown anchor "statue".
   → Declare "anchor statue at <x> <y> <z>" or use a declared anchor.
```

Kinema ships an MCP server (`kinema_describe`, `kinema_validate`, `kinema_compile`, `kinema_examples`) so
a model can learn the language, check its work and fix it without a human in the loop.

**[Headline number goes here. It must be copied from benchmark/results.md once the benchmark has been run.
Until then this paragraph stays out.]**

## What it is, and is not

KINEMA is the spatial-temporal intent layer between natural language and real-time execution engines.

- **vs raw code (Three.js, GSAP):** exact but fragile for AI, no compile-time validation, unreadable to
  non-developers.
- **vs AI video generators (Runway, Sora, Veo, Kling):** good at intent, non-deterministic, output pixels
  not executables.
- **vs timelines (Theatre.js, GSAP keyframes):** powerful but tied to one engine, no portable IR, no
  validation.

v0.1 is deliberately small: camera choreography, one runtime (Three.js). It does not build your scene,
light it, or touch anything except the camera you give it.

## It is a language, not a library

- A normative specification, a formal grammar and a JSON Schema for the compiled output.
- A conformance suite: pass it and your implementation is a Kinema implementation.
- Open governance and an RFC process. Anyone may implement the spec.
- Apache-2.0.

## Try it

- Playground: **[public URL goes here]**
- Repository: **[public URL goes here]**

## Before publishing

- [ ] Repository is public.
- [ ] Playground is hosted at a public URL.
- [ ] Benchmark has been run; headline number copied from `benchmark/results.md` with model names and dates.
- [ ] Packages are installable outside the repository, or the install instructions say to clone.
