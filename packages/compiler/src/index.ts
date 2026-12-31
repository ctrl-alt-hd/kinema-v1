export { compile, LIMITS, OBJECT_PRESETS } from "./compiler.js";
export { PRESETS, DEFAULTS } from "./presets.js";
export { irSchema } from "./ir-schema.js";
export { validateSchema } from "./validate-schema.js";
export * as geometry from "./geometry.js";
export type { IRMove, IRAbsolute } from "./types.js";
export type {
  IR, IRScene, CompileResult, IRObjectAction, IRLightAction, IRSoundAction,
} from "./compiler.js";
export { renderStructured, StructuredScriptError } from "./structured.js";
export { scriptSchema } from "./script-schema.js";
