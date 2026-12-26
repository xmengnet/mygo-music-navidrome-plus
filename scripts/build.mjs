// Bundles src/index.js into a single self-contained index.js at repo root (ESM).
// moejs compiles only the single entry file, so relative imports must be inlined at build time.

import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

await build({
  entryPoints: [path.join(root, "src/index.js")],
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  outfile: path.join(root, "index.js"),
  legalComments: "none",
  banner: {
    js: "// Navidrome Plus for MyGo Music — bundled from src/ by scripts/build.mjs. Do not edit index.js directly.\n",
  },
});

// Keep package.json version in sync with plugin.json version.
const pluginJsonPath = path.join(root, "plugin.json");
const pkgJsonPath = path.join(root, "package.json");
const plugin = JSON.parse(await readFile(pluginJsonPath, "utf8"));
const pkg = JSON.parse(await readFile(pkgJsonPath, "utf8"));
if (pkg.version !== plugin.version) {
  pkg.version = plugin.version;
  await writeFile(pkgJsonPath, JSON.stringify(pkg, null, 2) + "\n");
}
console.log(`Built index.js for ${plugin.id} v${plugin.version}`);
