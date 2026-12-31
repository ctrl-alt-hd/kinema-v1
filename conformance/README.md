# Kinema conformance and certification

This directory is the test of what "implements Kinema" means. Anyone may write their own parser, compiler
or runtime; nothing here requires code from this repository.

## What is in the suite

| | Files | Count |
|---|---|---|
| v0.1 compiler | `conformance/*.kinema` with `.expected.json` (IR) or `.expected-errors.json` | 19 |
| 1.0 compiler | `conformance/v1.0/*.kinema`, plus every v0.1 fixture again (a 1.0 compiler accepts v0.1 scripts) | 15 + 19 |
| 1.0 runtime | `conformance/v1.0/baked/*.baked.json`: six scripts sampled at 10 fps | 6 |

**The 1.0 language is a draft.** Its suite can still change. A claim against it names the commit of this
repository it was checked at, and lapses when the suite changes until it is checked again.

## The three claims

**Compiler conformance.** For every fixture, your compiler produces exactly the expected IR, or exactly
the expected diagnostics: the same codes, and the same line, column and severity wherever the fixture
states them. Message wording is yours.

**Runtime conformance.** For every row of every reference file, what your runtime shows matches:

| Compared | Tolerance |
|---|---|
| camera and object positions | 0.0001 m per axis |
| camera viewing direction | 0.01° |
| field of view, object rotation | 0.001° |
| light level, sound volume | 0.001 percentage points |
| visibility, when sounds play, cues and gates | exact (times to a microsecond) |

The last row of a scene that another scene follows is not compared, because it is never shown. A runtime
may leave out objects, lights or sounds entirely, if its claim says so.

**Full conformance** is both.

## Checking your implementation

Compiler: give the checker a command that takes a source file and prints one JSON object,
`{"ok": true|false, "ir": {...}|null, "diagnostics": [{"code", "severity", "line", "column"}]}`.
Its exit code does not matter.

```bash
npx tsx conformance/certify.ts compiler --cmd "my-kinema-compiler {file}" -o report.json
npx tsx conformance/certify.ts compiler --suite 0.1 --cmd "my-kinema-compiler {file}"
```

Runtime: write what your runtime shows at each reference row into a directory, one file per reference file
with the same name and the same layout ([baked tracks](../spec/v1.0/ADAPTERS.md)). A runtime that reads
the IR compiles the scripts named in `conformance/lib/suite.ts`; an adapter that reads baked tracks is
given the reference files themselves.

```bash
npx tsx conformance/certify.ts runtime --samples ./my-samples -o report.json
npx tsx conformance/certify.ts runtime --samples ./my-samples --without sounds
```

The checker prints each fixture, a count, and one of:

```
Result: passes Kinema 1.0 compiler conformance.
Result: passes Kinema 1.0 runtime conformance (without sounds).
```

## What a pass lets you say

Certification is self-service. If the checker passes, you may describe your implementation as
**"Kinema 1.0 conforming (compiler)"**, **"(runtime)"**, **"(runtime, without sounds)"** or, with both,
**"Kinema 1.0 conforming"**, provided you publish:

1. the report (`-o report.json`),
2. the commit of this repository the suite was taken from,
3. the version of your implementation, and
4. how to run the check again.

To be listed, open a pull request adding a row to the table below with a link to those four things.
Maintainers check that the report can be reproduced; they do not judge the implementation otherwise.
A listing is removed if the check can no longer be reproduced. While 1.0 is a draft the wording is
"Kinema 1.0 (draft) conforming".

## Implementations

| Implementation | By | Claim | Checked at |
|---|---|---|---|
| `packages/compiler` (`compile`) | this repository | Kinema 0.1 conforming (compiler) | every commit, `npm test` |
| `packages/compiler` (`compileV1`) | this repository | Kinema 1.0 (draft) conforming (compiler) | every commit, `npm test` |
| `packages/runtime-three` | this repository | Kinema 1.0 (draft) conforming (runtime) | every commit, `npm test` |
| `packages/runtime-blender` | this repository | Kinema 1.0 (draft) conforming (runtime, without sounds) | Blender 5.3.1, `npm run test:blender` |

There are no independent implementations yet. The first one gets the next row.

## Running the suite here

```bash
npm run conformance     # reference compiler and sampler against everything above
npm run test:blender    # needs `pip install bpy`
```

`conformance/build-baked.ts` regenerates the runtime reference files from the reference sampler. They
change only when the specification changes what a script means.
