/**
 * chrome.runtime message protocol between content script / extension pages and
 * the service worker. Messages are JSON-serialised, so audio travels as base64.
 */
import { type ErrorInfo, TranscriptionError, toErrorInfo } from "./errors";
import type { Language } from "./i18n";
import type { UploadFormat } from "./settings";

export interface UploadConfig {
  uploadFormat: UploadFormat;
  maxFileSizeBytes: number;
  apiHost: string;
}

export interface TranscribeRequest {
  type: "transcribe";
  /** Dedupe key; the service worker scopes it per sender (tab or extension page). */
  requestKey: string;
  audioBase64: string;
  mimeType: string;
  filename: string;
  isConvertedWav: boolean;
}

export interface SummarizeRequest {
  type: "summarize";
  /** Dedupe key, as for transcribe. */
  requestKey: string;
  transcript: string;
}

export type BackgroundRequest =
  | { type: "preflight" }
  | { type: "uiLanguage" }
  | TranscribeRequest
  | SummarizeRequest
  | { type: "openOptions"; section?: "permission" }
  | { type: "openManualFallback" };

export interface BackgroundResponseMap {
  preflight: UploadConfig;
  uiLanguage: Language;
  transcribe: { text: string };
  summarize: { summary: string };
  openOptions: null;
  openManualFallback: null;
}

export type Envelope<T> = { ok: true; value: T } | { ok: false; error: ErrorInfo };

export async function callBackground<R extends BackgroundRequest>(
  request: R,
): Promise<BackgroundResponseMap[R["type"]]> {
  // After an extension update the old content script loses its runtime connection.
  if (!globalThis.chrome?.runtime?.id) throw new TranscriptionError({ code: "EXTENSION_RELOADED" });
  let envelope: Envelope<BackgroundResponseMap[R["type"]]> | undefined;
  try {
    envelope = await chrome.runtime.sendMessage(request);
  } catch (error) {
    throw new TranscriptionError(toErrorInfo(error));
  }
  if (!envelope) throw new TranscriptionError({ code: "EXTENSION_RELOADED" });
  if (!envelope.ok) throw new TranscriptionError(envelope.error);
  return envelope.value;
}
