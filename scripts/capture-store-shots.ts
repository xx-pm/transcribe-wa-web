/**
 * Captures the real extension pages (settings, manual fallback) for the Chrome
 * Web Store screenshots, with demo settings and a fake API key.
 * Usage: bun run build && bun run scripts/capture-store-shots.ts <out-dir>
 * Optional: CHROMIUM_PATH=/path/to/Chromium
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const outDir = process.argv[2];
if (!outDir) throw new Error("Usage: bun run scripts/capture-store-shots.ts <out-dir>");

const root = join(import.meta.dir, "..");
const work = await mkdtemp(join(tmpdir(), "wvt-shots-"));
const extensionDir = join(work, "extension");
await cp(join(root, "dist"), extensionDir, { recursive: true });
const manifestPath = join(extensionDir, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
manifest.host_permissions = ["https://api.openai.com/*"]; // shows the granted state without a prompt
await writeFile(manifestPath, JSON.stringify(manifest));

const context = await chromium.launchPersistentContext(join(work, "profile"), {
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chromium" }),
  headless: true,
  deviceScaleFactor: 2,
  colorScheme: "light",
  args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
});
let [worker] = context.serviceWorkers();
worker ??= await context.waitForEvent("serviceworker");
const extensionId = new URL(worker.url()).host;

await worker.evaluate(async () => {
  await chrome.storage.local.set({
    settings: { baseUrl: "https://api.openai.com/v1", model: "whisper-1", uploadFormat: "original", maxFileSizeMb: 25, timeoutSec: 120 },
  });
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("wvt-secrets", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("secrets");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("secrets", "readwrite");
      tx.objectStore("secrets").put("sk-demo-0000000000000000demo", "apiKey");
      tx.oncomplete = () => resolve();
    };
  });
});

for (const page of context.pages()) await page.close(); // options tab opened on install

const options = await context.newPage();
await options.setViewportSize({ width: 720, height: 1000 });
await options.goto(`chrome-extension://${extensionId}/options.html`);
await options.getByText("Chrome hat den Zugriff auf diesen Host freigegeben.").waitFor();
await options.locator("main").screenshot({ path: join(outDir, "options.png") });

const popup = await context.newPage();
await popup.setViewportSize({ width: 380, height: 600 });
await popup.goto(`chrome-extension://${extensionId}/popup.html`);
await popup.getByText("Audio wird gesendet an api.openai.com.").waitFor();
await popup.setInputFiles("#file", {
  name: "sprachnachricht.ogg",
  mimeType: "audio/ogg",
  buffer: Buffer.alloc(48 * 1024),
});
await popup.locator("main").screenshot({ path: join(outDir, "popup.png") });

await context.close();
await rm(work, { recursive: true, force: true });
console.log(`Screenshots written to ${outDir}`);
