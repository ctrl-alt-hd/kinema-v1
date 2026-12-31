# Contributing

Thank you for helping with Kinema.

## Setup

```bash
npm install
npm test
```

`npm test` runs the type-check, the specification consistency check, the unit tests and the conformance
suite. All of it must pass before a change is merged.

## What goes where

| Change | Where |
|---|---|
| Bug in the parser, compiler, CLI, runtime, MCP server or playground | A pull request with a test that fails before the fix |
| Wrong or unclear specification text | A pull request against `spec/` |
| A new statement, IR field or change in meaning | An RFC first: see [GOVERNANCE.md](GOVERNANCE.md) and [RFCs/](RFCs/README.md) |
| A new runtime or implementation | Yours to build anywhere. Pass `conformance/` and tell us; we will link it |

## Rules of the road

- The specification is the source of truth. If code and `spec/` disagree, one of them has a bug; say
  which in the pull request.
- Every diagnostic code has a section in `spec/errors.md` and a fixture in `conformance/`.
- Scripts in `examples/` and `conformance/` are formatted with `npm run cli -- fmt <file> --write`.
- `packages/mcp/src/reference.ts` and `benchmark/prompts-camera.md` are generated. Regenerate them with
  `npm run embed -w @kinema/mcp` and `node benchmark/harness/build-prompts-camera.js`.
- Benchmark results are generated from raw runs. Never edit `benchmark/results.md` by hand.

## Licence

By contributing you agree that your contribution is licensed under Apache-2.0.
