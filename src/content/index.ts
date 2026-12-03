/**
 * Content script on web.whatsapp.com: finds voice messages, mounts the
 * transcription UI and wires it to the controller and the service worker.
 */
import { bytesToBase64, convertToWav } from "../shared/audio";
import type { ErrorAction } from "../shared/errors";
import { setLanguage } from "../shared/i18n";
import { callBackground } from "../shared/messages";
import { createWhatsAppAudioSource } from "../whatsapp/audio-source";
import {
  findMessageRows,
  getMessageId,
  isDarkTheme,
  looksLikeVoiceMessage,
  measureBubbleInsets,
  mountTarget,
} from "../whatsapp/dom";
import type { ClassifyEntry } from "../whatsapp/protocol";
import { TranscriptionController } from "./controller";
import { TranscriptView } from "./ui";

const SCAN_DELAY_MS = 150;
/** Ids the bridge could not classify are asked again after this delay. */
const UNKNOWN_RETRY_MS = 5_000;

const audioSource = createWhatsAppAudioSource();

const controller = new TranscriptionController({
  preflight: () => callBackground({ type: "preflight" }),
  fetchAudio: (messageId) => audioSource.fetchAudio(messageId),
  convertToWav,
  upload: async (request) => {
    const bytes = new Uint8Array(await request.audio.arrayBuffer());
    const { text } = await callBackground({
      type: "transcribe",
      requestKey: request.requestKey,
      audioBase64: bytesToBase64(bytes),
      mimeType: request.mimeType,
      filename: request.filename,
      isConvertedWav: request.isConvertedWav,
    });
    return text;
  },
  summarize: async (requestKey, transcript) => {
    const { summary } = await callBackground({ type: "summarize", requestKey, transcript });
    return summary;
  },
});

const views = new Set<TranscriptView>();
const classification = new Map<string, { value: ClassifyEntry; at: number }>();
const classifying = new Set<string>();

function handleAction(messageId: string, action: ErrorAction, error: { code: string }): void {
  // A retry repeats what was asked for: transcription only, or with summary.
  const state = controller.get(messageId);
  const summarize = state?.status === "error" && state.summarize;
  switch (action) {
    case "retry":
      controller.start(messageId, { summarize });
      break;
    case "retry-as-wav":
      controller.start(messageId, { forceWav: true, summarize });
      break;
    case "open-settings":
      void callBackground({
        type: "openOptions",
        section: error.code === "PERMISSION_MISSING" ? "permission" : undefined,
      }).catch(() => undefined);
      break;
    case "manual-fallback":
      void callBackground({ type: "openManualFallback" }).catch(() => undefined);
      break;
    case "reload-page":
      location.reload();
      break;
    case "none":
      break;
  }
}

const callbacks = {
  onTranscribe: (messageId: string, options: { forceWav?: boolean; summarize?: boolean }) =>
    controller.start(messageId, options),
  onAction: handleAction,
};

controller.subscribe((messageId) => {
  for (const view of views) {
    if (view.messageId === messageId && view.isConnected) view.render(controller.get(messageId));
  }
});

function isVoice(row: HTMLElement, messageId: string): boolean | "pending" {
  const known = classification.get(messageId);
  if (known?.value.kind === "voice") return true;
  if (known?.value.kind === "other") return false;
  // Bridge unavailable or not asked yet: fall back to DOM hints.
  if (!known || Date.now() - known.at > UNKNOWN_RETRY_MS) classifyLater(messageId);
  return looksLikeVoiceMessage(row) ? true : "pending";
}

let classifyQueue: string[] = [];
function classifyLater(messageId: string): void {
  if (classifying.has(messageId)) return;
  classifying.add(messageId);
  classifyQueue.push(messageId);
  if (classifyQueue.length === 1) {
    queueMicrotask(async () => {
      const batch = classifyQueue;
      classifyQueue = [];
      const result = await audioSource.classify(batch);
      const kinds = batch.map((id) => result[id]?.kind ?? "unknown");
      // Counts only; ids would contain personal data.
      console.info(
        `[WVT] ${batch.length} messages checked: ${kinds.filter((k) => k === "voice").length} voice, ${kinds.filter((k) => k === "unknown").length} not in the message store`,
      );
      const now = Date.now();
      for (const id of batch) {
        classifying.delete(id);
        classification.set(id, { value: result[id] ?? { kind: "unknown" }, at: now });
      }
      scheduleScan();
    });
  }
}

function scan(): void {
  const dark = isDarkTheme();
  for (const view of views) if (!view.isConnected) views.delete(view);

  for (const row of findMessageRows()) {
    const messageId = getMessageId(row);
    if (!messageId) continue;
    const target = mountTarget(row);
    const outgoing = classification.get(messageId)?.value.outgoing;
    if (outgoing !== undefined) target.outgoing = outgoing;
    const existingHost = TranscriptView.findIn(target.parent);
    const existing = existingHost ? findView(existingHost) : undefined;

    // WhatsApp may reuse a row element for a different message: drop stale UI.
    if (existingHost && (!existing || existing.messageId !== messageId)) {
      existingHost.remove();
      if (existing) views.delete(existing);
    }

    const voice = isVoice(row, messageId);
    if (voice === true) {
      let view = existing?.messageId === messageId ? existing : undefined;
      if (!view) {
        view = new TranscriptView(messageId, callbacks);
        view.attach(target);
        views.add(view);
      }
      view.setOutgoing(target.outgoing);
      view.setTheme(dark);
      view.render(controller.get(messageId));
      alignWithBubble(view, target.parent);
    } else if (voice === false && existing) {
      existing.detach();
      views.delete(existing);
    }
  }
}

/** Re-measures only when the row width changed, to keep scans cheap. */
function alignWithBubble(view: TranscriptView, container: HTMLElement): void {
  const width = Math.round(container.getBoundingClientRect().width);
  if (width === 0 || width === view.measuredWidth) return;
  const insets = measureBubbleInsets(container, view.host);
  if (insets) view.setInsets(insets, width);
}

function findView(host: HTMLElement): TranscriptView | undefined {
  for (const view of views) if (view.host === host) return view;
  return undefined;
}

let scanTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleScan(): void {
  if (scanTimer !== undefined) return;
  scanTimer = setTimeout(() => {
    scanTimer = undefined;
    scan();
  }, SCAN_DELAY_MS);
}

async function start(): Promise<void> {
  // The language chosen in the settings; storage may be closed to content scripts, so ask the worker.
  try {
    setLanguage(await callBackground({ type: "uiLanguage" }));
  } catch {
    // Keep the browser language.
  }
  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", scheduleScan);
  scheduleScan();
}

void start();
