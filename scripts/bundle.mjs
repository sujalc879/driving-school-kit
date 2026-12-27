// Build one server program into dist/: node ../../scripts/bundle.mjs src/index.ts src/cli/admin.ts
// Our own @ds packages are TypeScript files, so they become part of the bundle. Every package
// from npm stays outside and comes from node_modules in the version of the lockfile.
import { rm } from "node:fs/promises";
import { build } from "esbuild";

const entryPoints = process.argv.slice(2);
if (!entryPoints.length) throw new Error("Name at least one file");
await rm("dist", { recursive: true, force: true });
await build({
  entryPoints,
  entryNames: "[name]",
  outdir: "dist",
  bundle: true,
  splitting: true,
  platform: "node",
  format: "esm",
  target: "node26",
  sourcemap: true,
  logLevel: "warning",
  plugins: [
    {
      name: "npm-packages-stay-outside",
      setup({ onResolve }) {
        onResolve({ filter: /^[^./]/ }, ({ path, kind }) =>
          path.startsWith("@ds/") || kind === "entry-point" ? undefined : { path, external: true },
        );
      },
    },
  ],
});
