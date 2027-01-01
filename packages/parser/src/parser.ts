import {
  Program, Statement, Speed, Ease, Vec3, Diagnostic,
} from "./ast.js";
import { lex, Token, TokenType } from "./lexer.js";

class ParseError extends Error {
  constructor(public diagnostic: Diagnostic) { super(diagnostic.message); }
}

class Parser {
  private pos = 0;
  readonly diagnostics: Diagnostic[] = [];

  constructor(private tokens: Token[]) {}

  parseProgram(): Program {
    const statements: Statement[] = [];
    while (!this.isAtEnd()) {
      if (this.match(TokenType.Newline)) continue;
      try {
        statements.push(this.parseStatement());
      } catch (e) {
        if (e instanceof ParseError) {
          this.diagnostics.push(e.diagnostic);
          this.skipToNewline();
        } else {
          throw e;
        }
      }
      if (!this.isAtEnd() && this.check(TokenType.Newline)) {
        this.advance();
      } else if (!this.isAtEnd()) {
        const t = this.peek();
        this.diagnostics.push({
          code: "K014", severity: "error",
          line: t.line, column: t.column,
          message: `Unexpected token "${t.value}" after statement.`,
          suggestedFix: `Remove "${t.value}"; each statement occupies one line.`,
        });
        this.skipToNewline();
      }
    }
    return { statements };
  }

  // --- Statement dispatch ---

  private parseStatement(): Statement {
    const t = this.peek();
    switch (t.type) {
      case TokenType.Scene: return this.parseScene();
      case TokenType.World: return this.parseWorld();
      case TokenType.Anchor: return this.parseAnchor();
      case TokenType.Camera: return this.parseCamera();
      case TokenType.Keep: return this.parseKeep();
      case TokenType.No: return this.parseNoCuts();
      case TokenType.Hold: return this.parseHold();
      case TokenType.Cut: return this.parseCut();
      case TokenType.Push: return this.parsePush();
      case TokenType.Pull: return this.parsePull();
      case TokenType.Orbit: return this.parseOrbit();
      case TokenType.Loop: return this.parseLoop();
      case TokenType.Pan: return this.parsePan();
      case TokenType.Tilt: return this.parseTilt();
      case TokenType.Zoom: return this.parseZoom();
      case TokenType.Fly: return this.parseAbsolute("fly_to");
      case TokenType.Rise: return this.parseAbsolute("rise_to");
      case TokenType.Descend: return this.parseAbsolute("descend_to");
      case TokenType.Meanwhile: {
        this.advance();
        const next = this.peek();
        const actions = [
          TokenType.Cut, TokenType.Push, TokenType.Pull, TokenType.Orbit, TokenType.Loop, TokenType.Pan, TokenType.Tilt, TokenType.Zoom,
          TokenType.Fly, TokenType.Rise, TokenType.Descend, TokenType.Move, TokenType.Spin, TokenType.Show, TokenType.Hide,
          TokenType.Dim, TokenType.Brighten, TokenType.Play, TokenType.Stop, TokenType.Fade,
          TokenType.Fall, TokenType.Slide, TokenType.Shake, TokenType.Drop, TokenType.Bounce, TokenType.Wobble,
          TokenType.Grow, TokenType.Shrink,
        ];
        if (!actions.includes(next.type)) {
          throw this.fail(next, "K014", `"meanwhile" must be followed by an action.`,
            `Write "meanwhile" before a move, cut, or an object, light or sound action; "${next.value}" cannot run alongside another statement.`);
        }
        const action = this.parseStatement();
        return { ...action, meanwhile: true, line: t.line, column: t.column } as Statement;
      }
      case TokenType.Transition: {
        this.advance();
        if (this.match(TokenType.Cut)) return { kind: "transition", type: "cut", line: t.line, column: t.column };
        if (this.match(TokenType.Fade)) {
          this.expect(TokenType.For, 'Expected "for <duration>" after "transition fade".');
          const duration = this.expectDuration('Expected duration (e.g. 1s).');
          return { kind: "transition", type: "fade", duration, line: t.line, column: t.column };
        }
        throw this.fail(this.peek(), "K014", `Expected "cut" or "fade for <duration>" after "transition".`);
      }
      case TokenType.Object: {
        this.advance();
        const name = this.expectIdent('Expected object name.');
        let at: string | undefined;
        if (this.match(TokenType.At)) at = this.expectIdent('Expected anchor name after "at".').value;
        return { kind: "object", name: name.value, at, line: t.line, column: t.column };
      }
      case TokenType.Light: {
        this.advance();
        const name = this.expectIdent('Expected light name.');
        const level = this.match(TokenType.At) ? this.expectPercent('Expected a level such as 40%.') : undefined;
        return { kind: "light", name: name.value, level, line: t.line, column: t.column };
      }
      case TokenType.Sound: {
        this.advance();
        const name = this.expectIdent('Expected sound name.');
        const volume = this.match(TokenType.At) ? this.expectPercent('Expected a volume such as 80%.') : undefined;
        return { kind: "sound", name: name.value, volume, line: t.line, column: t.column };
      }
      case TokenType.Cue: {
        this.advance();
        return { kind: "cue", name: this.expectIdent('Expected cue name.').value, line: t.line, column: t.column };
      }
      case TokenType.Wait: {
        this.advance();
        this.expect(TokenType.For, 'Expected "for" after "wait".');
        return { kind: "wait", event: this.expectIdent('Expected event name after "wait for".').value, line: t.line, column: t.column };
      }
      case TokenType.Move: {
        this.advance();
        const object = this.expectIdent('Expected object name after "move".');
        this.expect(TokenType.To, 'Expected "to".');
        const target = this.expectIdent('Expected anchor name after "to".');
        let speed: Speed | undefined;
        let duration: number | undefined;
        if (this.check(TokenType.Slowly) || this.check(TokenType.Medium) || this.check(TokenType.Fast)) speed = this.parseSpeed('Expected speed.');
        if (this.match(TokenType.For)) duration = this.expectDuration('Expected duration (e.g. 2s).');
        const ease = this.tryParseEase() ?? "smoothstep";
        if (speed === undefined && duration === undefined) {
          throw this.fail(t, "K012", `"move" must specify either a speed or "for <duration>".`,
            `Add a speed ("slowly", "medium", "fast") or a duration ("for 3s").`);
        }
        return { kind: "move_object", object: object.value, target: target.value, speed, duration, ease, line: t.line, column: t.column };
      }
      case TokenType.Spin: {
        this.advance();
        const object = this.expectIdent('Expected object name after "spin".');
        const speed = this.parseSpeed('Expected speed: slowly, medium, or fast.');
        const duration = this.parseForDuration();
        const ease = this.tryParseEase() ?? "smoothstep";
        return { kind: "spin", object: object.value, speed, duration, ease, line: t.line, column: t.column };
      }
      case TokenType.Fall: {
        this.advance();
        this.expect(TokenType.To, 'Expected "to", e.g. "fall to floor".');
        const target = this.expectIdent('Expected anchor name after "fall to".');
        this.noSpeed("fall", `fall to ${target.value}`);
        const duration = this.match(TokenType.For) ? this.expectDuration('Expected duration (e.g. 2s).') : undefined;
        return { kind: "fall_to", target: target.value, duration, line: t.line, column: t.column };
      }
      case TokenType.Slide: {
        this.advance();
        const direction = this.parseDirection([TokenType.Left, TokenType.Right], "left", "right");
        const speed = this.parseSpeed('Expected speed: slowly, medium, or fast.');
        const duration = this.parseForDuration();
        const ease = this.tryParseEase() ?? "smoothstep";
        return { kind: "slide", direction, speed, duration, ease, line: t.line, column: t.column };
      }
      case TokenType.Shake: {
        this.advance();
        const speed = this.parseSpeed('Expected how hard to shake: slowly, medium, or fast.');
        const duration = this.parseForDuration();
        return { kind: "shake", speed, duration, line: t.line, column: t.column };
      }
      case TokenType.Drop: {
        this.advance();
        const object = this.expectIdent('Expected object name after "drop".');
        this.expect(TokenType.To, `Expected "to", e.g. "drop ${object.value} to floor".`);
        const target = this.expectIdent('Expected anchor name after "to".');
        this.noSpeed("drop", `drop ${object.value} to ${target.value}`);
        const duration = this.match(TokenType.For) ? this.expectDuration('Expected duration (e.g. 2s).') : undefined;
        return { kind: "drop_object", object: object.value, target: target.value, duration, line: t.line, column: t.column };
      }
      case TokenType.Bounce:
      case TokenType.Wobble: {
        this.advance();
        const object = this.expectIdent(`Expected object name after "${t.value}".`);
        const duration = this.parseForDuration();
        return { kind: t.type === TokenType.Bounce ? "bounce" : "wobble", object: object.value, duration, line: t.line, column: t.column };
      }
      case TokenType.Grow:
      case TokenType.Shrink: {
        this.advance();
        const object = this.expectIdent(`Expected object name after "${t.value}".`);
        this.expect(TokenType.To, `Expected "to <size>%", e.g. "${t.value} ${object.value} to ${t.type === TokenType.Grow ? 200 : 50}% for 2s".`);
        const to = this.expectPercent('Expected a size such as 200%.');
        const duration = this.parseForDuration();
        const ease = this.tryParseEase() ?? "smoothstep";
        return { kind: "scale_object", verb: t.type === TokenType.Grow ? "grow" : "shrink", object: object.value, to, duration, ease, line: t.line, column: t.column };
      }
      case TokenType.Show:
      case TokenType.Hide: {
        this.advance();
        const object = this.expectIdent(`Expected object name after "${t.value}".`);
        return { kind: t.type === TokenType.Show ? "show" : "hide", object: object.value, line: t.line, column: t.column };
      }
      case TokenType.Dim:
      case TokenType.Brighten: {
        this.advance();
        const light = this.expectIdent(`Expected light name after "${t.value}".`);
        this.expect(TokenType.To, `Expected "to <level>%", e.g. "${t.value} ${light.value} to 40% for 2s".`);
        const to = this.expectPercent('Expected a level such as 40%.');
        const duration = this.parseForDuration();
        const ease = this.tryParseEase() ?? "smoothstep";
        return { kind: "light_level", verb: t.type === TokenType.Dim ? "dim" : "brighten", light: light.value, to, duration, ease, line: t.line, column: t.column };
      }
      case TokenType.Play:
      case TokenType.Stop: {
        this.advance();
        const sound = this.expectIdent(`Expected sound name after "${t.value}".`);
        return { kind: t.type === TokenType.Play ? "play" : "stop", sound: sound.value, line: t.line, column: t.column };
      }
      case TokenType.Fade: {
        this.advance();
        const sound = this.expectIdent('Expected sound name after "fade".');
        this.expect(TokenType.To, `Expected "to <volume>%", e.g. "fade ${sound.value} to 0% for 2s".`);
        const to = this.expectPercent('Expected a volume such as 0%.');
        const duration = this.parseForDuration();
        const ease = this.tryParseEase() ?? "smoothstep";
        return { kind: "fade_sound", sound: sound.value, to, duration, ease, line: t.line, column: t.column };
      }
      default:
        throw this.fail(t, "K008", `Unknown verb "${t.value}".`,
          `Valid verbs: scene, world, transition, anchor, object, light, sound, camera, keep, no cuts, cue, wait, hold, cut, push, pull, orbit, loop, pan, tilt, zoom, fly, rise, descend, move, spin, show, hide, dim, brighten, play, stop, fade, fall, slide, shake, drop, bounce, wobble, grow, shrink.`);
    }
  }

  /** A fall is timed by gravity, so a speed word has no meaning on it. */
  private noSpeed(verb: string, example: string): void {
    const t = this.peek();
    if (t.type === TokenType.Slowly || t.type === TokenType.Medium || t.type === TokenType.Fast) {
      throw this.fail(t, "K014", `"${verb}" is timed by gravity and cannot take a speed.`,
        `Remove "${t.value}"; write "${example}", or give it a length with "${example} for 2s".`);
    }
  }

  private expectPercent(msg: string): number {
    const t = this.peek();
    if (t.type === TokenType.Percent) { this.advance(); return parseFloat(t.value); }
    throw this.fail(t, "K014", msg);
  }

  // --- Simple statements ---

  private parseScene(): Statement {
    const t = this.advance();
    const name = this.expectString('Expected scene name in double quotes.');
    return { kind: "scene", name: name.value, line: t.line, column: t.column };
  }

  private parseWorld(): Statement {
    const t = this.advance();
    const p = this.expectString('Expected world path in double quotes.');
    return { kind: "world", path: p.value, line: t.line, column: t.column };
  }

  private parseAnchor(): Statement {
    const t = this.advance();
    const name = this.expectIdent('Expected anchor name.');
    this.expect(TokenType.At, 'Expected "at".');
    const x = this.expectNumber('Expected x coordinate.');
    const y = this.expectNumber('Expected y coordinate.');
    const z = this.expectNumber('Expected z coordinate.');
    return { kind: "anchor", name: name.value, position: [x, y, z], line: t.line, column: t.column };
  }

  private parseCamera(): Statement {
    const t = this.advance(); // camera
    const next = this.peek();
    if (next.type === TokenType.Fov) {
      this.advance();
      const v = this.expectNumber('Expected FOV number.');
      return { kind: "camera_fov", value: v, line: t.line, column: t.column };
    }
    if (next.type === TokenType.At) {
      this.advance();
      const a = this.expectIdent('Expected anchor name after "at".');
      return { kind: "camera_at", anchor: a.value, line: t.line, column: t.column };
    }
    if (next.type === TokenType.Look) {
      this.advance();
      this.expect(TokenType.At, 'Expected "at" after "look".');
      const a = this.expectIdent('Expected anchor name after "look at".');
      return { kind: "camera_look_at", anchor: a.value, line: t.line, column: t.column };
    }
    throw this.fail(next, "K014", `Expected "fov", "at", or "look at" after "camera".`);
  }

  private parseKeep(): Statement {
    const t = this.advance();
    const a = this.expectIdent('Expected anchor name after "keep".');
    this.expect(TokenType.Centered, 'Expected "centered".');
    return { kind: "keep_centered", anchor: a.value, line: t.line, column: t.column };
  }

  private parseNoCuts(): Statement {
    const t = this.advance();
    this.expect(TokenType.Cuts, 'Expected "cuts" after "no".');
    return { kind: "no_cuts", line: t.line, column: t.column };
  }

  private parseHold(): Statement {
    const t = this.advance();
    this.expect(TokenType.For, 'Expected "for".');
    const dur = this.expectDuration('Expected duration (e.g. 2s).');
    return { kind: "hold", duration: dur, line: t.line, column: t.column };
  }

  /** "look at <anchor>" at the end of a place to go to. */
  private tryParseLookAt(): string | undefined {
    if (!this.check(TokenType.Look)) return undefined;
    this.advance();
    this.expect(TokenType.At, 'Expected "at" after "look".');
    return this.expectIdent('Expected anchor name after "look at".').value;
  }

  private parseCut(): Statement {
    const t = this.advance();
    this.expect(TokenType.To, 'Expected "to".');
    const target = this.expectIdent('Expected anchor name after "cut to".');
    const lookAt = this.tryParseLookAt();
    // K010 — cut cannot take duration or speed
    const extra = this.peek();
    if (extra.type === TokenType.For ||
        extra.type === TokenType.Slowly ||
        extra.type === TokenType.Medium ||
        extra.type === TokenType.Fast) {
      throw this.fail(extra, "K010",
        `"cut" is instantaneous and cannot take a duration or speed.`,
        `Remove the duration or speed; use "cut to <anchor>".`);
    }
    return { kind: "cut", target: target.value, lookAt, line: t.line, column: t.column };
  }

  // --- Relative moves ---

  private parsePush(): Statement {
    const t = this.advance();
    this.expect(TokenType.In, 'Expected "in" after "push".');
    return this.parseRelative("push_in", t);
  }

  private parsePull(): Statement {
    const t = this.advance();
    this.expect(TokenType.Out, 'Expected "out" after "pull".');
    return this.parseRelative("pull_out", t);
  }

  private parseOrbit(): Statement {
    const t = this.advance();
    const directions = { [TokenType.Left]: "left", [TokenType.Right]: "right", [TokenType.Up]: "up", [TokenType.Down]: "down" } as const;
    const direction = directions[this.peek().type as keyof typeof directions];
    if (direction) this.advance();
    this.expect(TokenType.Around, direction ? `Expected "around" after "orbit ${direction}".` : 'Expected "around", "left", "right", "up" or "down" after "orbit".');
    const around = this.expectIdent('Expected anchor name after "around".');

    let angle: number | undefined;
    if (this.check(TokenType.By)) {
      this.advance();
      angle = this.parseDegrees('Expected a number of degrees after "by".');
    }
    let climb: { way: "rising" | "lowering"; degrees: number } | undefined;
    if (direction !== "up" && direction !== "down" && (this.check(TokenType.Rising) || this.check(TokenType.Lowering))) {
      const word = this.advance();
      climb = { way: word.type === TokenType.Rising ? "rising" : "lowering", degrees: this.parseDegrees(`Expected a number of degrees after "${word.value}".`) };
    }

    let speed: Speed | undefined;
    let duration: number | undefined;
    if (angle === undefined) {
      speed = this.parseSpeed('Expected speed: slowly, medium, or fast.');
      duration = this.parseForDuration();
    } else {
      // The angle is known, so a speed or a duration settles the rest, as for an absolute move.
      if (!this.check(TokenType.For)) {
        if (![TokenType.Slowly, TokenType.Medium, TokenType.Fast].includes(this.peek().type)) {
          throw this.fail(t, "K012",
            `An orbit "by <N> degrees" must specify either a speed or "for <duration>".`,
            `Add a speed ("slowly", "medium", "fast") or a duration ("for 3s").`);
        }
        speed = this.parseSpeed('Expected speed.');
      }
      if (this.check(TokenType.For)) duration = this.parseForDuration();
    }
    const ease = this.tryParseEase() ?? "smoothstep";
    return {
      kind: "orbit", around: around.value,
      ...(direction ? { direction } : {}), ...(angle !== undefined ? { angle } : {}), ...(climb !== undefined ? { climb } : {}),
      ...(speed ? { speed } : {}), ...(duration !== undefined ? { duration } : {}),
      ease, line: t.line, column: t.column,
    };
  }

  private parseLoop(): Statement {
    const t = this.advance();
    const direction = this.parseDirection([TokenType.Up, TokenType.Down], "up", "down");
    this.expect(TokenType.Around, `Expected "around" after "loop ${direction}".`);
    const around = this.expectIdent('Expected anchor name after "around".');
    // It is always one full turn, so a speed or a duration settles the rest.
    let speed: Speed | undefined;
    if (!this.check(TokenType.For)) {
      if (![TokenType.Slowly, TokenType.Medium, TokenType.Fast].includes(this.peek().type)) {
        throw this.fail(t, "K012", `A loop must specify either a speed or "for <duration>".`,
          `Add a speed ("slowly", "medium", "fast") or a duration ("for 6s").`);
      }
      speed = this.parseSpeed('Expected speed.');
    }
    const duration = this.check(TokenType.For) ? this.parseForDuration() : undefined;
    const ease = this.tryParseEase() ?? "smoothstep";
    return { kind: "loop", around: around.value, direction, ...(speed ? { speed } : {}), ...(duration !== undefined ? { duration } : {}), ease, line: t.line, column: t.column };
  }

  private parsePan(): Statement {
    const t = this.advance();
    const dir = this.parseDirection([TokenType.Left, TokenType.Right], "left", "right");
    const speed = this.parseSpeed('Expected speed.');
    const duration = this.parseForDuration();
    const ease = this.tryParseEase() ?? "smoothstep";
    return { kind: "pan", direction: dir, speed, duration, ease, line: t.line, column: t.column };
  }

  private parseTilt(): Statement {
    const t = this.advance();
    const dir = this.parseDirection([TokenType.Up, TokenType.Down], "up", "down");
    const speed = this.parseSpeed('Expected speed.');
    const duration = this.parseForDuration();
    const ease = this.tryParseEase() ?? "smoothstep";
    return { kind: "tilt", direction: dir, speed, duration, ease, line: t.line, column: t.column };
  }

  private parseZoom(): Statement {
    const t = this.advance();
    const dir = this.parseDirection([TokenType.In, TokenType.Out], "in", "out");
    const speed = this.parseSpeed('Expected speed.');
    const duration = this.parseForDuration();
    const ease = this.tryParseEase() ?? "smoothstep";
    return { kind: "zoom", direction: dir, speed, duration, ease, line: t.line, column: t.column };
  }

  private parseRelative(kind: "push_in" | "pull_out", t: Token): Statement {
    const speed = this.parseSpeed('Expected speed: slowly, medium, or fast.');
    const duration = this.parseForDuration();
    const ease = this.tryParseEase() ?? "smoothstep";
    return { kind, speed, duration, ease, line: t.line, column: t.column };
  }

  // --- Absolute moves ---

  private parseAbsolute(kind: "fly_to" | "rise_to" | "descend_to"): Statement {
    const t = this.advance();
    this.expect(TokenType.To, 'Expected "to".');
    const target = this.expectIdent('Expected anchor name after "' + t.value + ' to".');
    const lookAt = this.tryParseLookAt();

    let speed: Speed | undefined;
    let duration: number | undefined;

    if (this.check(TokenType.Slowly) || this.check(TokenType.Medium) || this.check(TokenType.Fast)) {
      speed = this.parseSpeed('Expected speed.');
    }
    if (this.check(TokenType.For)) {
      this.advance();
      duration = this.expectDuration('Expected duration (e.g. 2s).');
    }
    const ease = this.tryParseEase() ?? "smoothstep";

    if (speed === undefined && duration === undefined) {
      throw this.fail(t, "K012",
        `Absolute move must specify either a speed or "for <duration>".`,
        `Add a speed ("slowly", "medium", "fast") or a duration ("for 3s").`);
    }

    return { kind, target: target.value, ...(lookAt ? { lookAt } : {}), speed, duration, ease, line: t.line, column: t.column };
  }

  // --- Helpers ---

  private parseSpeed(msg: string): Speed {
    const t = this.peek();
    switch (t.type) {
      case TokenType.Slowly: this.advance(); return "slowly";
      case TokenType.Medium: this.advance(); return "medium";
      case TokenType.Fast: this.advance(); return "fast";
      default: throw this.fail(t, "K014", msg);
    }
  }

  /** `<number> degrees` */
  private parseDegrees(msg: string): number {
    const t = this.peek();
    const value = this.expectNumber(msg);
    this.expect(TokenType.Degrees, `Expected "degrees" after ${t.value}.`);
    return value;
  }

  private parseForDuration(): number {
    if (!this.check(TokenType.For)) {
      throw this.fail(this.peek(), "K009",
        `This action requires "for <duration>".`,
        `Add a duration, e.g. "for 2s".`);
    }
    this.advance();
    return this.expectDuration('Expected duration (e.g. 2s).');
  }

  private parseDirection<T extends string>(
    types: TokenType[], first: T, second: T,
  ): T {
    const t = this.peek();
    if (t.type === types[0]) { this.advance(); return first; }
    if (t.type === types[1]) { this.advance(); return second; }
    throw this.fail(t, "K014", `Expected "${first}" or "${second}".`);
  }

  private tryParseEase(): Ease | null {
    if (this.check(TokenType.Ease)) {
      this.advance();
      if (this.check(TokenType.In)) { this.advance(); return "ease-in"; }
      if (this.check(TokenType.Out)) { this.advance(); return "ease-out"; }
      return "smoothstep";
    }
    if (this.check(TokenType.Linear)) { this.advance(); return "linear"; }
    if (this.check(TokenType.Snap)) { this.advance(); return "snap"; }
    return null;
  }

  private expectString(msg: string): Token {
    const t = this.peek();
    if (t.type === TokenType.String) { this.advance(); return t; }
    throw this.fail(t, "K014", msg);
  }

  private expectIdent(msg: string): Token {
    const t = this.peek();
    if (t.type === TokenType.Ident) { this.advance(); return t; }
    throw this.fail(t, "K014", msg);
  }

  private expectNumber(msg: string): number {
    const t = this.peek();
    if (t.type === TokenType.Number) { this.advance(); return parseFloat(t.value); }
    throw this.fail(t, "K014", msg);
  }

  private expectDuration(msg: string): number {
    const t = this.peek();
    if (t.type === TokenType.Duration) { this.advance(); return parseFloat(t.value); }
    throw this.fail(t, "K014", msg);
  }

  private expect(type: TokenType, msg: string): Token {
    const t = this.peek();
    if (t.type === type) { this.advance(); return t; }
    throw this.fail(t, "K014", msg);
  }

  private fail(t: Token, code: string, message: string, suggestedFix?: string): ParseError {
    // Every diagnostic carries a suggested fix; "Expected …" messages already
    // say what to write, so they double as the fix when none is given.
    return new ParseError({
      code, severity: "error", line: t.line, column: t.column, message,
      suggestedFix: suggestedFix ?? message,
    });
  }

  private check(type: TokenType): boolean { return this.peek().type === type; }

  private match(type: TokenType): boolean {
    if (this.check(type)) { this.advance(); return true; }
    return false;
  }

  private advance(): Token {
    if (!this.isAtEnd()) this.pos++;
    return this.tokens[this.pos - 1];
  }

  private peek(): Token { return this.tokens[this.pos]; }
  private isAtEnd(): boolean { return this.peek().type === TokenType.Eof; }

  private skipToNewline(): void {
    while (!this.isAtEnd() && !this.check(TokenType.Newline)) this.advance();
  }
}

/** Parses Kinema source into statements. Problems are reported as diagnostics, never thrown. */
export function parse(source: string): { program: Program; diagnostics: Diagnostic[] } {
  const parser = new Parser(lex(source));
  const program = parser.parseProgram();
  return { program, diagnostics: parser.diagnostics };
}
