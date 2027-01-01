export { parse } from "./parser.js";
export { lex, KEYWORDS, TokenType } from "./lexer.js";
export { formatSource } from "./format.js";
export type { Token } from "./lexer.js";
export type {
  Program, Statement, Speed, Ease, Vec3, Diagnostic,
} from "./ast.js";
