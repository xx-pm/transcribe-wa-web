/**
 * End-to-end test: loads dist/ into Chromium, serves a stand-in WhatsApp Web
 * page at https://web.whatsapp.com (request interception) and a mock
 * OpenAI-compatible transcription API over HTTPS on localhost.
 *
 * Requires: `bun run build`, ffmpeg (test audio), openssl (test certificate).
 * Run: `bun run test:e2e`. The UI language follows the browser; E2E_LANG=en
 * or E2E_LANG=de forces one (on macOS through the test browser's
 * AppleLanguages default, removed again on exit).
 */
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BrowserContext, type Page, chromium } from "playwright";
import { type Language, language, setLanguage, t } from "../../src/shared/i18n";
import { PROVIDER_IDS, sanitizeSettings } from "../../src/shared/settings";

const root = join(import.meta.dir, "../..");
const work = await mkdtemp(join(tmpdir(), "wvt-e2e-"));
const extensionDir = join(work, "extension");
const WA = "https://web.whatsapp.com";

// ---------- fixtures ----------
async function sh(cmd: string[]): Promise<void> {
  const proc = Bun.spawn(cmd, { stdout: "ignore", stderr: "pipe" });
  if ((await proc.exited) !== 0) throw new Error(`${cmd[0]} failed: ${await new Response(proc.stderr).text()}`);
}

const MEDIA = { a: 440, b: 550, slow: 660, c: 770, hang: 880, rate: 990, summ: 1100 } as const;
type Label = keyof typeof MEDIA;
const mediaByHash = new Map<string, Label>();
for (const [label, freq] of Object.entries(MEDIA)) {
  const file = join(work, `${label}.ogg`);
  await sh(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", `sine=frequency=${freq}:duration=1`, "-c:a", "libopus", "-b:a", "24k", file]);
  mediaByHash.set(createHash("sha256").update(await readFile(file)).digest("hex"), label as Label);
}

await sh([
  "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost",
  "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
  "-keyout", join(work, "key.pem"), "-out", join(work, "cert.pem"),
]);

// ---------- mock transcription API ----------
const uploads: string[] = [];
const chatCalls: string[] = [];
const serverMode = { rejectOgg: false };
// Markdown answer with an HTML injection attempt that must stay visible text.
const SUMMARY_MD = "Kurz gesagt: **Treffen** um 20 Uhr.\n\n### Zu tun\n- Brot kaufen\n- <img src=x onerror=alert(1)>\n";
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  tls: { cert: Bun.file(join(work, "cert.pem")), key: Bun.file(join(work, "key.pem")) },
  idleTimeout: 60,
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
      if (req.headers.get("authorization") !== "Bearer sk-good") return Response.json({ error: { message: "Incorrect API key provided" } }, { status: 401 });
      const body = (await req.json()) as { model: string; messages: { role: string; content: string }[] };
      if (body.model !== "summary-test") return Response.json({ error: { message: `The model ${body.model} does not exist` } }, { status: 404 });
      const transcript = body.messages.at(-1)?.content ?? "";
      chatCalls.push(transcript.match(/Transkript \w+|WAV-Transkript|Hallo/)?.[0] ?? "?");
      return Response.json({ choices: [{ message: { role: "assistant", content: SUMMARY_MD } }] });
    }
    if (req.method !== "POST" || url.pathname !== "/v1/audio/transcriptions") return new Response("Not Found", { status: 404 });
    if (req.headers.get("authorization") !== "Bearer sk-good") {
      return Response.json({ error: { message: "Incorrect API key provided" } }, { status: 401 });
    }
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof Blob) || form.get("model") !== "whisper-test" || form.get("response_format") !== "json") {
      return Response.json({ error: { message: "bad form" } }, { status: 400 });
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isWav = String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF";
    const label = isWav ? "wav" : (mediaByHash.get(createHash("sha256").update(bytes).digest("hex")) ?? "unknown");
    uploads.push(label);
    if (!isWav && serverMode.rejectOgg) {
      return Response.json({ error: { message: "Invalid file format. Supported formats: ['wav']" } }, { status: 400 });
    }
    if (label === "rate") return Response.json({ error: { message: "Rate limit reached" } }, { status: 429, headers: { "Retry-After": "30" } });
    if (label === "slow") await Bun.sleep(2500);
    if (label === "hang") await Bun.sleep(14_000);
    return Response.json({ text: label === "wav" ? "WAV-Transkript" : `Transkript ${label}` });
  },
});
const apiBase = `https://localhost:${server.port}/v1`;

// Stand-in for a local Whisper server: plain http, no API key expected.
const localAuth: (string | null)[] = [];
const localServer = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    if (req.method !== "POST" || new URL(req.url).pathname !== "/v1/audio/transcriptions") return new Response("Not Found", { status: 404 });
    localAuth.push(req.headers.get("authorization"));
    const form = await req.formData();
    if (!(form.get("file") instanceof Blob) || form.get("model") !== "local-whisper") return Response.json({ error: { message: "bad form" } }, { status: 400 });
    return Response.json({ text: "Lokales Transkript" });
  },
});

// ---------- extension copy with pre-granted test host ----------
await cp(join(root, "dist"), extensionDir, { recursive: true });
const manifestPath = join(extensionDir, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
manifest.host_permissions = ["https://localhost/*", "http://localhost/*"]; // avoids the permission prompt in tests
await writeFile(manifestPath, JSON.stringify(manifest, null, 2));

// ---------- UI language ----------
const forcedLanguage = process.env.E2E_LANG as Language | undefined;
// Chromium ignores --lang on macOS and reads AppleLanguages instead.
const BROWSER_DOMAINS = ["org.chromium.Chromium", "com.google.chrome.for.testing"];
if (forcedLanguage && process.platform === "darwin") {
  for (const domain of BROWSER_DOMAINS) await sh(["defaults", "write", domain, "AppleLanguages", "-array", forcedLanguage]);
  process.on("exit", () => {
    for (const domain of BROWSER_DOMAINS) Bun.spawnSync(["defaults", "delete", domain, "AppleLanguages"]);
  });
}

const context: BrowserContext = await chromium.launchPersistentContext(join(work, "profile"), {
  // Optional: reuse an existing Chromium build instead of Playwright's download.
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chromium" }),
  headless: process.env.HEADED ? false : true,
  ignoreHTTPSErrors: true,
  args: [
    `--disable-extensions-except=${extensionDir}`,
    `--load-extension=${extensionDir}`,
    "--ignore-certificate-errors",
    ...(forcedLanguage ? [`--lang=${forcedLanguage}`] : []),
  ],
});
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: WA });

const fixtureHtml = await readFile(join(import.meta.dir, "fixtures/whatsapp.html"), "utf8");
await context.route(`${WA}/**`, async (route) => {
  const url = new URL(route.request().url());
  const media = url.pathname.match(/^\/media\/(\w+)\.ogg$/);
  if (media) {
    const file = join(work, `${media[1]}.ogg`);
    if (await Bun.file(file).exists()) {
      return route.fulfill({ body: Buffer.from(await readFile(file)), contentType: "audio/ogg" });
    }
    return route.fulfill({ status: 404 });
  }
  return route.fulfill({ body: fixtureHtml, contentType: "text/html" });
});

let [worker] = context.serviceWorkers();
worker ??= await context.waitForEvent("serviceworker");
const extensionId = new URL(worker.url()).host;
// Expected texts come from the same dictionary as the extension, in the browser's language.
const uiLanguage = await worker.evaluate(() => chrome.i18n.getUILanguage());
setLanguage(uiLanguage.toLowerCase().startsWith("de") ? "de" : "en");
if (forcedLanguage && language() !== forcedLanguage) throw new Error(`Browser language is ${uiLanguage}, not ${forcedLanguage}`);
console.log(`UI-Sprache: ${language()} (Browser: ${uiLanguage})`);
if (process.env.DEBUG) {
  worker.on("console", (m) => console.log(`    [sw] ${m.text()}`));
  context.on("page", (p) => p.on("console", (m) => console.log(`    [page] ${m.text()}`)));
}

/** Settings in the 0.4 shape (one service), converted like the extension migrates them. */
async function setSettings(overrides: Record<string, unknown> = {}): Promise<void> {
  const legacy = { baseUrl: apiBase, apiKey: "sk-good", model: "whisper-test", summaryModel: "summary-test", uploadFormat: "original", maxFileSizeMb: 25, timeoutSec: 10, ...overrides };
  const settings = sanitizeSettings(legacy as Parameters<typeof sanitizeSettings>[0]);
  const keys = Object.fromEntries(PROVIDER_IDS.map((id) => [`apiKey:${id}`, settings.connections[id].apiKey]));
  const stored = {
    ...settings,
    version: 2,
    connections: Object.fromEntries(PROVIDER_IDS.map((id) => [id, { baseUrl: settings.connections[id].baseUrl }])),
  };
  // Mirrors saveSettings(): API keys in extension-origin IndexedDB, rest in storage.local.
  await worker!.evaluate(async ({ stored, keys }) => {
    await chrome.storage.local.set({ settings: stored });
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("wvt-secrets", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("secrets");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("secrets", "readwrite");
        const store = tx.objectStore("secrets");
        store.clear();
        for (const [name, value] of Object.entries(keys)) if (value) store.put(value, name);
        tx.oncomplete = () => {
          open.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, { stored, keys });
}

// ---------- tiny test harness ----------
let failures = 0;
async function check(name: string, fn: () => Promise<void>): Promise<void> {
  const started = Date.now();
  try {
    await fn();
    console.log(`  ✓ ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    failures++;
    if (process.env.DEBUG && typeof page !== "undefined") {
      console.log("    UI:", JSON.stringify(await page.evaluate(() =>
        Array.from(document.querySelectorAll("[data-wvt-host]"), (h) => h.shadowRoot?.textContent ?? ""),
      )));
    }
    console.log(`  ✗ ${name}\n    ${error instanceof Error ? error.message.split("\n").slice(0, 6).join("\n    ") : error}`);
  }
}
function assertEqual<T>(actual: T, expected: T, what: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
const count = (label: string) => uploads.filter((u) => u === label).length;
const row = (page: Page, suffix: string) => page.locator(`[data-id$="${suffix}"]`);
const ui = (page: Page, suffix: string) => row(page, suffix).locator("[data-wvt-host]");
const T = { timeout: 8000 };

console.log("WhatsApp Web (Teststand-in)");
await setSettings();
const page = await context.newPage();
await page.goto(`${WA}/`);

await check("Button erscheint nur bei Sprachnachrichten", async () => {
  await ui(page, "AAAA1").getByRole("button", { name: t("transcribe") }).waitFor(T);
  await ui(page, "BBBB2").getByRole("button", { name: t("transcribe") }).waitFor(T);
  assertEqual(await ui(page, "TEXT3").count(), 0, "UI bei Textnachricht");
});

await check("Button sitzt bündig unter der Sprechblase", async () => {
  for (const [suffix, side] of [["AAAA1", "left"], ["BBBB2", "right"]] as const) {
    const bubble = await row(page, suffix).locator(".bubble").boundingBox();
    const button = await ui(page, suffix).locator(".row").boundingBox(); // both buttons as a group
    if (!bubble || !button) throw new Error(`keine Box für ${suffix}`);
    const delta = side === "left" ? button.x - bubble.x : bubble.x + bubble.width - (button.x + button.width);
    if (Math.abs(delta) > 2) throw new Error(`${suffix}: Versatz ${delta}px zur ${side === "left" ? "linken" : "rechten"} Blasenkante`);
  }
});

await check("Zwei Sprachnachrichten einzeln transkribieren, Text an richtiger Nachricht", async () => {
  await ui(page, "AAAA1").getByRole("button", { name: t("transcribe") }).click();
  await ui(page, "AAAA1").getByText("Transkript a", { exact: true }).waitFor(T);
  assertEqual(await ui(page, "BBBB2").getByText("Transkript a").count(), 0, "A-Text bei B");
  await ui(page, "BBBB2").getByRole("button", { name: t("transcribe") }).click();
  await ui(page, "BBBB2").getByText("Transkript b", { exact: true }).waitFor(T);
  assertEqual(await ui(page, "AAAA1").getByText("Transkript a", { exact: true }).count(), 1, "A bleibt");
  assertEqual([count("a"), count("b")], [1, 1], "Uploads a/b");
});

await check("Kopieren übernimmt den Text der jeweiligen Nachricht", async () => {
  await ui(page, "BBBB2").getByRole("button", { name: t("copy") }).click();
  await ui(page, "BBBB2").getByRole("button", { name: t("copied") }).waitFor(T);
  assertEqual(await page.evaluate(() => navigator.clipboard.readText()), "Transkript b", "Zwischenablage");
});

await check("Zusammenfassen: transkribiert, fasst zusammen und rendert Markdown sicher", async () => {
  const view = ui(page, "SUMM9");
  await view.getByRole("button", { name: t("summarize") }).click();
  await view.getByText("Treffen", { exact: true }).waitFor(T);
  const rendered = await view.evaluate((host) => {
    const root = host.shadowRoot!;
    return {
      heading: root.querySelector(".md h5")?.textContent,
      strong: root.querySelector(".md strong")?.textContent,
      items: [...root.querySelectorAll(".md li")].map((li) => li.textContent),
      images: root.querySelectorAll("img").length,
      label: root.querySelector(".label")?.textContent,
    };
  });
  assertEqual(rendered, {
    heading: "Zu tun",
    strong: "Treffen",
    items: ["Brot kaufen", "<img src=x onerror=alert(1)>"],
    images: 0,
    label: t("summary"),
  }, "Gerenderte Zusammenfassung");
  assertEqual([count("summ"), chatCalls.filter((c) => c === "Transkript summ").length], [1, 1], "Upload + Chat");
});

await check("Transkript lässt sich unter der Zusammenfassung einblenden", async () => {
  const view = ui(page, "SUMM9");
  const transcript = view.getByText("Transkript summ", { exact: true });
  assertEqual(await transcript.isVisible(), false, "anfangs ausgeblendet");
  await view.getByRole("button", { name: t("transcript"), exact: true }).click();
  await transcript.waitFor({ state: "visible", ...T });
  await view.getByRole("button", { name: t("copy") }).click();
  assertEqual(await page.evaluate(() => navigator.clipboard.readText()), SUMMARY_MD.trim(), "Kopiert die Zusammenfassung");
});

await check("Zusammenfassen nach dem Transkript lädt kein Audio erneut", async () => {
  const view = ui(page, "AAAA1");
  await view.getByRole("button", { name: t("summarize") }).click();
  await view.getByText("Treffen", { exact: true }).waitFor(T);
  assertEqual([count("a"), chatCalls.filter((c) => c === "Transkript a").length], [1, 1], "Uploads/Chat für a");
});

await check("Fehlendes Modell für Zusammenfassungen, Transkript bleibt", async () => {
  await setSettings({ summaryModel: "" });
  const view = ui(page, "BBBB2");
  await view.getByRole("button", { name: t("summarize") }).click();
  await view.getByText(t("error.summaryNotConfigured")).waitFor(T);
  await view.getByText("Transkript b", { exact: true }).waitFor(T);
  await view.getByRole("button", { name: t("openSettings") }).waitFor(T);
  await setSettings();
  await view.getByRole("button", { name: t("retry") }).click();
  await view.getByText("Treffen", { exact: true }).waitFor(T);
  assertEqual(count("b"), 1, "Uploads b");
});

const shots = process.env.SCREENSHOTS;
if (shots) await page.screenshot({ path: join(shots, "whatsapp-done.png"), fullPage: true });

await check("Doppelklick und Chatwechsel während der Verarbeitung", async () => {
  const button = ui(page, "SLOW4").getByRole("button", { name: t("transcribe") });
  await button.waitFor(T);
  await button.dblclick();
  await ui(page, "SLOW4").getByText(t("transcribing")).waitFor(T);
  await page.click("#chat2");
  await ui(page, "CCCC8").getByRole("button", { name: t("transcribe") }).waitFor(T);
  await page.waitForTimeout(3000); // slow upload finishes while chat 2 is open
  assertEqual(await page.locator("#main").getByText("Transkript slow").count(), 0, "Ergebnis in falschem Chat");
  await page.click("#chat1"); // re-rendered rows = reloaded messages
  await ui(page, "SLOW4").getByText("Transkript slow", { exact: true }).waitFor(T);
  await ui(page, "AAAA1").getByText("Treffen", { exact: true }).waitFor(T); // summarised earlier
  assertEqual([count("slow"), count("a"), count("b")], [1, 1, 1], "Uploads nach Neuaufbau");
});

await check("Nicht abrufbare Audiodatei wird angezeigt", async () => {
  await ui(page, "GONE5").getByRole("button", { name: t("transcribe") }).click();
  await ui(page, "GONE5").getByText(t("error.audioUnavailable")).waitFor(T);
  await ui(page, "GONE5").getByRole("button", { name: t("action.manualFallback") }).waitFor(T);
});

await check("Rate-Limit liefert verständliche Meldung", async () => {
  await ui(page, "RATE7").getByRole("button", { name: t("transcribe") }).click();
  await ui(page, "RATE7").getByText(t("error.rateLimitedFor", { seconds: 30 })).waitFor(T);
  await ui(page, "RATE7").getByRole("button", { name: t("retry") }).waitFor(T);
});

await check("Nicht unterstütztes Format → „Als WAV senden“", async () => {
  serverMode.rejectOgg = true;
  await page.click("#chat2");
  await ui(page, "CCCC8").getByRole("button", { name: t("transcribe") }).click();
  await ui(page, "CCCC8").getByText(t("error.unsupportedFormat")).waitFor(T);
  await ui(page, "CCCC8").getByRole("button", { name: t("action.sendAsWav") }).click();
  await ui(page, "CCCC8").getByText("WAV-Transkript", { exact: true }).waitFor(T);
  serverMode.rejectOgg = false;
  await page.click("#chat1");
});

await check("Zeitüberschreitung (Zeitlimit 10 s)", async () => {
  await ui(page, "HANG6").getByRole("button", { name: t("transcribe") }).click();
  await ui(page, "HANG6").getByText(t("error.timeout")).waitFor({ timeout: 15_000 });
});

await check("Ungültiger API-Key", async () => {
  await setSettings({ apiKey: "sk-bad" });
  await page.reload();
  await ui(page, "AAAA1").getByRole("button", { name: t("transcribe") }).click();
  await ui(page, "AAAA1").getByText(t("error.invalidApiKey")).waitFor(T);
  await ui(page, "AAAA1").getByRole("button", { name: t("action.checkApiKey") }).waitFor(T);
});

await check("Fehlende Browserfreigabe für den API-Host", async () => {
  await setSettings({ baseUrl: `https://127.0.0.1:${server.port}/v1` });
  await ui(page, "AAAA1").getByRole("button", { name: t("retry") }).click();
  await ui(page, "AAAA1").getByText(t("error.permissionMissing", { host: `127.0.0.1:${server.port}` })).waitFor(T);
  await ui(page, "AAAA1").getByRole("button", { name: t("action.grantAccess") }).waitFor(T);
});

await check("Fehlende Konfiguration", async () => {
  await setSettings({ model: "" });
  await ui(page, "AAAA1").getByRole("button", { name: t("retry") }).click();
  await ui(page, "AAAA1").getByText(t("error.notConfigured")).waitFor(T);
});

if (shots) await page.screenshot({ path: join(shots, "whatsapp-errors.png"), fullPage: true });

console.log("Manueller Rückfallweg (Erweiterungsseite)");
await setSettings();
const popup = await context.newPage();
await popup.goto(`chrome-extension://${extensionId}/popup.html?view=tab`);

await check("Audiodatei auswählen und transkribieren", async () => {
  await popup.getByText(t("popup.sendingTo", { host: `localhost:${server.port}` })).waitFor(T);
  await popup.setInputFiles("#file", join(work, "b.ogg"));
  await popup.getByRole("button", { name: t("transcribe"), exact: true }).click();
  await popup.getByText("Transkript b", { exact: true }).waitFor(T);
});

await check("Rückfallweg: Zusammenfassen nach dem Transkript", async () => {
  await popup.getByRole("button", { name: t("summarize") }).last().click();
  await popup.locator("#summary").getByText("Treffen", { exact: true }).waitFor(T);
  assertEqual(await popup.locator("#resultLabel").textContent(), t("summary"), "Label");
  assertEqual(await popup.locator("#transcript").isVisible(), false, "Transkript eingeklappt");
  assertEqual(count("b"), 2, "kein weiterer Upload für die Zusammenfassung");
});

await check("Lokaler Server über http ohne API-Key", async () => {
  await setSettings({ baseUrl: `http://localhost:${localServer.port}/v1`, apiKey: "", model: "local-whisper" });
  await popup.reload();
  await popup.getByText(t("popup.sendingTo", { host: `localhost:${localServer.port}` })).waitFor(T);
  await popup.setInputFiles("#file", join(work, "b.ogg"));
  await popup.getByRole("button", { name: t("transcribe"), exact: true }).click();
  await popup.getByText("Lokales Transkript", { exact: true }).waitFor(T);
  assertEqual(localAuth, [null], "Authorization-Header an den lokalen Server");
});

await check("Lokaler Server nicht erreichbar", async () => {
  await setSettings({ baseUrl: "http://localhost:1/v1", apiKey: "", model: "local-whisper" });
  await popup.reload();
  await popup.setInputFiles("#file", join(work, "b.ogg"));
  await popup.getByRole("button", { name: t("transcribe"), exact: true }).click();
  await popup.getByText(t("detail.localServerDown", { host: "localhost:1" })).waitFor(T);
});

if (shots) await popup.screenshot({ path: join(shots, "fallback.png"), fullPage: true });
await setSettings();

console.log("Einstellungen");
const options = await context.newPage();
await options.goto(`chrome-extension://${extensionId}/options.html`);

await check("Seiten sind vollständig übersetzt", async () => {
  // Both pages load their settings before they translate; wait until they have.
  await options.locator("h1").getByText(t("appName"), { exact: true }).waitFor(T);
  await popup.locator("h1").getByText(t("popup.title"), { exact: true }).waitFor(T);
  for (const target of [options, popup]) {
    const result = await target.evaluate(() => ({
      lang: document.documentElement.lang,
      empty: Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))
        .filter((el) => !el.textContent?.trim() || el.textContent.includes("{"))
        .map((el) => el.dataset.i18n),
    }));
    assertEqual(result, { lang: language(), empty: [] }, `Übersetzung ${target.url()}`);
  }
  assertEqual(await options.locator("h1").textContent(), t("appName"), "Überschrift");
  assertEqual(await options.title(), t("options.title"), "Seitentitel");
});

await check("Content Script kann den API-Key nicht lesen", async () => {
  // A content script shares the page origin: neither storage.local nor the page's IndexedDB holds the key.
  const leaked = await page.evaluate(async () => {
    const dbs = (await indexedDB.databases?.()) ?? [];
    return dbs.some((db) => db.name === "wvt-secrets");
  });
  assertEqual(leaked, false, "Schlüssel-DB im Seiten-Origin sichtbar");
});

/** A text in the other UI language, for the language switch. */
/** Connections are collapsed rows; open one before filling its fields. */
async function openConnection(id: string): Promise<void> {
  const toggle = options.locator(`#toggle-${id}`);
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}

function inOtherLanguage<T>(read: () => T): T {
  const current = language();
  setLanguage(current === "de" ? "en" : "de");
  try {
    return read();
  } finally {
    setLanguage(current);
  }
}

await check("Zeigt Ziel-Host und Freigabestatus", async () => {
  await options.locator("#hostName").getByText(`localhost:${server.port}`).waitFor(T);
  await options.locator("#permissionState").getByText(t("options.permissionGranted")).waitFor(T);
  await options.locator("#summaryHostName").getByText(`localhost:${server.port}`).waitFor(T);
  assertEqual(await options.locator("#key-local").inputValue(), "", "API-Key wird nicht im Feld angezeigt");
  assertEqual(await options.locator("#transcriptionProvider").inputValue(), "local", "Dienst der Transkription");
  assertEqual(await options.locator("#summaryProvider").inputValue(), "local", "Dienst der Zusammenfassung");
});

await check("Speichern mit Freigabe des API-Hosts", async () => {
  await options.fill("#model", "whisper-test");
  await options.getByRole("button", { name: t("options.save") }).click();
  await options.getByText(t("options.saved", { host: `localhost:${server.port}` })).waitFor(T);
});

await check("Speichern validiert https", async () => {
  await openConnection("custom");
  await options.fill("#url-custom", "http://insecure.example.com/v1");
  await options.fill("#key-custom", "sk-custom");
  await options.selectOption("#transcriptionProvider", "custom");
  await options.getByRole("button", { name: t("options.save") }).click();
  await options.getByText(t("url.https")).waitFor(T);
});

await check("Zugänge getrennt von der Modellwahl", async () => {
  await options.reload();
  assertEqual(await options.locator("#keyLabel-local").textContent(), t("options.apiKeyOptional"), "lokaler Key optional");
  assertEqual(await options.locator("#keyLabel-openai").textContent(), t("options.apiKey"), "OpenAI-Key Pflicht");
  const openaiLabel = await options.locator('#transcriptionProvider option[value="openai"]').textContent();
  assertEqual(openaiLabel, t("options.providerNotReady", { provider: "OpenAI" }), "OpenAI ohne Key markiert");
  await options.selectOption("#transcriptionProvider", "openai");
  assertEqual(await options.locator("#model").inputValue(), "whisper-test", "eigenes Modell bleibt");
  // OpenRouter only for summaries: preset model fills in, transcription stays untouched.
  assertEqual(await options.locator('[data-provider="openrouter"] .badge').textContent(), t("options.statusMissing"), "OpenRouter noch nicht eingerichtet");
  await openConnection("openrouter");
  await options.fill("#key-openrouter", "or-test");
  assertEqual(await options.locator('[data-provider="openrouter"] .badge').textContent(), t("options.statusReady"), "OpenRouter bereit");
  await options.fill("#summaryModel", "");
  await options.selectOption("#summaryProvider", "openrouter");
  assertEqual(await options.locator("#summaryModel").inputValue(), "openai/gpt-6-luna", "OpenRouter-Modell");
  await options.locator("#summaryHostName").getByText("openrouter.ai").waitFor(T);
  // The saved key belongs to the https mock host and must not travel to another local port.
  await openConnection("local");
  await options.fill("#url-local", "http://localhost:8000/v1");
  await options.getByText(t("options.keyOtherHost", { host: `localhost:${server.port}` })).waitFor(T);
  await options.selectOption("#summaryProvider", "off");
  assertEqual(await options.locator("#summaryFields").isVisible(), false, "Felder bei Aus verborgen");
});

await check("Lokalen Server ohne API-Key speichern", async () => {
  await options.reload();
  await openConnection("local");
  await options.fill("#url-local", `http://localhost:${localServer.port}/v1`);
  await options.selectOption("#transcriptionProvider", "local");
  await options.fill("#model", "local-whisper");
  await options.selectOption("#summaryProvider", "off"); // the local stand-in transcribes only
  await options.getByRole("button", { name: t("options.save") }).click();
  await options.getByText(t("options.saved", { host: `localhost:${localServer.port}` })).waitFor(T);
  await options.getByRole("button", { name: t("options.test") }).click();
  await options.getByText(t("options.testOkNoSummary")).waitFor(T);
  await setSettings();
});

await check("Verbindung testen prüft auch die Zusammenfassung", async () => {
  await options.reload();
  assertEqual(await options.locator("#summaryModel").inputValue(), "summary-test", "Modell im Formular");
  await options.getByRole("button", { name: t("options.test") }).click();
  await options.getByText(t("options.testOk")).waitFor(T);
});

// Before the language switch, so the screenshot shows the run's language.
if (shots) {
  await options.screenshot({ path: join(shots, "options.png"), fullPage: true });
  await openConnection("openai");
  await options.screenshot({ path: join(shots, "options-connection.png"), fullPage: true });
  await options.emulateMedia({ colorScheme: "dark" });
  await options.waitForTimeout(400); // let the color transitions finish
  await options.screenshot({ path: join(shots, "options-dark.png"), fullPage: true });
  await options.emulateMedia({ colorScheme: "light" });
  await options.locator("#toggle-openai").click();
}

await check("Sprache lässt sich in den Einstellungen umstellen", async () => {
  const other = language() === "de" ? "en" : "de";
  await options.selectOption("#language", other);
  await options.getByRole("button", { name: t("options.save") }).click();
  const heading = inOtherLanguage(() => t("appName"));
  await options.locator("h1").getByText(heading, { exact: true }).waitFor(T);
  await options.getByText(inOtherLanguage(() => t("options.saved", { host: `localhost:${server.port}` }))).waitFor(T);
  await page.reload();
  await ui(page, "AAAA1").getByRole("button", { name: inOtherLanguage(() => t("transcribe")) }).waitFor(T);
  await setSettings();
  await page.reload();
  await ui(page, "AAAA1").getByRole("button", { name: t("transcribe") }).waitFor(T);
});

await context.close();
server.stop(true);
localServer.stop(true);
await rm(work, { recursive: true, force: true });

console.log(failures ? `\n${failures} Prüfung(en) fehlgeschlagen` : "\nAlle Prüfungen bestanden");
process.exit(failures ? 1 : 0);
