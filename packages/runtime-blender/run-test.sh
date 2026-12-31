#!/usr/bin/env bash
# Bakes the scripts and runs the Blender test. PYTHON picks the interpreter that has bpy.
set -euo pipefail
cd "$(dirname "$0")/../.."
PYTHON="${PYTHON:-python3}"
if ! "$PYTHON" -c "import bpy" 2>/dev/null; then
  echo "bpy is not installed for $PYTHON. Run: pip install bpy   (or set PYTHON=/path/to/python)" >&2
  exit 2
fi
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
for f in conformance/v1.0/showroom conformance/v1.0/timeline conformance/v1.0/intro examples/gallery conformance/all-statements; do
  npx tsx packages/cli/src/bin.ts bake "$f.kinema" --fps 24 -o "$out/$(basename "$f").json"
done
npx tsx packages/cli/src/bin.ts bake examples/orbit-tour.kinema --fps 29.97 -o "$out/orbit-tour-2997.json"
"$PYTHON" packages/runtime-blender/test_kinema_blender.py "$out"/*.json
# The same check any runtime takes: what Blender shows against the reference tracks.
"$PYTHON" packages/runtime-blender/sample_kinema_blender.py conformance/v1.0/baked "$out/samples"
npx tsx conformance/certify.ts runtime --samples "$out/samples" --without sounds
