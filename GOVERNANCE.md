# Governance

Kinema is an open language. This document says how it changes and who may implement it.

## The specification is open

- The specification in `spec/` is open. Anyone may read it, implement it and build on it.
- **Independent implementation is explicitly allowed.** You do not need permission, a licence from the
  maintainers, or to use any code from this repository to write your own parser, compiler or runtime.
- An implementation that passes the fixtures in `conformance/` for a given version may describe itself as
  conforming to that version of Kinema. Certification is self-service: run the checker, publish the
  report. The procedure, the tolerances and the exact wording are in `conformance/README.md`.
- Maintainers list conforming implementations there on request and check only that the report can be
  reproduced.
- The code in this repository is licensed under Apache-2.0.

## Versioning

Kinema follows semantic versioning, for the language and for the IR.

- **Patch** (0.1.x): clarifications and fixes that do not change what a valid script means.
- **Minor** (0.x): additive changes. A script valid in one minor version stays valid in the next.
- **Major**: may remove or change meaning. Removals are announced one minor version ahead.

Every IR document carries the spec version it was compiled against.

## Changing the language: the RFC process

New statements, new IR fields and changes in meaning go through an RFC.

1. Copy the template in `RFCs/README.md` to `RFCs/NNNN-short-title.md` and open a pull request.
2. Discussion happens on the pull request. An RFC must show the grammar change, the IR change, the new
   diagnostics, and at least one conformance fixture.
3. A maintainer accepts or declines it, with reasons, in the pull request.
4. An accepted RFC is implemented together with its spec text and fixtures. The specification, not the
   RFC, is normative once merged.

Bug fixes and clarifications that do not change meaning need only a pull request.

## Decisions

Maintainers decide by consensus on the pull request. Where consensus is not reached, the project lead
decides and records the reason. The maintainer list lives in this file.

**Maintainers:** the project's founding maintainer. More are added by the existing maintainers after
sustained contribution.
