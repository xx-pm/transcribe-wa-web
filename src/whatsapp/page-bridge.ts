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
import { decryptMedia, mediaUrl } from "./media-crypto";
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

/**
 * A strategy that cannot run says why, so `[WVT] audio retrieval failed` names
 * the missing piece after a WhatsApp update. Reasons hold module and field
 * names only, never message content or ids.
 */
class Unavailable extends Error {}

/** Type and size of a value for failure reasons; never its content. */
function describeValue(value: Loose): string {
  if (value == null) return String(value);
  if (value instanceof Blob) return `Blob(${value.size})`;
  // A detached buffer (transferred to a worker) also reports 0 bytes.
  if (value instanceof ArrayBuffer) return `ArrayBuffer(${value.byteLength}${(value as Loose).detached ? ", detached" : ""})`;
  if (ArrayBuffer.isView(value)) return `${value.constructor.name}(${value.byteLength})`;
  return typeof value === "object" ? (value.constructor?.name ?? "object") : typeof value;
}

/** Method names along the prototype chain, for opaque holders whose API changes between versions. */
function methodNames(obj: Loose): string[] {
  const names = new Set<string>();
  for (let proto = obj; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === "constructor") continue;
      const descriptor = Object.getOwnPropertyDescriptor(proto, name);
      if (typeof descriptor?.value === "function") names.add(name);
    }
  }
  return [...names];
}

const READER_METHOD = /blob|buffer|bytes|data/i;
const DESTRUCTIVE_METHOD = /release|revoke|free|delete|dispose|clear|set|write|destroy|close/i;

/**
 * Decrypted bytes from WhatsApp's opaque media holder ("OpaqueData"). Known
 * shapes first; then plain Blob/ArrayBuffer fields, then read-only looking
 * zero-argument methods such as forceToBlob or getBlob.
 */
async function bytesFromOpaque(holder: Loose): Promise<ArrayBuffer | null> {
  if (!holder) return null;
  const direct = await toArrayBuffer(holder);
  if (direct) return direct;
  if (typeof holder.forceToBlob === "function") return toArrayBuffer(await holder.forceToBlob());
  for (const key of Object.keys(holder)) {
    const value = holder[key];
    if (value instanceof Blob || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
      const buffer = await toArrayBuffer(value);
      if (buffer && buffer.byteLength > 0) return buffer;
    }
  }
  for (const name of methodNames(holder)) {
    if (!READER_METHOD.test(name) || DESTRUCTIVE_METHOD.test(name) || holder[name].length > 0) continue;
    try {
      const buffer = await toArrayBuffer(await holder[name]());
      if (buffer && buffer.byteLength > 0) return buffer;
    } catch {
      // Not a reader after all; try the next one.
    }
  }
  return null;
}

/** WhatsApp stores the decrypted media in different shapes depending on version. */
async function decryptedFromMediaData(mediaData: Loose): Promise<ArrayBuffer | null> {
  if (!mediaData) return null;
  const blob = mediaData.mediaBlob;
  const fromBlob = await bytesFromOpaque(blob);
  if (fromBlob && fromBlob.byteLength > 0) return fromBlob;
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

/** Newer versions keep media state on `mediaObject`, older ones on `mediaData`. */
function mediaHolders(msg: Loose): Loose[] {
  return [msg.mediaData, msg.mediaObject, msg.mediaObject?.mediaData].filter(Boolean);
}

/** Audio WhatsApp already decrypted (e.g. after the message was played). */
const cachedBlob: Strategy = {
  name: "cached-media-blob",
  run: async (msg) => {
    const holders = mediaHolders(msg);
    if (holders.length === 0) throw new Unavailable("no mediaData/mediaObject");
    for (const holder of holders) {
      const buffer = await decryptedFromMediaData(holder);
      if (buffer && buffer.byteLength > 0) return buffer;
    }
    const blob = msg.mediaData?.mediaBlob ?? msg.mediaObject?.mediaBlob;
    throw new Unavailable(
      `no bytes (mediaStage ${mediaStage(msg) || "?"}, mediaBlob ${describeValue(blob)} [${blob ? methodNames(blob).slice(0, 12).join(" ") : ""}])`,
    );
  },
};

function mediaStage(msg: Loose): string {
  for (const holder of mediaHolders(msg)) if (holder.mediaStage) return String(holder.mediaStage);
  return "";
}

function mediaMimeType(msg: Loose): string {
  return msg.mimetype || msg.mediaData?.mimetype || msg.mediaObject?.mimetype || "audio/ogg; codecs=opus";
}

/** First value of `field` on the message or its media holders. */
function mediaField(msg: Loose, field: string): Loose {
  for (const source of [msg, ...mediaHolders(msg)]) {
    const value = source?.[field];
    if (value != null && value !== "") return value;
  }
  return undefined;
}

/** The download manager has been exported as a named object, a default export and the module itself. */
function findDownloadManager(): Loose {
  const mod = requireModule(WA_MODULES.downloadManager);
  if (!mod) throw new Unavailable(`module ${WA_MODULES.downloadManager} missing`);
  const candidates = [mod.downloadManager, mod.default?.downloadManager, mod.DownloadManager, mod.default, mod];
  const manager = candidates.find((c) => typeof c?.downloadAndMaybeDecrypt === "function");
  if (!manager) throw new Unavailable(`no downloadAndMaybeDecrypt (exports: ${Object.keys(mod).slice(0, 8).join(", ")})`);
  return manager;
}

/** Download and decrypt the media directly; does not touch the UI. */
const downloadManager: Strategy = {
  name: "download-manager",
  run: async (msg) => {
    const manager = findDownloadManager();
    const directPath = mediaField(msg, "directPath");
    const mediaKey = mediaField(msg, "mediaKey");
    const missing = [!directPath && "directPath", !mediaKey && "mediaKey"].filter(Boolean);
    if (missing.length > 0) throw new Unavailable(`message has no ${missing.join("/")}`);
    const noopQpl = { addAnnotations: () => noopQpl, addPoint: () => noopQpl };
    const data = await manager.downloadAndMaybeDecrypt({
      directPath,
      encFilehash: mediaField(msg, "encFilehash"),
      filehash: mediaField(msg, "filehash"),
      mediaKey,
      mediaKeyTimestamp: mediaField(msg, "mediaKeyTimestamp"),
      type: msg.type,
      // Newer WhatsApp versions validate the mimetype against the media type and
      // otherwise assume application/octet-stream ("Unexpected mimetype … for media type ptt").
      mimetype: mediaMimeType(msg),
      signal: new AbortController().signal,
      downloadQpl: noopQpl,
    });
    const buffer = (await toArrayBuffer(data)) ?? (await bytesFromOpaque(data));
    if (!buffer || buffer.byteLength === 0) throw new Unavailable(`empty result ${describeValue(data)}`);
    return buffer;
  },
};

/**
 * Fetch the encrypted file from WhatsApp's media CDN and decrypt it here
 * (media-crypto.ts). Needs only protocol fields of the message, not WhatsApp's
 * changing helper modules, and checks the file hashes the message carries.
 */
const directDecrypt: Strategy = {
  name: "direct-decrypt",
  run: async (msg) => {
    const directPath = mediaField(msg, "directPath");
    const mediaKey = mediaField(msg, "mediaKey");
    if (!directPath || !mediaKey) throw new Unavailable("message has no directPath/mediaKey");
    const response = await fetch(mediaUrl(String(directPath)), { credentials: "omit", cache: "no-store" });
    if (!response.ok) throw new Error(`CDN HTTP ${response.status}`);
    return decryptMedia(await response.arrayBuffer(), {
      type: msg.type,
      mediaKey,
      encFilehash: mediaField(msg, "encFilehash"),
      filehash: mediaField(msg, "filehash"),
    });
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
    const owner = [msg, msg.mediaObject, msg.mediaData].find((o) => typeof o?.downloadMedia === "function");
    if (!owner) throw new Unavailable("no downloadMedia()");
    await owner.downloadMedia({ downloadEvenIfExpensive: true, rmrReason: 1, isUserInitiated: true });
    const deadline = Date.now() + MODEL_DOWNLOAD_WAIT_MS;
    while (Date.now() < deadline) {
      for (const holder of mediaHolders(msg)) {
        const buffer = await decryptedFromMediaData(holder);
        if (buffer && buffer.byteLength > 0) return buffer;
      }
      const stage = mediaStage(msg);
      if (/ERROR|EXPIRED|NEED_POKE/i.test(stage)) throw new Error(`mediaStage ${stage}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Unavailable(`no data after ${MODEL_DOWNLOAD_WAIT_MS / 1000} s (mediaStage ${mediaStage(msg) || "?"})`);
  },
};

/** Last resort: the blob URL of an <audio> element inside this message's row. */
const playedAudioElement: Strategy = {
  name: "dom-audio-element",
  run: async (_msg, messageId) => {
    const row = findRowByMessageId(messageId);
    if (!row) throw new Unavailable("row not found");
    const audio = findPlayedAudio(row);
    if (!audio?.src) throw new Unavailable("no <audio> in row (message not played)");
    const response = await fetch(audio.src);
    return response.ok ? response.arrayBuffer() : null;
  },
};

const STRATEGIES: Strategy[] = [cachedBlob, downloadManager, directDecrypt, modelDownload];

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
        if (!(error instanceof Unavailable)) console.warn(`[WVT] ${strategy.name} threw`, error);
        failures.push(`${strategy.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    // Joined into one string so the console shows the reasons without expanding an array.
    console.warn(`[WVT] audio retrieval failed: ${failures.join("; ")}`);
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
