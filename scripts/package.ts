/**
 * Builds the extension and packs dist/ into a ZIP for the Chrome Web Store
 * upload, with manifest.json at the archive root.
 * Usage: bun run package  →  transcribe-wa-web-<version>.zip
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");

async function run(cmd: string[], cwd: string): Promise<void> {
  const proc = Bun.spawn(cmd, { cwd, stdout: "inherit", stderr: "inherit" });
  if ((await proc.exited) !== 0) throw new Error(`${cmd.join(" ")} failed`);
}

await run(["bun", "run", "scripts/build.ts"], root);
const { version } = await Bun.file(join(dist, "manifest.json")).json();
const zipPath = join(root, `transcribe-wa-web-${version}.zip`);
await rm(zipPath, { force: true });
await run(["zip", "-qrX", zipPath, ".", "-x", ".*"], dist);
console.log(`Packed ${zipPath}`);
