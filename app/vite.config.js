import { defineConfig } from "vite";
import editorPlugin from "./editor/vite-plugin.js";

// Relative base so the built site works from a GitHub Pages project path
// (https://<user>.github.io/<repo>/) without knowing the repo name.
export default defineConfig({
  base: "./",
  build: { outDir: "dist", chunkSizeWarningLimit: 4000 },
  server: { port: 5176, strictPort: true },
  plugins: [
    // In-app editor (src/editor/): dev server only; saves edits into these files
    editorPlugin({
      textFiles: ["src/config"],
      cssFiles: ["src/style.css"],
      configFiles: ["src/config/map.js", "src/config/nationalities.js"],
    }),
  ],
});
