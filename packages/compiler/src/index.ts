export { compile } from "./compiler.js";
export { PRESETS, DEFAULTS } from "./presets.js";
export { irSchema } from "./ir-schema.js";
export { validateSchema } from "./validate-schema.js";
export * as geometry from "./geometry.js";
export type {
  IR, IRMove, CompileResult, IRCameraStart, IRAbsolute,
} from "./types.js";
export { compileV1, PRESETS_V1, LIMITS_V1 } from "./compiler-v1.js";
export { irSchemaV1 } from "./ir-schema-v1.js";
export type {
  IRV1, IRScene, CompileResultV1, IRObjectAction, IRLightAction, IRSoundAction,
} from "./compiler-v1.js";
export { renderStructured, StructuredScriptError } from "./structured.js";
export { scriptSchema } from "./script-schema.js";
