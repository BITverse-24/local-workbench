// Build the user-facing `workbench` CLI bundle with esbuild.
const path = require("node:path");
const { buildSync } = require("esbuild");

const ROOT = path.resolve(__dirname, "..");

function build() {
  buildSync({
    bundle: true,
    platform: "node",
    target: "node18",
    format: "cjs",
    logLevel: "info",
    entryPoints: [path.join(ROOT, "cli", "src", "index.ts")],
    outfile: path.join(ROOT, "cli", "dist", "workbench.cjs"),
    external: [
      "electron",
      "better-sqlite3",
      "canvas",
      "@huggingface/transformers",
      "pdfjs-dist",
      "pdfjs-dist/*",
      "quickjs-emscripten",
      "@jitl/*",
    ],
    define: {
      __WORKBENCH_BUILD_ID__: JSON.stringify(`local-workbench@${require("../package.json").version}`),
    },
  });
}

if (require.main === module) build();
module.exports = { build };
