import { defineConfig, minify, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { crx, type ManifestV3Export } from "@crxjs/vite-plugin";
import manifest from "./manifest.json" with { type: "json" };

/**
 * Ensures Chrome MV3 content scripts (which reject raw non-character codepoints
 * like U+FFFF with "It isn't UTF-8 encoded") are emitted as 100% pure ASCII.
 */
function asciiEscapeJsBundles(): Plugin {
  return {
    name: "qwerty:ascii-escape-js",
    apply: "build",
    enforce: "post",
    async generateBundle(_options, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        if (!fileName.endsWith(".js")) continue;

        const source =
          output.type === "chunk"
            ? output.code
            : typeof output.source === "string"
              ? output.source
              : Buffer.from(output.source).toString("utf8");

        const result = await minify(fileName, source, {
          compress: false,
          mangle: false,
          codegen: { asciiOnly: true }
        });

        if (result.errors.length > 0) {
          this.error(`ASCII escape failed for ${fileName}: ${result.errors[0].message}`);
        }

        if (output.type === "chunk") {
          output.code = result.code;
        } else {
          output.source = result.code;
        }
      }
    }
  };
}

export default defineConfig(({ command, mode }) => ({
  define:
    command === "build"
      ? {
          "process.env.NODE_ENV": JSON.stringify(mode === "development" ? "development" : "production")
        }
      : undefined,
  plugins: [
    react(),
    crx({
      manifest: manifest as unknown as ManifestV3Export,
      contentScripts: {
        standaloneFiles: ["src/content/index.tsx"]
      }
    }),
    asciiEscapeJsBundles()
  ],
  build: {
    rollupOptions: {
      input: {
        notes: "src/notes/notes.html"
      }
    }
  }
}));

