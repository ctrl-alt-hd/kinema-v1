// A small EBNF reader and backtracking matcher for spec/grammar.ebnf.
// Independent of the Kinema parser on purpose: it is the yardstick the parser
// is measured against.

// ---------------------------------------------------------------- EBNF reader

export function parseEbnf(text) {
  const src = text.replace(/\(\*[\s\S]*?\*\)/g, ' ');
  const toks = [];
  const re = /\s+|"([^"]*)"|\?([^?]*)\?|([A-Za-z_][A-Za-z0-9_]*)|([=;|()\[\]{}])/y;
  let i = 0;
  while (i < src.length) {
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new Error(`grammar.ebnf: unexpected character ${JSON.stringify(src[i])}`);
    i = re.lastIndex;
    if (m[1] !== undefined) toks.push({ t: 'lit', v: m[1] });
    else if (m[2] !== undefined) toks.push({ t: 'special', v: m[2].trim() });
    else if (m[3] !== undefined) toks.push({ t: 'name', v: m[3] });
    else if (m[4] !== undefined) toks.push({ t: m[4] });
  }
  let p = 0;
  const peek = () => toks[p]?.t;
  const eat = (t) => {
    if (peek() !== t) throw new Error(`grammar.ebnf: expected ${t}, found ${peek() ?? 'end of file'}`);
    return toks[p++];
  };
  const alternation = () => {
    const alts = [sequence()];
    while (peek() === '|') {
      p++;
      alts.push(sequence());
    }
    return alts.length === 1 ? alts[0] : { k: 'alt', alts };
  };
  const sequence = () => {
    const items = [];
    for (;;) {
      const t = peek();
      if (t === 'lit') items.push({ k: 'lit', v: toks[p++].v });
      else if (t === 'special') items.push({ k: 'special', v: toks[p++].v });
      else if (t === 'name') items.push({ k: 'ref', v: toks[p++].v });
      else if (t === '(') { p++; items.push(alternation()); eat(')'); }
      else if (t === '[') { p++; items.push({ k: 'opt', e: alternation() }); eat(']'); }
      else if (t === '{') { p++; items.push({ k: 'rep', e: alternation() }); eat('}'); }
      else break;
    }
    return { k: 'seq', items };
  };
  const rules = new Map();
  while (p < toks.length) {
    const name = eat('name').v;
    eat('=');
    if (rules.has(name)) throw new Error(`grammar.ebnf: rule ${name} defined twice`);
    rules.set(name, alternation());
    eat(';');
  }
  return rules;
}

export function collectRefs(node, out) {
  if (node.k === 'ref') out.add(node.v);
  else if (node.k === 'seq') node.items.forEach((n) => collectRefs(n, out));
  else if (node.k === 'alt') node.alts.forEach((n) => collectRefs(n, out));
  else if (node.k === 'opt' || node.k === 'rep') collectRefs(node.e, out);
}

// ------------------------------------------------------------------ tokenizer
// Lexical structure per SPEC.md §3. A duration literal `4s` is emitted as a
// number token followed by a glued "s" word token, mirroring
// `duration = number "s"` in the grammar.

export function tokenizeLine(line) {
  const out = [];
  const re = /[ \t]+|#.*$|"((?:[^"\\]|\\")*)"|(-?[0-9]+(?:\.[0-9]+)?)(s|%)?(?![A-Za-z0-9_.%-])|([A-Za-z_][A-Za-z0-9_-]*)/y;
  let i = 0;
  while (i < line.length) {
    re.lastIndex = i;
    const m = re.exec(line);
    if (!m) return null; // lexical error
    i = re.lastIndex;
    if (m[1] !== undefined) out.push({ t: 'string', v: m[1] });
    else if (m[2] !== undefined) {
      out.push({ t: 'number', v: m[2] });
      if (m[3]) out.push({ t: 'word', v: m[3], glued: true });
    } else if (m[4] !== undefined) out.push({ t: 'word', v: m[4] });
  }
  return out;
}

// ------------------------------------------------- backtracking EBNF matcher

export function makeMatcher(rules) {
  const builtin = { ident: 'word', string: 'string', number: 'number' };
  // Keywords are reserved (SPEC.md §3): every multi-letter literal in the
  // grammar is a keyword and can never be an identifier.
  const keywords = new Set();
  const collect = (n) => {
    if (n.k === 'lit' && /^[a-z]{2,}$/.test(n.v)) keywords.add(n.v);
    else if (n.k === 'seq') n.items.forEach(collect);
    else if (n.k === 'alt') n.alts.forEach(collect);
    else if (n.k === 'opt' || n.k === 'rep') collect(n.e);
  };
  for (const body of rules.values()) collect(body);
  // Yields every token index at which `node` can finish when started at `pos`.
  function* match(node, toks, pos) {
    switch (node.k) {
      case 'lit':
        if (toks[pos]?.t === 'word' && toks[pos].v === node.v) yield pos + 1;
        return;
      case 'special':
        return;
      case 'ref': {
        if (builtin[node.v]) {
          const tok = toks[pos];
          const reserved = node.v === 'ident' && keywords.has(tok?.v);
          if (tok?.t === builtin[node.v] && !tok.glued && !reserved) yield pos + 1;
          return;
        }
        yield* match(rules.get(node.v), toks, pos);
        return;
      }
      case 'seq': {
        const step = function* (idx, at) {
          if (idx === node.items.length) { yield at; return; }
          for (const next of match(node.items[idx], toks, at)) yield* step(idx + 1, next);
        };
        yield* step(0, pos);
        return;
      }
      case 'alt':
        for (const a of node.alts) yield* match(a, toks, pos);
        return;
      case 'opt':
        yield pos;
        yield* match(node.e, toks, pos);
        return;
      case 'rep': {
        yield pos;
        for (const next of match(node.e, toks, pos)) if (next > pos) yield* match(node, toks, next);
        return;
      }
    }
  }
  return (ruleName, toks) => {
    for (const end of match({ k: 'ref', v: ruleName }, toks, 0)) if (end === toks.length) return true;
    return false;
  };
}

