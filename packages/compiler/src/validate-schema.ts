// A minimal JSON Schema validator covering exactly the draft 2020-12 keywords
// that the Kinema schemas in spec/ use. It exists so the compiler can check its own
// output with zero dependencies, in Node and in the browser. A unit test
// cross-checks it against a full validator (Ajv).

const SUPPORTED = new Set([
  '$schema', '$id', '$defs', '$ref', 'title', 'description', 'type', 'const', 'enum',
  'required', 'properties', 'additionalProperties', 'unevaluatedProperties',
  'minProperties', 'items', 'minItems', 'maxItems', 'minimum', 'maximum',
  'exclusiveMinimum', 'minLength', 'pattern', 'allOf', 'oneOf', 'anyOf',
]);

const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * @returns {string[]} human-readable violations; empty when `value` is valid.
 */
export function validateSchema(rootSchema: any, value: unknown): string[] {
  const errors: string[] = [];

  // Returns the set of property names evaluated by `schema`, or null on failure.
  function run(schema: any, v: any, path: string, out: string[]): Set<string> | null {
    for (const k of Object.keys(schema)) {
      if (!SUPPORTED.has(k)) throw new Error(`validateSchema: unsupported keyword "${k}"`);
    }
    const before = out.length;
    const fail = (msg: string) => out.push(`${path || '/'}: ${msg}`);
    const evaluated = new Set<string>();
    const t = typeOf(v);

    if (schema.$ref) {
      const target = schema.$ref.replace(/^#\//, '').split('/').reduce((o: any, k: string) => o?.[k], rootSchema);
      if (!target) throw new Error(`validateSchema: cannot resolve ${schema.$ref}`);
      const ev = run(target, v, path, out);
      if (ev) ev.forEach((k) => evaluated.add(k));
    }
    if (schema.type === 'integer' ? !Number.isInteger(v) : schema.type && t !== schema.type) fail(`expected ${schema.type}, found ${t}`);
    if ('const' in schema && !same(schema.const, v)) fail(`must equal ${JSON.stringify(schema.const)}`);
    if (schema.enum && !schema.enum.some((e: unknown) => same(e, v))) fail(`must be one of ${JSON.stringify(schema.enum)}`);

    if (t === 'number') {
      if ('minimum' in schema && v < schema.minimum) fail(`must be >= ${schema.minimum}`);
      if ('maximum' in schema && v > schema.maximum) fail(`must be <= ${schema.maximum}`);
      if ('exclusiveMinimum' in schema && v <= schema.exclusiveMinimum) fail(`must be > ${schema.exclusiveMinimum}`);
    }
    if (t === 'string') {
      if ('minLength' in schema && [...v].length < schema.minLength) fail(`must have at least ${schema.minLength} characters`);
      if (schema.pattern && !new RegExp(schema.pattern, 'u').test(v)) fail(`must match ${schema.pattern}`);
    }
    if (t === 'array') {
      if ('minItems' in schema && v.length < schema.minItems) fail(`must have at least ${schema.minItems} items`);
      if ('maxItems' in schema && v.length > schema.maxItems) fail(`must have at most ${schema.maxItems} items`);
      if (schema.items) v.forEach((item: unknown, i: number) => run(schema.items, item, `${path}/${i}`, out));
    }
    if (schema.allOf) {
      for (const sub of schema.allOf) {
        const ev = run(sub, v, path, out);
        if (ev) ev.forEach((k) => evaluated.add(k));
      }
    }
    if (schema.oneOf) {
      const passing: Set<string>[] = [];
      const attempts: string[][] = [];
      for (const sub of schema.oneOf) {
        const subErrors: string[] = [];
        const ev = run(sub, v, path, subErrors);
        if (ev) passing.push(ev);
        else attempts.push(subErrors);
      }
      if (passing.length === 1) passing[0].forEach((k) => evaluated.add(k));
      else if (passing.length > 1) fail('matches more than one alternative');
      else {
        // Report the alternative that came closest: the fewest violations.
        const best = attempts.sort((a, b) => a.length - b.length)[0] ?? [];
        fail(`matches no alternative (closest: ${best.join('; ')})`);
      }
    }
    if (schema.anyOf) {
      const attempts: string[][] = [];
      let matched = false;
      for (const sub of schema.anyOf) {
        const subErrors: string[] = [];
        const ev = run(sub, v, path, subErrors);
        if (ev) { matched = true; ev.forEach((k) => evaluated.add(k)); }
        else attempts.push(subErrors);
      }
      if (!matched) {
        const best = attempts.sort((a, b) => a.length - b.length)[0] ?? [];
        fail(`matches no alternative (closest: ${best.join('; ')})`);
      }
    }
    if (t === 'object') {
      const keys = Object.keys(v);
      if ('minProperties' in schema && keys.length < schema.minProperties) fail(`must have at least ${schema.minProperties} properties`);
      for (const r of schema.required ?? []) if (!(r in v)) fail(`missing required property "${r}"`);
      for (const k of keys) {
        if (schema.properties && k in schema.properties) {
          evaluated.add(k);
          run(schema.properties[k], v[k], `${path}/${k}`, out);
        } else if ('additionalProperties' in schema) {
          evaluated.add(k);
          if (schema.additionalProperties === false) fail(`unexpected property "${k}"`);
          else run(schema.additionalProperties, v[k], `${path}/${k}`, out);
        }
      }
      if (schema.unevaluatedProperties === false) {
        for (const k of keys) {
          if (!evaluated.has(k)) fail(`unexpected property "${k}"`);
          evaluated.add(k);
        }
      }
    }
    return out.length === before ? evaluated : null;
  }

  run(rootSchema, value, '', errors);
  return errors;
}
