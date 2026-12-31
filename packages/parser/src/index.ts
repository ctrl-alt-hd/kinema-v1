export { parse, parseV1 } from "./parser.js";
export { lex, TokenType } from "./lexer.js";
export { formatSource } from "./format.js";
export type { Token } from "./lexer.js";
export type {
  Program, Statement, Speed, Ease, Vec3, Diagnostic,
  ProgramV1, StatementV1,
} from "./ast.js";
