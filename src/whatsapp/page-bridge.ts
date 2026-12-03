/**
 * Runs in WhatsApp Web's MAIN world (manifest `world: "MAIN"`). It looks up a
 * message by the row's `data-id` in WhatsApp's own message store and returns the
 * decrypted audio bytes, so nothing is played back and the bytes belong to
 * exactly the requested message.
 *
 * WhatsApp's internal module names change occasionally. All of them are
 * listed in WA_MODULES; strategies are tried in order and failures logged.
 * Field and module names follow the open-source projects wa-js and
 * whatsapp-web.js.
 */
import { t } from "../shared/i18n";
import { findPlayedAudio, findRowByMessageId } from "./dom";
import {
  BRIDGE_CHANNEL,
  type BridgeFailureReason,
  type BridgeRequest,
  type BridgeResponse,
  type ClassifyEntry,
  type FetchAudioResult,
  isBridgeMessage,
} from "./protocol";

const WA_MODULES = {
  collections: "WAWebCollections",
  msgCollection: "WAWebMsgCollection",
  chatCollection: "WAWebChatCollection",
  msgKey: "WAWebMsgKey",
  downloadManager: "WAWebDownloadManager",
} as const;

const VOICE_TYPES = new Set(["ptt", "audio"]);

// WhatsApp internals are untyped; keep `any` confined to this file.
// biome-ignore lint/suspicious/noExplicitAny: external untyped runtime objects
type Loose = any;

class BridgeFailure extends Error {
  constructor(
    readonly reason: BridgeFailureReason,
    readonly detail?: string,
  ) {
    super(`${reason}${detail ? `: ${detail}` : ""}`);
  }
}

/**
 * `require` returns the module's exports directly; `importNamespace` wraps some
 * of them in `{ default }` (observed on WhatsApp Web, Dec 2026), so it is only
 * the fallback.
 */
function requireModule(moduleId: string): Loose {
  const w = window as Loose;
  for (const loader of [w.require, w.importNamespace]) {
    if (typeof loader !== "function") continue;
    try {
      const mod = loader(moduleId);
      if (mod) return mod;
    } catch {
      // Module unknown or not loaded yet: try the next loader.
    }
  }
  return null;
}

function msgStore(): Loose {
  return (
    requireModule(WA_MODULES.collections)?.Msg ??
    requireModule(WA_MODULES.msgCollection)?.MsgCollection ??
    null
  );
}

function chatStore(): Loose {
  return (
    requireModule(WA_MODULES.collections)?.Chat ??
    requireModule(WA_MODULES.chatCollection)?.ChatCollection ??
    null
  );
}

function parseMsgKey(messageId: string): Loose {
  const mod = requireModule(WA_MODULES.msgKey);
  const MsgKey = typeof mod?.fromString === "function" ? mod : mod?.default;
  try {
    return typeof MsgKey?.fromString === "function" ? MsgKey.fromString(messageId) : null;
  } catch {
    return null;
  }
}

function serializedId(msg: Loose): string | undefined {
  const id = msg?.id;
  if (!id) return undefined;
  if (typeof id._serialized === "string") return id._serialized;
  return typeof id.toString === "function" ? String(id.toString()) : undefined;
}

function modelsOf(collection: Loose): Loose[] {
  if (!collection) return [];
  const models = collection.getModelsArray?.() ?? collection._models ?? collection.models;
  return Array.isArray(models) ? models : [];
}

function activeChat(): Loose {
  const chats = chatStore();
  try {
    return chats?.getActive?.() ?? modelsOf(chats).find((chat) => chat?.active) ?? null;
  } catch {
    return null;
  }
}

function sameChat(msg: Loose, chat: Loose): boolean {
  const remote = msg?.id?.remote;
  const chatId = chat?.id;
  return remote != null && chatId != null && String(remote._serialized ?? remote) === String(chatId._serialized ?? chatId);
}

const LEGACY_ID = /^(true|false)_/;

/**
 * Resolves a row's `data-id` to message models. Older WhatsApp Web versions put
 * the serialized key (`false_<chat>_<id>`) there, current ones only the bare
 * message id. Bare ids are matched in the open chat first, so a result always
 * belongs to the conversation the user is looking at.
 * Throws if WhatsApp's internals are missing.
 */
function findMessages(dataId: string): Loose[] {
  const store = msgStore();
  if (!store || typeof store.get !== "function") {
    throw new BridgeFailure("unavailable", t("detail.storeMissing"));
  }

  if (LEGACY_ID.test(dataId)) {
    const key = parseMsgKey(dataId);
    let msg = (key && store.get(key)) || store.get(dataId);
    if (!msg && key?.remote) msg = chatStore()?.get?.(key.remote)?.msgs?.get?.(key) ?? null;
    return msg ? [msg] : [];
  }

  const matches = (msg: Loose): boolean => msg?.id?.id === dataId || serializedId(msg) === dataId;
  const chat = activeChat();
  const inChat = modelsOf(chat?.msgs).filter(matches);
  if (inChat.length > 0) return inChat;
  const all = modelsOf(store).filter(matches);
  return chat && all.length > 1 ? all.filter((msg) => sameChat(msg, chat)) : all;
}

function classify(messageIds: string[]): Record<string, ClassifyEntry> {
  const result: Record<string, ClassifyEntry> = {};
  for (const id of messageIds) {
    try {
      const found = findMessages(id);
      const msg = found.length === 1 ? found[0] : null;
      result[id] = msg
        ? { kind: VOICE_TYPES.has(msg.type) ? "voice" : "other", outgoing: msg.id?.fromMe === true }
        : { kind: "unknown" };
    } catch {
      result[id] = { kind: "unknown" };
    }
  }
  return result;
}

async function toArrayBuffer(value: unknown): Promise<ArrayBuffer | null> {
  if (!value) return null;
  if (value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) {
    const view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return view.slice().buffer;
  }
  if (value instanceof Blob) return value.arrayBuffer();
  return null;
}

type Strategy = { name: string; run: (msg: Loose, messageId: string) => Promise<ArrayBuffer | null> };

/** WhatsApp stores the decrypted media in different shapes depending on version. */
async function decryptedFromMediaData(mediaData: Loose): Promise<ArrayBuffer | null> {
  if (!mediaData) return null;
  const blob = mediaData.mediaBlob;
  if (blob instanceof Blob) return blob.arrayBuffer();
  if (typeof blob?.forceToBlob === "function") return toArrayBuffer(await blob.forceToBlob());
  if (blob?.blob instanceof Blob) return blob.blob.arrayBuffer();
  // Object URLs of the decrypted file (same origin, created by WhatsApp itself).
  for (const key of ["renderableUrl", "audioUrl", "url"]) {
    const url = mediaData[key];
    if (typeof url === "string" && url.startsWith("blob:")) {
      const response = await fetch(url);
      if (response.ok) return response.arrayBuffer();
    }
  }
  return null;
}

/** Audio WhatsApp already decrypted (e.g. after the message was played). */
const cachedBlob: Strategy = {
  name: "cached-media-blob",
  run: async (msg) => decryptedFromMediaData(msg.mediaData),
};

function mediaMimeType(msg: Loose): string {
  return msg.mimetype || msg.mediaData?.mimetype || "audio/ogg; codecs=opus";
}

/** Download and decrypt the media directly; does not touch the UI. */
const downloadManager: Strategy = {
  name: "download-manager",
  run: async (msg) => {
    const manager = requireModule(WA_MODULES.downloadManager)?.downloadManager;
    if (typeof manager?.downloadAndMaybeDecrypt !== "function" || !msg.directPath || !msg.mediaKey) {
      return null;
    }
    const noopQpl = { addAnnotations: () => noopQpl, addPoint: () => noopQpl };
    const data = await manager.downloadAndMaybeDecrypt({
      directPath: msg.directPath,
      encFilehash: msg.encFilehash,
      filehash: msg.filehash,
      mediaKey: msg.mediaKey,
      mediaKeyTimestamp: msg.mediaKeyTimestamp,
      type: msg.type,
      // Newer WhatsApp versions validate the mimetype against the media type and
      // otherwise assume application/octet-stream ("Unexpected mimetype … for media type ptt").
      mimetype: mediaMimeType(msg),
      signal: new AbortController().signal,
      downloadQpl: noopQpl,
    });
    return toArrayBuffer(data);
  },
};

const MODEL_DOWNLOAD_WAIT_MS = 15_000;

/**
 * Ask the message model to download itself (what WhatsApp does when the user
 * presses play, minus the playback), then wait until the decrypted file is there.
 */
const modelDownload: Strategy = {
  name: "model-download",
  run: async (msg) => {
    if (typeof msg.downloadMedia !== "function") return null;
    await msg.downloadMedia({ downloadEvenIfExpensive: true, rmrReason: 1, isUserInitiated: true });
    const deadline = Date.now() + MODEL_DOWNLOAD_WAIT_MS;
    while (Date.now() < deadline) {
      const buffer = await decryptedFromMediaData(msg.mediaData);
      if (buffer && buffer.byteLength > 0) return buffer;
      const stage = String(msg.mediaData?.mediaStage ?? "");
      if (/ERROR|EXPIRED|NEED_POKE/i.test(stage)) throw new Error(`mediaStage ${stage}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return null;
  },
};

/** Last resort: the blob URL of an <audio> element inside this message's row. */
const playedAudioElement: Strategy = {
  name: "dom-audio-element",
  run: async (_msg, messageId) => {
    const row = findRowByMessageId(messageId);
    const audio = row ? findPlayedAudio(row) : null;
    if (!audio?.src) return null;
    const response = await fetch(audio.src);
    return response.ok ? response.arrayBuffer() : null;
  },
};

const STRATEGIES: Strategy[] = [cachedBlob, downloadManager, modelDownload];

async function fetchAudio(messageId: string): Promise<FetchAudioResult> {
  let msg: Loose = null;
  let lookupError: BridgeFailure | null = null;
  try {
    const found = findMessages(messageId);
    if (found.length > 1) {
      throw new BridgeFailure("ambiguous", t("detail.duplicateIds", { count: found.length }));
    }
    msg = found[0] ?? null;
  } catch (error) {
    if (error instanceof BridgeFailure && error.reason === "ambiguous") throw error;
    lookupError = error instanceof BridgeFailure ? error : new BridgeFailure("unavailable", String(error));
  }

  if (msg) {
    if (!VOICE_TYPES.has(msg.type)) throw new BridgeFailure("not_voice");
    const mimeType = mediaMimeType(msg);
    const failures: string[] = [];
    for (const strategy of [...STRATEGIES, playedAudioElement]) {
      try {
        const buffer = await strategy.run(msg, messageId);
        if (buffer && buffer.byteLength > 0) return { buffer, mimeType, strategy: strategy.name };
        failures.push(`${strategy.name}: ${t("detail.strategyUnavailable")}`);
      } catch (error) {
        failures.push(`${strategy.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    console.warn("[WVT] audio retrieval failed", failures);
    throw new BridgeFailure("download_failed", failures.join("; "));
  }

  // Internals unavailable or message not loaded: only the row's own audio element is unambiguous.
  const buffer = await playedAudioElement.run(null, messageId).catch(() => null);
  if (buffer && buffer.byteLength > 0) {
    return { buffer, mimeType: "audio/ogg", strategy: playedAudioElement.name };
  }
  throw lookupError ?? new BridgeFailure("not_found");
}

function respond(response: BridgeResponse, transfer: Transferable[] = []): void {
  window.postMessage(response, window.location.origin, transfer);
}

window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window || !isBridgeMessage(event.data, "request")) return;
  const request = event.data as BridgeRequest;
  const base = { channel: BRIDGE_CHANNEL, direction: "response", id: request.id } as const;

  const work =
    request.kind === "classify"
      ? Promise.resolve(classify(request.messageIds.filter((id) => typeof id === "string")))
      : fetchAudio(String(request.messageId));

  work.then(
    (result) => {
      const transfer =
        request.kind === "fetchAudio" ? [(result as FetchAudioResult).buffer] : [];
      respond({ ...base, ok: true, result }, transfer);
    },
    (error: unknown) => {
      const failure =
        error instanceof BridgeFailure ? error : new BridgeFailure("download_failed", String(error));
      respond({ ...base, ok: false, error: { reason: failure.reason, detail: failure.detail } });
    },
  );
});
