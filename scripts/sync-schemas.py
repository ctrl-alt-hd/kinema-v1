#!/usr/bin/env python3
"""Regenerates the TypeScript copies of the spec's JSON schemas. A unit test keeps each pair identical."""
import json, os
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
for src, dst, name in [
    ("spec/v1.0/ir.schema.json", "packages/compiler/src/ir-schema-v1.ts", "irSchemaV1"),
    ("spec/v1.0/script.schema.json", "packages/compiler/src/script-schema.ts", "scriptSchema"),
]:
    doc = json.load(open(os.path.join(root, src)))
    body = json.dumps(doc, indent=2, ensure_ascii=False)
    open(os.path.join(root, dst), "w").write(
        f"// Generated from {src}. A unit test keeps the two identical.\nexport const {name}: Record<string, any> = {body};\n")
