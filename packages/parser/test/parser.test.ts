import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parse, lex, TokenType } from "../src/index.js";
// @ts-ignore plain JS helper shared with conformance/spec-check.js
import { parseEbnf, tokenizeLine, makeMatcher } from "../../../conformance/lib/ebnf.js";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");

test("lexer: token types, positions, comments, durations", () => {
  const toks = lex('  anchor a-1 at -1 0.5 2 # note\nhold for 2.5s');
  assert.deepEqual(
    toks.map(t => [TokenType[t.type], t.value, t.line, t.column]),
    [
      ["Anchor", "anchor", 1, 3], ["Ident", "a-1", 1, 10], ["At", "at", 1, 14],
      ["Number", "-1", 1, 17], ["Number", "0.5", 1, 20], ["Number", "2", 1, 24],
      ["Newline", "\n", 1, 32],
      ["Hold", "hold", 2, 1], ["For", "for", 2, 6], ["Duration", "2.5", 2, 10],
      ["Eof", "", 2, 14],
    ],
  );
  assert.equal(lex('scene "a \\"b\\" # c"')[1].value, 'a "b" # c');
  assert.equal(lex("a\r\nb").filter(t => t.type === TokenType.Ident).length, 2);
});

test("lexer: invalid characters and unterminated strings do not leak across lines", () => {
  assert.equal(lex("anchor @ at 0 0 0")[1].type, TokenType.Invalid);
  const toks = lex('scene "open\nhold for 1s');
  assert.equal(toks[1].type, TokenType.Invalid);
  assert.equal(toks.filter(t => t.type === TokenType.Hold).length, 1);
});

test("parses every statement form", () => {
  const src = [
    'scene "s"', 'world "./w.js"', "anchor a at 1 -2 3.5", "camera fov 40", "camera at a",
    "camera look at a", "keep a centered", "no cuts", "hold for 1s", "cut to a", "cut to a look at b",
    "push in fast for 2s", "pull out slowly for 1s linear", "orbit around a medium for 3s ease in",
    "pan left fast for 1s ease out", "tilt down slowly for 1s snap", "zoom in medium for 1s ease",
    "fly to a fast", "fly to a look at b slowly", "descend to a look at b for 2s ease in", "rise to a for 2s linear", "descend to a slowly ease out",
    "loop up around a for 6s", "loop down around a fast linear",
  ].join("\n");
  const { program, diagnostics } = parse(src);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(program.statements.map(s => s.kind), [
    "scene", "world", "anchor", "camera_fov", "camera_at", "camera_look_at", "keep_centered", "no_cuts",
    "hold", "cut", "cut", "push_in", "pull_out", "orbit", "pan", "tilt", "zoom", "fly_to", "fly_to", "descend_to", "rise_to", "descend_to", "loop", "loop",
  ]);
  const s = program.statements as any[];
  assert.deepEqual(s[2].position, [1, -2, 3.5]);
  assert.equal(s[10].lookAt, "b");
  assert.deepEqual(s.slice(11).map(m => m.ease), [
    "smoothstep", "linear", "ease-in", "ease-out", "snap", "smoothstep", "smoothstep", "smoothstep", "ease-in", "linear", "ease-out", "smoothstep", "linear",
  ]);
  assert.deepEqual([s[22].direction, s[22].duration, s[23].direction, s[23].speed], ["up", 6, "down", "fast"]);
  assert.deepEqual([s[14].direction, s[15].direction, s[16].direction], ["left", "down", "in"]);
  assert.deepEqual([s[17].speed, s[17].duration, s[20].speed, s[20].duration], ["fast", undefined, undefined, 2]);
  assert.deepEqual([s[17].lookAt, s[18].lookAt, s[19].lookAt], [undefined, "b", "b"]);
  assert.deepEqual([s[21].line, s[21].column], [22, 1]);
});

test("syntax diagnostics carry a K-code, a position and a message", () => {
  const cases: [string, string][] = [
    ["dolly in fast for 2s", "K008"], ["push in fast", "K009"], ["fly to altar", "K012"],
    ["cut to altar for 2s", "K010"], ["cut to altar fast", "K010"],
    ["anchor a at 1 2", "K014"], ["hold for 2", "K014"], ["push in for 2s", "K014"],
    ["loop around c for 6s", "K014"], ["loop up around c", "K012"],
    ["orbit around c for 6s slowly", "K014"], ["scene gallery", "K014"], ["no cuts please", "K014"],
    ["camera fov .5", "K014"], ["fly to altar for 3s fast", "K014"], ['scene "open', "K014"],
    ["anchor left at 0 0 0", "K014"],
  ];
  for (const [src, code] of cases) {
    const { diagnostics } = parse(`\n${src}`);
    assert.equal(diagnostics.length, 1, src);
    const d = diagnostics[0];
    assert.deepEqual([d.code, d.severity, d.line], [code, "error", 2], src);
    assert.ok(d.column >= 1 && d.message.length > 0, src);
  }
});

test("recovers per line and reports every problem", () => {
  const { diagnostics, program } = parse('scene "s"\nfoo\npush in fast\nhold for 1s\nfly to x');
  assert.deepEqual(diagnostics.map(d => [d.code, d.line]), [["K008", 2], ["K009", 3], ["K012", 5]]);
  assert.deepEqual(program.statements.map(s => s.kind), ["scene", "hold"]);
});

test("parser accepts exactly the language of spec/grammar.ebnf", () => {
  const accepts = makeMatcher(parseEbnf(read("spec/grammar.ebnf")));
  // K007 is reported by the compiler, so "speed and duration together" counts
  // as a rejection here even though the parser builds a node for it.
  const parserAccepts = (line: string) => {
    const { program, diagnostics } = parse(line);
    return diagnostics.length === 0
      && !program.statements.some((s: any) => ("target" in s || s.kind === "loop" || s.angle !== undefined) && s.speed !== undefined && s.duration !== undefined);
  };
  const corpus = new Set<string>();
  for (const dir of ["examples/", "conformance/", "spec/examples/"]) {
    for (const f of readdirSync(new URL(dir, root))) {
      if (f.endsWith(".kinema")) read(dir + f).split(/\r?\n/).forEach(l => corpus.add(l));
    }
  }
  // Mutations of every known line: drop, duplicate, swap and substitute tokens.
  const subs = ["in", "for", "fast", "ease", "snap", "2s", "3", "to", "at", "x", "@", '"q', "-", "1.", "2sx", "by", "rising", "up"];
  for (const line of [...corpus]) {
    const words = line.trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      corpus.add(words.filter((_, j) => j !== i).join(" "));
      corpus.add([...words.slice(0, i + 1), ...words.slice(i)].join(" "));
      if (i > 0) corpus.add([...words.slice(0, i - 1), words[i], words[i - 1], ...words.slice(i + 1)].join(" "));
      for (const k of subs) corpus.add([...words.slice(0, i), k, ...words.slice(i + 1)].join(" "));
    }
  }
  let n = 0;
  for (const line of corpus) {
    const toks = tokenizeLine(line);
    if (toks && toks.length === 0) continue;
    const byGrammar = toks !== null && accepts("statement", toks);
    assert.equal(parserAccepts(line), byGrammar,
      `grammar ${byGrammar ? "accepts" : "rejects"} but the parser disagrees: ${line}`);
    n++;
  }
  assert.ok(n > 6000, `corpus too small: ${n}`);
});
