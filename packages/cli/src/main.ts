import { readFileSync, writeFileSync } from "node:fs";
import { compile, compileV1 } from "@kinema/compiler";
import { bake } from "@kinema/runtime";
import type { Diagnostic } from "@kinema/parser";
import { formatSource } from "./format.js";
import { VERSION } from "./version.js";
import * as c from "./color.js";

export async function main(argv: string[]): Promise<number> {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h" || argv[0] === "help") {
    printHelp();
    return 0;
  }
  if (argv[0] === "--version" || argv[0] === "-v" || argv[0] === "version") {
    console.log(VERSION);
    return 0;
  }

  const [command, ...rest] = argv;
  try {
    switch (command) {
      case "validate": return cmdValidate(rest);
      case "compile":  return cmdCompile(rest);
      case "bake":     return cmdBake(rest);
      case "fmt":      return cmdFmt(rest);
      case "studio":   return await cmdStudio(rest);
      default:
        console.error(c.red(`Unknown command: ${command}`));
        console.error(`Run "kinema --help" for usage.`);
        return 2;
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(c.red(`Error: ${msg}`));
    return 2;
  }
}

// ---------------------------------------------------------------------------
// Arg helpers
// ---------------------------------------------------------------------------

interface Parsed {
  flags: Set<string>;
  options: Map<string, string>;
  positional: string[];
}

function parseArgs(args: string[]): Parsed {
  const flags = new Set<string>();
  const options = new Map<string, string>();
  const positional: string[] = [];

  const takesValue = new Set(["-o", "--output", "--fps", "--port"]);

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq >= 0) {
        const k = a.slice(2, eq);
        options.set(k, a.slice(eq + 1));
      } else if (takesValue.has(a)) {
        const next = args[i + 1];
        if (next === undefined) {
          throw new Error(`Flag ${a} requires a value.`);
        }
        options.set(a.slice(2), next);
        i++;
      } else {
        flags.add(a.slice(2));
      }
    } else if (a.startsWith("-") && a.length > 1) {
      if (takesValue.has(a)) {
        const next = args[i + 1];
        if (next === undefined) {
          throw new Error(`Flag ${a} requires a value.`);
        }
        options.set(a.slice(1), next);
        i++;
      } else {
        flags.add(a.slice(1));
      }
    } else {
      positional.push(a);
    }
  }
  return { flags, options, positional };
}

function readSourceFile(path: string): string | null {
  try {
    return readFileSync(path, "utf-8");
  } catch (e: unknown) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === "ENOENT") {
      console.error(c.red(`File not found: ${path}`));
    } else {
      console.error(c.red(`Cannot read ${path}: ${err.message ?? "unknown error"}`));
    }
    return null;
  }
}

function printDiagnostic(file: string, d: Diagnostic): void {
  const sev = d.severity === "error" ? c.red("error") : c.yellow("warning");
  const loc = `${c.cyan(file)}:${c.cyan(String(d.line))}:${c.cyan(String(d.column))}`;
  console.error(`${loc}: ${sev} ${c.dim(d.code)}: ${d.message}`);
  if (d.suggestedFix) {
    console.error(`   ${c.dim(`→ ${d.suggestedFix}`)}`);
  }
}

function summarize(diagnostics: Diagnostic[]): void {
  const errors = diagnostics.filter(d => d.severity === "error").length;
  const warnings = diagnostics.filter(d => d.severity === "warning").length;
  if (errors === 0 && warnings === 0) return;
  const parts: string[] = [];
  if (errors > 0) parts.push(c.red(`${errors} error${errors === 1 ? "" : "s"}`));
  if (warnings > 0) parts.push(c.yellow(`${warnings} warning${warnings === 1 ? "" : "s"}`));
  console.error(`\n${parts.join(", ")}`);
}

// ---------------------------------------------------------------------------
// kinema validate <file>
// ---------------------------------------------------------------------------

function cmdValidate(args: string[]): number {
  const { flags, positional } = parseArgs(args);
  if (flags.has("help") || flags.has("h")) {
    console.log("Usage: kinema validate <file.kinema>");
    console.log("");
    console.log("Parse and compile a Kinema file, then print diagnostics.");
    console.log("  --v1   Use the draft Kinema 1.0 language (objects, lights, audio, scenes)");
    console.log("Exits 0 if there are no errors, 1 if there are errors,");
    console.log("2 on IO or usage errors.");
    return 0;
  }

  const file = positional[0];
  if (!file) {
    console.error(c.red("Missing file argument."));
    console.error("Usage: kinema validate <file.kinema>");
    return 2;
  }

  const source = readSourceFile(file);
  if (source === null) return 2;

  const result = flags.has("v1") ? compileV1(source) : compile(source);
  for (const d of result.diagnostics) printDiagnostic(file, d);
  summarize(result.diagnostics);

  const hasErrors = result.diagnostics.some(d => d.severity === "error");
  if (hasErrors) return 1;

  if (flags.has("verbose") || flags.has("v")) {
    console.error(c.green(`✓ ${file}: valid`));
  }
  return 0;
}

// ---------------------------------------------------------------------------
// kinema compile <file> [--json] [--compact] [-o out.json] [--check]
// ---------------------------------------------------------------------------

function cmdCompile(args: string[]): number {
  const { flags, options, positional } = parseArgs(args);
  if (flags.has("help") || flags.has("h")) {
    console.log("Usage: kinema compile <file.kinema> [flags]");
    console.log("");
    console.log("Compile a Kinema file to the Intermediate Representation.");
    console.log("");
    console.log("Flags:");
    console.log("  --json, --compact   Output mode for stdout (default: pretty JSON)");
    console.log("  -o, --output <file> Write IR to a file instead of stdout");
    console.log("  --check             Validate and compile only; emit no output");
    console.log("  --result            Print {ok, ir, diagnostics} as one JSON object, errors included");
    console.log("  --v1                Use the draft Kinema 1.0 language; emits IR 1.0.0");
    console.log("");
    console.log("Exit codes: 0 success, 1 compile errors, 2 IO/usage errors.");
    return 0;
  }

  const file = positional[0];
  if (!file) {
    console.error(c.red("Missing file argument."));
    console.error("Usage: kinema compile <file.kinema>");
    return 2;
  }

  const source = readSourceFile(file);
  if (source === null) return 2;

  const result = flags.has("v1") ? compileV1(source) : compile(source);
  if (flags.has("result")) {
    // The whole result as one JSON object: the form the conformance checker reads.
    process.stdout.write(JSON.stringify({ ok: result.ok, ir: result.ir ?? null, diagnostics: result.diagnostics }) + "\n");
    return result.ok ? 0 : 1;
  }
  for (const d of result.diagnostics) printDiagnostic(file, d);
  summarize(result.diagnostics);

  if (!result.ok) return 1;

  if (flags.has("check")) {
    return 0;
  }

  const outPath = options.get("output") ?? options.get("o");
  const compact = flags.has("compact");
  const json = compact ? JSON.stringify(result.ir) : JSON.stringify(result.ir, null, 2);

  if (outPath) {
    try {
      writeFileSync(outPath, json + "\n", "utf-8");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(c.red(`Cannot write ${outPath}: ${msg}`));
      return 2;
    }
    return 0;
  }

  process.stdout.write(json + "\n");
  return 0;
}

// ---------------------------------------------------------------------------
// kinema bake <file> [--fps N] [-o out.json]
// ---------------------------------------------------------------------------

function cmdBake(args: string[]): number {
  const { flags, options, positional } = parseArgs(args);
  if (flags.has("help") || flags.has("h")) {
    console.log("Usage: kinema bake <file.kinema> [flags]");
    console.log("");
    console.log("Sample a script at a fixed frame rate and emit baked tracks (JSON):");
    console.log("one row per frame for the camera and every object, light and sound.");
    console.log("Engines without a Kinema runtime can play this file directly.");
    console.log("The script is read as Kinema 1.0 (draft), which includes every v0.1 script.");
    console.log("");
    console.log("  --fps <n>           Frames per second (default: 30)");
    console.log("  -o, --output <file> Write to a file instead of stdout");
    return 0;
  }
  const file = positional[0];
  if (!file) {
    console.error(c.red("Missing file argument."));
    console.error("Usage: kinema bake <file.kinema>");
    return 2;
  }
  const fpsText = options.get("fps");
  const fps = fpsText === undefined ? 30 : Number(fpsText);
  if (!Number.isFinite(fps) || fps <= 0 || fps > 1000) {
    console.error(c.red(`Invalid --fps "${fpsText}": use a number from just above 0 to 1000.`));
    return 2;
  }
  const source = readSourceFile(file);
  if (source === null) return 2;

  const result = compileV1(source);
  for (const d of result.diagnostics) printDiagnostic(file, d);
  summarize(result.diagnostics);
  if (!result.ok) return 1;

  const json = JSON.stringify(bake(result.ir!, { fps })) + "\n";
  const outPath = options.get("o") ?? options.get("output");
  if (outPath) {
    try {
      writeFileSync(outPath, json);
    } catch (e: any) {
      console.error(c.red(`Cannot write ${outPath}: ${e.message}`));
      return 2;
    }
  } else {
    process.stdout.write(json);
  }
  return 0;
}

// ---------------------------------------------------------------------------
// kinema fmt <file...> [--write|-w] [--check]
// ---------------------------------------------------------------------------

function cmdFmt(args: string[]): number {
  const { flags, positional } = parseArgs(args);
  if (flags.has("help") || flags.has("h")) {
    console.log("Usage: kinema fmt <file.kinema...> [flags]");
    console.log("");
    console.log("Format Kinema source into canonical form.");
    console.log("");
    console.log("Flags:");
    console.log("  -w, --write   Write formatted output back to the file");
    console.log("  --check       Exit 1 if any file is not canonically formatted");
    console.log("");
    console.log("Without --write or --check, formatted output is printed to stdout.");
    console.log("With multiple files, --write is required.");
    return 0;
  }

  if (positional.length === 0) {
    console.error(c.red("Missing file argument."));
    console.error("Usage: kinema fmt <file.kinema...>");
    return 2;
  }

  const write = flags.has("write") || flags.has("w");
  const check = flags.has("check");

  if (positional.length > 1 && !write && !check) {
    console.error(c.red("Formatting multiple files requires --write or --check."));
    return 2;
  }

  let worstCode = 0;

  for (const file of positional) {
    const source = readSourceFile(file);
    if (source === null) { worstCode = Math.max(worstCode, 2); continue; }

    const formatted = formatSource(source);

    if (check) {
      if (source !== formatted) {
        console.error(c.yellow(`${file}: not canonically formatted`));
        worstCode = Math.max(worstCode, 1);
      }
      continue;
    }

    if (write) {
      if (source === formatted) continue;
      try {
        writeFileSync(file, formatted, "utf-8");
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(c.red(`Cannot write ${file}: ${msg}`));
        worstCode = Math.max(worstCode, 2);
      }
      continue;
    }

    process.stdout.write(formatted);
  }

  return worstCode;
}

// ---------------------------------------------------------------------------
// help
// ---------------------------------------------------------------------------

function printHelp(): void {
  console.log(`kinema — the language of moving scenes (v${VERSION})`);
  console.log("");
  console.log("Usage: kinema <command> [args]");
  console.log("");
  console.log("Commands:");
  console.log("  validate <file>   Parse and compile; print diagnostics");
  console.log("  studio <folder>   Open your video or 3D scene and add camera moves with buttons");
  console.log("  compile  <file>   Emit the Intermediate Representation");
  console.log("  bake     <file>   Emit baked tracks: every frame's state, for engines without a runtime");
  console.log("  fmt      <file>   Format to canonical form");
  console.log("  version           Print the version");
  console.log("  help              Print this message");
  console.log("");
  console.log("Flags:");
  console.log("  -h, --help        Show help for a command");
  console.log("  -v, --version     Show version");
  console.log("  --v1              validate/compile with the draft Kinema 1.0 language");
  console.log("");
  console.log("Exit codes:");
  console.log("  0  success");
  console.log("  1  diagnostics (compile errors, --check failure)");
  console.log("  2  IO or usage error");
}

// ---------------------------------------------------------------------------
// kinema studio <folder or scene file> [--port N]
// ---------------------------------------------------------------------------

async function cmdStudio(args: string[]): Promise<number> {
  const { flags, options, positional } = parseArgs(args);
  if (flags.has("help") || flags.has("h") || positional.length !== 1) {
    console.log("Usage: kinema studio <folder or scene file> [--port N]");
    console.log("");
    console.log("Opens your video or 3D scene in your browser, next to the builder. Add camera moves");
    console.log("with buttons, then Save.");
    console.log("  a folder with index.html, or a Remotion project: the moves are written into");
    console.log("    <folder>/kinema/ and play when you render the video the way you always do.");
    console.log("  a 3D scene file (.glb or .gltf): a copy with the camera in it is written next to it.");
    return positional.length === 1 || flags.has("help") || flags.has("h") ? 0 : 2;
  }
  const { startStudio } = await import("@kinema/adapter-html/studio");
  try {
    const studio = await startStudio({ folder: positional[0], port: options.has("port") ? Number(options.get("port")) : undefined });
    console.log(`Kinema studio is open for ${c.cyan(positional[0])}`);
    console.log(`Open this in your browser:  ${c.cyan(studio.url)}`);
    console.log(c.dim("Press Ctrl+C here to close it."));
    await new Promise<void>(() => {});
    return 0;
  } catch (e) {
    console.error(c.red(e instanceof Error ? e.message : String(e)));
    return 2;
  }
}
