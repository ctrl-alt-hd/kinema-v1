import { lex, TokenType } from "./lexer.js";
import type { Token } from "./lexer.js";

/**
 * Canonical formatting for Kinema source.
 *
 * Rules:
 *  - One statement per line.
 *  - Single space between tokens.
 *  - Comments preserved with a single space before "#".
 *  - Trailing whitespace stripped from code and comments.
 *  - Consecutive blank lines collapsed to one.
 *  - Trailing blank lines removed.
 *  - Exactly one trailing newline.
 *  - Numbers and durations keep their source representation.
 *
 * Idempotent: format(format(x)) === format(x).
 */
export function formatSource(source: string): string {
  const lines = source.split(/\r?\n/);
  const out: string[] = [];
  let prevBlank = false;

  for (const rawLine of lines) {
    const { code, comment } = splitLine(rawLine);
    const trimmedCode = code.trim();
    const trimmedComment = comment ? comment.trim() : "";

    if (trimmedCode === "" && trimmedComment === "") {
      if (!prevBlank && out.length > 0) {
        out.push("");
        prevBlank = true;
      }
      continue;
    }

    if (trimmedCode === "") {
      out.push(trimmedComment);
      prevBlank = false;
      continue;
    }

    const formattedCode = formatCodeLine(trimmedCode);
    const line = trimmedComment
      ? `${formattedCode} ${trimmedComment}`
      : formattedCode;
    out.push(line);
    prevBlank = false;
  }

  while (out.length > 0 && out[out.length - 1] === "") out.pop();

  return out.join("\n") + "\n";
}

function splitLine(line: string): { code: string; comment: string | null } {
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inString) {
      if (c === "\\" && i + 1 < line.length) { i++; continue; }
      if (c === '"') inString = false;
    } else {
      if (c === '"') inString = true;
      else if (c === "#") {
        return { code: line.slice(0, i), comment: line.slice(i) };
      }
    }
  }
  return { code: line, comment: null };
}

function formatCodeLine(code: string): string {
  // The v1.0 lexer is a superset: it adds the percent literal and changes no v0.1 token's text.
  const tokens = lex(code, { v1: true });
  const parts: string[] = [];
  for (const t of tokens) {
    if (t.type === TokenType.Newline || t.type === TokenType.Eof) continue;
    parts.push(tokenToString(t));
  }
  return parts.join(" ");
}

function tokenToString(t: Token): string {
  switch (t.type) {
    case TokenType.String:
      return `"${escapeString(t.value)}"`;
    case TokenType.Duration:
      return `${t.value}s`;
    case TokenType.Percent:
      return `${t.value}%`;
    default:
      return t.value;
  }
}

function escapeString(s: string): string {
  return s.replace(/"/g, '\\"');
}
