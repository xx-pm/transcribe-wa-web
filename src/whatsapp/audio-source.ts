/**
 * Content-script facade for WhatsApp audio access. The rest of the extension
 * only uses this interface; how audio is obtained stays inside src/whatsapp/.
 */
import { TranscriptionError } from "../shared/errors";
import {
  BRIDGE_CHANNEL,
  type BridgeFailureReason,
  type BridgeRequest,
  type BridgeResponse,
  type ClassifyEntry,
  type FetchAudioResult,
  isBridgeMessage,
} from "./protocol";

export interface VoiceAudio {
  data: ArrayBuffer;
  mimeType: string;
  strategy: string;
}

export interface WhatsAppAudioSource {
  /** Asks WhatsApp's message store which ids are voice/audio messages. */
  classify(messageIds: string[]): Promise<Record<string, ClassifyEntry>>;
  /** Decrypted audio of exactly this message; throws AUDIO_UNAVAILABLE otherwise. */
  fetchAudio(messageId: string): Promise<VoiceAudio>;
}

const CLASSIFY_TIMEOUT_MS = 3_000;
const FETCH_TIMEOUT_MS = 60_000;

const FAILURE_TEXT: Record<BridgeFailureReason | "timeout", string> = {
  unavailable: "WhatsApp-interne Schnittstelle nicht gefunden (WhatsApp Web wurde evtl. aktualisiert).",
  not_found: "Nachricht ist in WhatsApp Web nicht geladen.",
  ambiguous: "Nachricht ließ sich nicht eindeutig zuordnen.",
  not_voice: "Die Nachricht enthält keine Audiodatei.",
  download_failed: "Download der Audiodatei fehlgeschlagen.",
  timeout: "Zeitüberschreitung beim Abruf aus WhatsApp Web.",
};

type BridgeRequestBody = BridgeRequest extends infer R
  ? R extends BridgeRequest
    ? Omit<R, "channel" | "direction" | "id">
    : never
  : never;

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: { reason: BridgeFailureReason | "timeout"; detail?: string }) => void;
  timer: ReturnType<typeof setTimeout>;
};

export function createWhatsAppAudioSource(win: Window = window): WhatsAppAudioSource {
  const pending = new Map<string, Pending>();

  win.addEventListener("message", (event: MessageEvent) => {
    if (event.source !== win || !isBridgeMessage(event.data, "response")) return;
    const response = event.data as BridgeResponse;
    const entry = pending.get(response.id);
    if (!entry) return;
    pending.delete(response.id);
    clearTimeout(entry.timer);
    if (response.ok) entry.resolve(response.result);
    else entry.reject(response.error);
  });

  function call<T>(request: BridgeRequestBody, timeoutMs: number): Promise<T> {
    const id = crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject({ reason: "timeout" });
      }, timeoutMs);
      pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      win.postMessage({ ...request, channel: BRIDGE_CHANNEL, direction: "request", id }, win.location.origin);
    });
  }

  return {
    async classify(messageIds) {
      if (messageIds.length === 0) return {};
      try {
        return await call<Record<string, ClassifyEntry>>({ kind: "classify", messageIds }, CLASSIFY_TIMEOUT_MS);
      } catch {
        return Object.fromEntries(messageIds.map((id) => [id, { kind: "unknown" as const }]));
      }
    },

    async fetchAudio(messageId) {
      try {
        const result = await call<FetchAudioResult>({ kind: "fetchAudio", messageId }, FETCH_TIMEOUT_MS);
        if (!(result.buffer instanceof ArrayBuffer) || result.buffer.byteLength === 0) {
          throw { reason: "download_failed", detail: "Leere Audiodatei" };
        }
        // Size and strategy only: message ids contain phone numbers.
        console.info(`[WVT] audio retrieved via ${result.strategy} (${result.buffer.byteLength} bytes)`);
        return { data: result.buffer, mimeType: result.mimeType, strategy: result.strategy };
      } catch (error) {
        const failure = error as { reason?: BridgeFailureReason | "timeout"; detail?: string };
        const reason = failure.reason ?? "download_failed";
        console.warn("[WVT] audio retrieval failed", reason, failure.detail ?? "");
        throw new TranscriptionError({
          code: "AUDIO_UNAVAILABLE",
          detail: [FAILURE_TEXT[reason], failure.detail].filter(Boolean).join(" "),
        });
      }
    },
  };
}
