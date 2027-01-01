// Builds the add-on for Claude Code: everything the studio and the commands need, as plain files in
// plugins/kinema/app, so it runs with nothing but Node.js.  Run it with: npm run plugin:build
//
// Claude Code installs the add-on straight from this repository, without building anything. That is
// why the result is kept in git. A test fails when it is out of date.
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { build as vite } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url)), pages = join(root, "apps/playground");

export async function buildPlugin(out) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  // The worlds are drawn with Three.js, whose license asks to come along.
  copyFileSync(join(root, "node_modules/three/LICENSE"), join(out, "LICENSE-three.txt"));
  const common = { bundle: true, minify: true, logLevel: "warning", absWorkingDir: root };
  const command = (entry, name) => build({
    ...common, entryPoints: [entry], outfile: join(out, name), platform: "node", format: "esm", target: "node20",
    // Only needed inside this repository, where the players are not ready made.
    external: ["esbuild"],
  });
  const player = (entry, name, options) => build({ ...common, entryPoints: [entry], outfile: join(out, "players", `${name}.js`), platform: "browser", target: "es2020", ...options });
  await Promise.all([
    command("packages/cli/src/bin.ts", "kinema.mjs"),
    command("packages/mcp/src/bin.ts", "mcp.mjs"),
    // The same four as in adapters/html/src/studio.ts.
    player("adapters/html/src/attach.ts", "html", { format: "iife", globalName: "KinemaHtml" }),
    player("adapters/html/src/remotion.ts", "remotion", { format: "esm", external: ["react", "remotion"] }),
    player("adapters/cutout/src/page.ts", "cutout", { format: "iife", globalName: "KinemaCutout" }),
    player("adapters/cutout/src/look.ts", "look", { format: "iife", globalName: "KinemaLook" }),
// The studio's three pages. The playground is not one of them.
    vite({ root: pages, configFile: false, base: "./", logLevel: "warn", build: { outDir: join(out, "studio"), emptyOutDir: true, chunkSizeWarningLimit: 2000,
      rollupOptions: { input: ["studio", "scene", "cutout"].map(name => join(pages, `${name}.html`)) } } }),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildPlugin(join(root, "plugins/kinema/app"));
