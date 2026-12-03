/**
 * window.postMessage protocol between the content script (isolated world) and
 * the page bridge (MAIN world, where WhatsApp's own modules live).
 */

export const BRIDGE_CHANNEL = "wvt-whatsapp-bridge-v1";

export type Classification = "voice" | "other" | "unknown";

export interface ClassifyEntry {
  kind: Classification;
  /** Sent by the user (message model `id.fromMe`); used to align the UI. */
  outgoing?: boolean;
}

export type BridgeRequest =
  | { channel: typeof BRIDGE_CHANNEL; direction: "request"; id: string; kind: "classify"; messageIds: string[] }
  | { channel: typeof BRIDGE_CHANNEL; direction: "request"; id: string; kind: "fetchAudio"; messageId: string };

export type BridgeFailureReason =
  | "unavailable" // WhatsApp internals not found (e.g. after a WhatsApp Web update)
  | "not_found" // no message with this id is loaded
  | "ambiguous" // lookup returned a different message than requested
  | "not_voice" // message has no audio
  | "download_failed"; // every retrieval strategy failed

export interface FetchAudioResult {
  buffer: ArrayBuffer;
  mimeType: string;
  /** Which retrieval strategy succeeded; for diagnostics only. */
  strategy: string;
}

export type BridgeResponse =
  | { channel: typeof BRIDGE_CHANNEL; direction: "response"; id: string; ok: true; result: unknown }
  | {
      channel: typeof BRIDGE_CHANNEL;
      direction: "response";
      id: string;
      ok: false;
      error: { reason: BridgeFailureReason; detail?: string };
    };

export function isBridgeMessage(data: unknown, direction: "request" | "response"): boolean {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { channel?: unknown }).channel === BRIDGE_CHANNEL &&
    (data as { direction?: unknown }).direction === direction &&
    typeof (data as { id?: unknown }).id === "string"
  );
}
