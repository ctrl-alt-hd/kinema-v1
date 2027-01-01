import { defineConfig } from "vite";

// Relative base so the built pages can be hosted from any path. Four pages: the playground
// (index.html), and the studios for your own video (studio.html), your own 3D scene (scene.html) and a
// world of cutout drawings (cutout.html), all served by `kinema studio`.
export default defineConfig({ base: "./", build: { rollupOptions: { input: { main: "index.html", studio: "studio.html", scene: "scene.html", cutout: "cutout.html" } } } });
