/**
 * Captures the real extension UI in English and German for the README banners
 * and the Chrome Web Store images: dist/ runs in Chromium against a stand-in
 * chat page and a local mock API, with invented messages and fake keys. The
 * brand frames around the captures are not part of this repository.
 *
 * Usage: bun run capture-ui <out-dir>        (builds first)
 * Writes <out-dir>/{en,de}/{chat,chat-clear,summary,connections,models,popup}.png
 * Optional: CHROMIUM_PATH=/path/to/Chromium
 */
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type BrowserContext, type Page, chromium } from "playwright";
import { type Language, setLanguage, t } from "../src/shared/i18n";
import type { ProviderId } from "../src/shared/settings";

const root = join(import.meta.dir, "..");
const target = process.argv[2];
if (!target) throw new Error("Usage: bun run capture-ui <out-dir>");
const work = await mkdtemp(join(tmpdir(), "wvt-images-"));
const WA = "https://web.whatsapp.com";
const LANGUAGES: Language[] = ["en", "de"];

// ---------- invented content ----------

const DEMO: Record<Language, { transcript: string; long: string; summary: string; file: string }> = {
  en: {
    transcript: "I'm almost there, the train is ten minutes late. Feel free to start without me.",
    long: "Hey, quick one about Saturday. We moved dinner to seven because the court is booked until six. Could you bring bread and a salad? And let me know by Thursday if you're coming.",
    summary:
      "Dinner on Saturday moves to **7 pm** because the court is booked until 6.\n\n### To do\n- Bring bread and a salad\n- Reply by Thursday whether you're coming\n\n### Dates\n- Saturday, 7 pm: dinner",
    file: "voice-message.ogg",
  },
  de: {
    transcript: "Bin gleich da, der Zug hat zehn Minuten Verspätung. Fangt ruhig schon ohne mich an.",
    long: "Hey, kurz wegen Samstag. Wir haben das Essen auf sieben verschoben, weil der Platz bis sechs gebucht ist. Bringst du Brot und einen Salat mit? Und sag bis Donnerstag Bescheid, ob du kommst.",
    summary:
      "Das Essen am Samstag ist auf **19 Uhr** verschoben, weil der Platz bis 18 Uhr gebucht ist.\n\n### Zu tun\n- Brot und einen Salat mitbringen\n- Bis Donnerstag zusagen oder absagen\n\n### Termine\n- Samstag, 19 Uhr: Essen",
    file: "sprachnachricht.ogg",
  },
};

let current: Language = "en";

/** Mock API on localhost; the extension allows plain http there. */
const api = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/v1/chat/completions") {
      return Response.json({ choices: [{ message: { role: "assistant", content: DEMO[current].summary } }] });
    }
    if (path !== "/v1/audio/transcriptions") return new Response("Not Found", { status: 404 });
    const file = (await req.formData()).get("file") as Blob;
    const long = (await file.text()).includes("long");
    return Response.json({ text: long ? DEMO[current].long : DEMO[current].transcript });
  },
});

// ---------- stand-in chat page ----------

function waveform(seed: number, played: number): string {
  return Array.from({ length: 38 }, (_, i) => {
    const height = 6 + Math.round(Math.abs(Math.sin(i * 1.7 + seed) * Math.cos(i * 0.6 + seed * 2)) * 20);
    return `<i style="height:${height}px"${i < played ? ' class="p"' : ""}></i>`;
  }).join("");
}

function voiceRow(id: string, media: string, duration: string, time: string, seed: number, played: number): string {
  return `<div role="row"><div data-id="${id}" data-media="${media}"><div class="message-in"><div class="bubble">
    <span class="play"></span>
    <span class="track"><span class="wave">${waveform(seed, played)}</span><span class="meta"><span>${duration}</span><span>${time}</span></span></span>
    <span class="avatar"></span>
  </div></div></div></div>`;
}

function chatPage(view: string): string {
  const rows =
    view === "summary"
      ? voiceRow("3EB0F000000000LONG3", "long", "0:48", "18:02", 3, 0)
      : voiceRow("3EB0F000000000AAAA1", "short", "0:30", "10:41", 1, 0) + voiceRow("3EB0F000000000BBBB2", "short", "0:12", "10:44", 2, 15);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; background: transparent; font-family: ${CHAT_FONT}; }
    #main { width: 500px; padding: 18px 4px; background: #efeae2; }
    #main.clear { background: transparent; }
    .message-in { padding: 4px 24px; }
    .bubble { display: flex; align-items: center; gap: 14px; width: 360px; padding: 10px 14px 8px; background: #fff; border-radius: 10px; box-shadow: 0 1px 1px rgba(11,20,26,.13); }
    .play { border-style: solid; border-width: 9px 0 9px 15px; border-color: transparent transparent transparent #54656f; }
    .track { flex: 1; min-width: 0; }
    .wave { display: flex; align-items: center; gap: 2px; height: 30px; }
    .wave i { width: 3px; border-radius: 2px; background: #b7c0c5; }
    .wave i.p { background: #54656f; }
    .meta { display: flex; justify-content: space-between; margin-top: 2px; font-size: 11px; color: #667781; }
    .avatar { position: relative; width: 44px; height: 44px; border-radius: 50%; background: #dfe5e7; flex: none; }
    .avatar::after { content: ""; position: absolute; right: -1px; bottom: -1px; width: 10px; height: 10px; border-radius: 50%; background: #25d366; border: 2px solid #fff; }
  </style></head><body><div id="main">${rows}</div><script>
    const models = Array.from(document.querySelectorAll("[data-id]"), (row) => {
      const id = row.dataset.id, serialized = "false_491700000000@c.us_" + id;
      const remote = { _serialized: "491700000000@c.us", toString: () => "491700000000@c.us" };
      return { id: { id, fromMe: false, remote, _serialized: serialized, toString: () => serialized }, type: "ptt",
        mimetype: "audio/ogg; codecs=opus", directPath: "/media/" + row.dataset.media + ".ogg", mediaKey: "demo",
        mediaData: { mimetype: "audio/ogg; codecs=opus", mediaBlob: null } };
    });
    const chat = { id: models[0].id.remote, msgs: { getModelsArray: () => models } };
    const modules = {
      WAWebCollections: { Msg: { get: (key) => models.find((m) => m.id._serialized === String(key)), getModelsArray: () => models },
        Chat: { getActive: () => chat, getModelsArray: () => [chat] } },
      WAWebMsgKey: { fromString: (s) => ({ remote: s.split("_")[1], toString: () => s }) },
      WAWebDownloadManager: { downloadManager: { async downloadAndMaybeDecrypt({ directPath }) { return (await fetch(directPath)).arrayBuffer(); } } },
    };
    window.require = (id) => { if (!(id in modules)) throw new Error("unknown " + id); return modules[id]; };
    window.importNamespace = (id) => ({ default: window.require(id) });
  </script></body></html>`;
}

const CHAT_FONT = '"Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif';

// ---------- extension in Chromium ----------

const extensionDir = join(work, "extension");
await cp(join(root, "dist"), extensionDir, { recursive: true });
const manifestPath = join(extensionDir, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
// Shows the granted state without a permission prompt.
manifest.host_permissions = ["http://localhost/*", "https://api.openai.com/*", "https://openrouter.ai/*"];
await writeFile(manifestPath, JSON.stringify(manifest));

const context: BrowserContext = await chromium.launchPersistentContext(join(work, "profile"), {
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chromium" }),
  headless: true,
  deviceScaleFactor: 2,
  colorScheme: "light",
  args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
});
await context.route(`${WA}/**`, async (route) => {
  const url = new URL(route.request().url());
  const media = url.pathname.match(/^\/media\/(\w+)\.ogg$/);
  if (media) return route.fulfill({ body: `OggS ${media[1]}`, contentType: "audio/ogg" });
  return route.fulfill({ body: chatPage(url.searchParams.get("view") ?? "transcribe"), contentType: "text/html" });
});
let [worker] = context.serviceWorkers();
worker ??= await context.waitForEvent("serviceworker");
const extensionId = new URL(worker.url()).host;
for (const page of context.pages()) await page.close(); // settings tab opened on install

async function configure(language: Language, transcription: ProviderId, summary: ProviderId): Promise<void> {
  const models: Record<ProviderId, [string, string]> = {
    openai: ["whisper-1", "gpt-6-luna"],
    openrouter: ["openai/whisper-large-v3-turbo", "openai/gpt-6-luna"],
    local: ["whisper-demo", "summary-demo"],
    custom: ["", ""],
  };
  const settings = {
    version: 2,
    connections: {
      openai: { baseUrl: "https://api.openai.com/v1" },
      openrouter: { baseUrl: "https://openrouter.ai/api/v1" },
      local: { baseUrl: `http://localhost:${api.port}/v1` },
      custom: { baseUrl: "" },
    },
    transcription: { provider: transcription, model: models[transcription][0] },
    summary: { provider: summary, model: models[summary][1] },
    language,
    uploadFormat: "original",
    maxFileSizeMb: 25,
    timeoutSec: 120,
  };
  await worker!.evaluate(async (stored) => {
    await chrome.storage.local.set({ settings: stored });
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("wvt-secrets", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("secrets");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("secrets", "readwrite");
        tx.objectStore("secrets").put("sk-demo-0000000000000000demo", "apiKey:openai");
        tx.objectStore("secrets").put("sk-or-demo-000000000000demo", "apiKey:openrouter");
        tx.oncomplete = () => {
          open.result.close();
          resolve();
        };
      };
    });
  }, settings);
}

async function captureChat(view: "transcribe" | "summary"): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize({ width: 500, height: 900 });
  await page.goto(`${WA}/?view=${view}`);
  const target = page.locator(`[data-id$="${view === "summary" ? "LONG3" : "BBBB2"}"] [data-wvt-host]`);
  await target.getByRole("button", { name: t(view === "summary" ? "summarize" : "transcribe") }).click();
  const expected = view === "summary" ? t("copy") : DEMO[current].transcript;
  await target.getByText(expected).first().waitFor({ timeout: 10_000 });
  await page.mouse.move(0, 899);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  return page;
}

async function capture(language: Language, out: string): Promise<void> {
  current = language;
  setLanguage(language);
  await mkdir(out, { recursive: true });
  const file = (name: string): string => join(out, `${name}.png`);

  await configure(language, "local", "local");
  const transcribe = await captureChat("transcribe");
  await transcribe.locator("#main").screenshot({ path: file("chat") });
  await transcribe.evaluate(() => document.getElementById("main")!.classList.add("clear"));
  await transcribe.locator("#main").screenshot({ path: file("chat-clear"), omitBackground: true });
  await transcribe.close();
  const summarized = await captureChat("summary");
  await summarized.locator("#main").screenshot({ path: file("summary") });
  await summarized.close();

  await configure(language, "openai", "openrouter");
  const options = await context.newPage();
  await options.setViewportSize({ width: 680, height: 1800 });
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.locator("#summaryPermissionState").getByText(t("options.permissionGranted")).waitFor();
  await options.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // Give both groups their own page background around the card.
  await options.addStyleTag({ content: ".group { margin: 0; padding: 16px 16px 18px; background: var(--bg); }" });
  await options.locator(".group").nth(0).screenshot({ path: file("connections") });
  await options.locator(".group").nth(1).screenshot({ path: file("models") });
  await options.close();

  const popupPage = await context.newPage();
  await popupPage.setViewportSize({ width: 380, height: 600 });
  await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
  await popupPage.getByText("api.openai.com").waitFor();
  await popupPage.setInputFiles("#file", { name: DEMO[language].file, mimeType: "audio/ogg", buffer: Buffer.alloc(48 * 1024) });
  await popupPage.waitForTimeout(400); // let the buttons finish fading in
  await popupPage.locator("body").screenshot({ path: file("popup") });
  await popupPage.close();
}

try {
  for (const language of LANGUAGES) {
    await capture(language, resolve(target, language));
    console.log(`UI captures (${language}) written`);
  }
} finally {
  await context.close();
  api.stop(true);
  await rm(work, { recursive: true, force: true });
}
