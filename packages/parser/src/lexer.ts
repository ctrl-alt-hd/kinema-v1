export enum TokenType {
  Ident, String, Number, Duration,
  Scene, World, Anchor, Camera, At, Look, Keep, Centered, Fov,
  Push, Pull, In, Out, Orbit, Around, Pan, Left, Right,
  Tilt, Up, Down, Zoom,
  Fly, To, Rise, Descend, Hold, For, Cut, No, Cuts,
  Slowly, Medium, Fast, Ease, Linear, Snap,
  Newline, Eof,
  Invalid,
  // v1.0 (only produced by lex(source, { v1: true }))
  Percent,
  Object, Light, Sound, Move, Spin, Show, Hide, Dim, Brighten, Play, Stop, Fade,
  Meanwhile, Cue, Wait, Transition,
  Fall, Slide, Shake, Drop, Bounce, Wobble, Grow, Shrink,
}

export interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

const KEYWORDS: Record<string, TokenType> = {
  scene: TokenType.Scene, world: TokenType.World, anchor: TokenType.Anchor,
  camera: TokenType.Camera, at: TokenType.At, look: TokenType.Look,
  keep: TokenType.Keep, centered: TokenType.Centered, fov: TokenType.Fov,
  push: TokenType.Push, pull: TokenType.Pull, in: TokenType.In, out: TokenType.Out,
  orbit: TokenType.Orbit, around: TokenType.Around,
  pan: TokenType.Pan, left: TokenType.Left, right: TokenType.Right,
  tilt: TokenType.Tilt, up: TokenType.Up, down: TokenType.Down,
  zoom: TokenType.Zoom, fly: TokenType.Fly, to: TokenType.To,
  rise: TokenType.Rise, descend: TokenType.Descend,
  hold: TokenType.Hold, for: TokenType.For, cut: TokenType.Cut,
  no: TokenType.No, cuts: TokenType.Cuts,
  slowly: TokenType.Slowly, medium: TokenType.Medium, fast: TokenType.Fast,
  ease: TokenType.Ease, linear: TokenType.Linear, snap: TokenType.Snap,
};

const V1_KEYWORDS: Record<string, TokenType> = {
  object: TokenType.Object, light: TokenType.Light, sound: TokenType.Sound,
  move: TokenType.Move, spin: TokenType.Spin, show: TokenType.Show, hide: TokenType.Hide,
  dim: TokenType.Dim, brighten: TokenType.Brighten,
  play: TokenType.Play, stop: TokenType.Stop, fade: TokenType.Fade,
  meanwhile: TokenType.Meanwhile, cue: TokenType.Cue, wait: TokenType.Wait,
  transition: TokenType.Transition,
  fall: TokenType.Fall, slide: TokenType.Slide, shake: TokenType.Shake,
  drop: TokenType.Drop, bounce: TokenType.Bounce, wobble: TokenType.Wobble,
  grow: TokenType.Grow, shrink: TokenType.Shrink,
};

const isIdentStart = (c: string) => /[a-zA-Z_]/.test(c);
const isIdentPart = (c: string) => /[a-zA-Z0-9_-]/.test(c);
const isDigit = (c: string) => c >= "0" && c <= "9";

export function lex(source: string, options: { v1?: boolean } = {}): Token[] {
  const v1 = options.v1 === true;
  const tokens: Token[] = [];
  let line = 1;
  let col = 1;
  let i = 0;
  const n = source.length;

  while (i < n) {
    const c = source[i];

    if (c === "\n") {
      tokens.push({ type: TokenType.Newline, value: "\n", line, column: col });
      line++; col = 1; i++;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") { col++; i++; continue; }
    if (c === "#") { while (i < n && source[i] !== "\n") { col++; i++; } continue; }

    // String
    if (c === '"') {
      const startCol = col;
      i++; col++;
      let value = "";
      while (i < n && source[i] !== '"' && source[i] !== "\n") {
        if (source[i] === "\\" && i + 1 < n && source[i + 1] === '"') {
          value += '"'; i += 2; col += 2;
        } else {
          value += source[i]; i++; col++;
        }
      }
      if (i >= n || source[i] === "\n") {
        // Unterminated string: strings never span lines.
        tokens.push({ type: TokenType.Invalid, value: '"' + value, line, column: startCol });
        continue;
      }
      i++; col++; // closing quote
      tokens.push({ type: TokenType.String, value, line, column: startCol });
      continue;
    }

    // Number or Duration (including negative)
    if (isDigit(c) || (c === "-" && i + 1 < n && isDigit(source[i + 1]))) {
      const startCol = col;
      let s = "";
      if (c === "-") { s += "-"; i++; col++; }
      while (i < n && isDigit(source[i])) { s += source[i]; i++; col++; }
      if (i < n && source[i] === "." && i + 1 < n && isDigit(source[i + 1])) {
        s += "."; i++; col++;
        while (i < n && isDigit(source[i])) { s += source[i]; i++; col++; }
      }
      // Duration suffix: 's' not followed by ident-continuation
      if (i < n && source[i] === "s" && !(i + 1 < n && isIdentPart(source[i + 1]))) {
        i++; col++;
        tokens.push({ type: TokenType.Duration, value: s, line, column: startCol });
      } else if (v1 && i < n && source[i] === "%") {
        i++; col++;
        tokens.push({ type: TokenType.Percent, value: s, line, column: startCol });
      } else {
        tokens.push({ type: TokenType.Number, value: s, line, column: startCol });
      }
      continue;
    }

    // Identifier or keyword
    if (isIdentStart(c)) {
      const startCol = col;
      let s = "";
      while (i < n && isIdentPart(source[i])) { s += source[i]; i++; col++; }
      const kw = KEYWORDS[s] ?? (v1 ? V1_KEYWORDS[s] : undefined);
      tokens.push({ type: kw ?? TokenType.Ident, value: s, line, column: startCol });
      continue;
    }

    // Unknown character — emit as Invalid so the parser can complain
    tokens.push({ type: TokenType.Invalid, value: c, line, column: col });
    i++; col++;
  }

  tokens.push({ type: TokenType.Eof, value: "", line, column: col });
  return tokens;
}
