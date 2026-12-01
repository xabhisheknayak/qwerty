import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { crx, type ManifestV3Export } from "@crxjs/vite-plugin";
import manifest from "./manifest.json" with { type: "json" };

export default defineConfig({
  plugins: [
    react(),
    crx({
      manifest: manifest as unknown as ManifestV3Export,
      contentScripts: {
        standaloneFiles: ["src/content/index.tsx"]
      }
    })
  ],
  build: {
    rollupOptions: {
      input: {
        notes: "src/notes/notes.html"
      }
    }
  }
});
