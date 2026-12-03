/**
 * Bundles the extension into dist/ (load that folder via chrome://extensions).
 * Content scripts must be classic scripts, hence IIFE; the service worker is a module.
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const src = join(root, "src");
const dist = join(root, "dist");

const watch = process.argv.includes("--watch");

async function build(): Promise<void> {
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });

  const common = { target: "browser", minify: false, sourcemap: "linked", outdir: dist } as const;
  const results = await Promise.all([
    Bun.build({ ...common, entrypoints: [join(src, "background/service-worker.ts")], format: "esm", naming: "background.js" }),
    Bun.build({ ...common, entrypoints: [join(src, "content/index.ts")], format: "iife", naming: "content.js" }),
    Bun.build({ ...common, entrypoints: [join(src, "whatsapp/page-bridge.ts")], format: "iife", naming: "page-bridge.js" }),
    Bun.build({ ...common, entrypoints: [join(src, "options/options.ts")], format: "iife", naming: "options.js" }),
    Bun.build({ ...common, entrypoints: [join(src, "popup/popup.ts")], format: "iife", naming: "popup.js" }),
  ]);
  for (const result of results) {
    if (!result.success) {
      for (const log of result.logs) console.error(log);
      throw new Error("Build failed");
    }
  }

  const statics: [string, string][] = [
    ["static/manifest.json", "manifest.json"],
    ["static/_locales", "_locales"],
    ["static/pages.css", "pages.css"],
    ["static/icons", "icons"],
    ["options/options.html", "options.html"],
    ["options/options.css", "options.css"],
    ["popup/popup.html", "popup.html"],
    ["popup/popup.css", "popup.css"],
  ];
  for (const [from, to] of statics) await cp(join(src, from), join(dist, to), { recursive: true });
  await copyFonts();
  console.log(`Built extension into ${dist}`);
}

/** Brand fonts (SIL Open Font License), latin subset only; the license travels with them. */
const FONTS: [pkg: string, files: string[]][] = [
  ["instrument-sans", ["instrument-sans-latin-400-normal", "instrument-sans-latin-500-normal", "instrument-sans-latin-600-normal"]],
  ["dm-serif-display", ["dm-serif-display-latin-400-normal"]],
  ["fragment-mono", ["fragment-mono-latin-400-normal"]],
];

async function copyFonts(): Promise<void> {
  const out = join(dist, "fonts");
  await mkdir(out, { recursive: true });
  for (const [pkg, files] of FONTS) {
    const dir = join(root, "node_modules/@fontsource", pkg);
    for (const file of files) await cp(join(dir, "files", `${file}.woff2`), join(out, `${file}.woff2`));
    await cp(join(dir, "LICENSE"), join(out, `${pkg}-OFL.txt`));
  }
}

await build();

if (watch) {
  const { watch: fsWatch } = await import("node:fs");
  let timer: ReturnType<typeof setTimeout> | undefined;
  fsWatch(src, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((error) => console.error(error)), 100);
  });
  console.log("Watching src/ …");
}
