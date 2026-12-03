/**
 * Service worker: the only context that reads the API key and talks to the
 * transcription service. Content scripts send audio here; the worker checks
 * configuration, host permission and size, dedupes concurrent requests and
 * uploads.
 */
import { assertWithinSizeLimit, base64ToBytes } from "../shared/audio";
import { TranscriptionError, toErrorInfo } from "../shared/errors";
import { t } from "../shared/i18n";
import type {
  BackgroundRequest,
  Envelope,
  SummarizeRequest,
  TranscribeRequest,
  UploadConfig,
} from "../shared/messages";
import {
  type Settings,
  apiHost,
  hostPermissionPattern,
  isConfigured,
  isSummaryConfigured,
  loadSettings,
} from "../shared/settings";
import { summarize } from "../shared/summarize";
import { transcribe } from "../shared/whisper";

const WHATSAPP_ORIGIN = "https://web.whatsapp.com/";

// Defence in depth: hide even the non-secret settings from content scripts where
// Chrome supports it. Must never throw here, or no listener below gets registered.
try {
  const local = chrome.storage.local as Partial<chrome.storage.StorageArea>;
  void local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" })?.catch(() => undefined);
} catch {
  // Not supported for storage.local in this Chrome version.
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== "install") return;
  const settings = await loadSettings();
  if (!isConfigured(settings)) await chrome.runtime.openOptionsPage();
});

/** In-flight requests keyed by sender scope + request key: one request per message and step. */
const inFlight = new Map<string, Promise<string>>();
let keepAliveTimer: ReturnType<typeof setInterval> | undefined;

function updateKeepAlive(): void {
  // Extension API calls reset the worker's idle timer while a long upload runs.
  if (inFlight.size > 0 && keepAliveTimer === undefined) {
    keepAliveTimer = setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000);
  } else if (inFlight.size === 0 && keepAliveTimer !== undefined) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = undefined;
  }
}

chrome.runtime.onMessage.addListener((message: BackgroundRequest, sender, sendResponse) => {
  handle(message, sender).then(
    (value) => sendResponse({ ok: true, value } satisfies Envelope<unknown>),
    (error: unknown) => sendResponse({ ok: false, error: toErrorInfo(error) } satisfies Envelope<unknown>),
  );
  return true;
});

async function handle(message: BackgroundRequest, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const scope = senderScope(sender);
  if (!scope) throw new TranscriptionError({ code: "UNKNOWN", detail: t("detail.invalidSender") });

  switch (message.type) {
    case "preflight":
      return preflight(await loadSettings());
    case "transcribe":
      return { text: await deduped(`${scope}|${message.requestKey}`, () => runTranscription(message)) };
    case "summarize":
      return { summary: await deduped(`${scope}|${message.requestKey}|summary`, () => runSummary(message)) };
    case "openOptions":
      if (message.section) {
        await chrome.tabs.create({ url: chrome.runtime.getURL(`options.html#${message.section}`) });
      } else {
        await chrome.runtime.openOptionsPage();
      }
      return null;
    case "openManualFallback":
      await chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?view=tab") });
      return null;
    default:
      throw new TranscriptionError({ code: "UNKNOWN", detail: t("detail.unknownMessage") });
  }
}

/** Only our own content script on WhatsApp Web and our own extension pages may call in. */
function senderScope(sender: chrome.runtime.MessageSender): string | null {
  if (sender.id !== chrome.runtime.id) return null;
  if (sender.tab?.id !== undefined && sender.url?.startsWith(WHATSAPP_ORIGIN)) {
    return `tab:${sender.tab.id}`;
  }
  if (sender.url?.startsWith(chrome.runtime.getURL(""))) return "extension";
  return null;
}

async function preflight(settings: Settings): Promise<UploadConfig> {
  if (!isConfigured(settings)) throw new TranscriptionError({ code: "NOT_CONFIGURED" });
  const granted = await chrome.permissions.contains({
    origins: [hostPermissionPattern(settings.baseUrl)],
  });
  if (!granted) {
    throw new TranscriptionError({ code: "PERMISSION_MISSING", detail: apiHost(settings.baseUrl) });
  }
  return {
    uploadFormat: settings.uploadFormat,
    maxFileSizeBytes: settings.maxFileSizeMb * 1024 * 1024,
    apiHost: apiHost(settings.baseUrl),
  };
}

/** Joins a running request with the same key instead of sending it twice. */
function deduped(key: string, run: () => Promise<string>): Promise<string> {
  const running = inFlight.get(key);
  if (running) return running;

  const job = run().finally(() => {
    inFlight.delete(key);
    updateKeepAlive();
  });
  inFlight.set(key, job);
  updateKeepAlive();
  return job;
}

async function runTranscription(request: TranscribeRequest): Promise<string> {
  const settings = await loadSettings();
  const config = await preflight(settings);
  const bytes = base64ToBytes(request.audioBase64);
  assertWithinSizeLimit(bytes.byteLength, config.maxFileSizeBytes);

  const startedAt = Date.now();
  const text = await transcribe({
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.model,
    audio: new Blob([bytes], { type: request.mimeType }),
    filename: request.filename,
    timeoutMs: settings.timeoutSec * 1000,
    isConvertedWav: request.isConvertedWav,
  });
  // Log metadata only, never audio or transcript content.
  console.info(
    `[WVT] transcribed ${bytes.byteLength} bytes (${request.mimeType}) in ${Date.now() - startedAt} ms`,
  );
  return text;
}

async function runSummary(request: SummarizeRequest): Promise<string> {
  const settings = await loadSettings();
  await preflight(settings);
  if (!isSummaryConfigured(settings)) throw new TranscriptionError({ code: "SUMMARY_NOT_CONFIGURED" });

  const startedAt = Date.now();
  const summary = await summarize({
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.summaryModel,
    transcript: request.transcript,
    timeoutMs: settings.timeoutSec * 1000,
  });
  // Log metadata only, never transcript or summary content.
  console.info(`[WVT] summarized ${request.transcript.length} chars in ${Date.now() - startedAt} ms`);
  return summary;
}
