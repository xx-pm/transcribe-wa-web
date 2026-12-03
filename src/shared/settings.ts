/**
 * Settings: pure validation helpers plus persistence.
 *
 * Credentials and model choice are separate: `connections` holds one entry per
 * provider (base URL and API key), and transcription and summary each pick a
 * provider and a model. So transcription can run on a local Whisper server
 * while summaries go to OpenRouter, without entering a key twice.
 *
 * Non-secret settings live in chrome.storage.local; API keys live in the
 * extension-origin IndexedDB (see secret-store.ts) so content scripts cannot
 * read them.
 */
import type { Language } from "./i18n";
import * as secrets from "./secret-store";
import { t } from "./i18n";

export type UploadFormat = "original" | "wav";
export type ProviderId = "openai" | "openrouter" | "local" | "custom";
export type LanguagePreference = "auto" | Language;

export const PROVIDER_IDS: readonly ProviderId[] = ["openai", "openrouter", "local", "custom"];

export interface Connection {
  baseUrl: string;
  apiKey: string;
}

export interface Settings {
  connections: Record<ProviderId, Connection>;
  transcription: { provider: ProviderId; model: string };
  /** "off" disables summaries. */
  summary: { provider: ProviderId | "off"; model: string };
  language: LanguagePreference;
  uploadFormat: UploadFormat;
  maxFileSizeMb: number;
  timeoutSec: number;
}

export interface ProviderPreset {
  id: ProviderId;
  /** Fixed for hosted services; editable for local and custom servers. */
  baseUrl: string;
  fixedBaseUrl: boolean;
  defaultModel: string;
  models: string[];
  /** Chat model for summaries via /chat/completions; empty if the service usually has none. */
  defaultSummaryModel: string;
  summaryModels: string[];
}

export const PROVIDER_PRESETS: Record<ProviderId, ProviderPreset> = {
  openai: {
    id: "openai",
    baseUrl: "https://api.openai.com/v1",
    fixedBaseUrl: true,
    defaultModel: "whisper-1",
    // whisper-1 and gpt-4o-*-transcribe shut down on 2027-02-26; gpt-transcribe succeeds them
    // (OpenAI deprecations page, checked 2026-12-03).
    models: ["whisper-1", "gpt-transcribe"],
    // gpt-5-mini shuts down on 2026-12-11. gpt-6-luna is the cheapest current chat model.
    defaultSummaryModel: "gpt-6-luna",
    summaryModels: ["gpt-6-luna", "gpt-6.1-terra"],
  },
  openrouter: {
    id: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    fixedBaseUrl: true,
    // OpenRouter serves /audio/transcriptions (OpenAI-style multipart, 25 MB, json) and
    // /chat/completions (docs checked 2026-12-03). Model ids carry the upstream provider.
    // Ogg/Opus support varies by upstream; the WAV fallback covers the rest.
    defaultModel: "openai/whisper-large-v3-turbo",
    models: ["openai/whisper-large-v3-turbo", "openai/whisper-large-v3", "openai/gpt-transcribe", "openai/whisper-1"],
    defaultSummaryModel: "openai/gpt-6-luna",
    summaryModels: ["openai/gpt-6-luna", "openai/gpt-6.1-terra"],
  },
  local: {
    // Speaches (formerly faster-whisper-server) listens on port 8000 by default.
    id: "local",
    baseUrl: "http://localhost:8000/v1",
    fixedBaseUrl: false,
    defaultModel: "Systran/faster-whisper-small",
    models: ["Systran/faster-whisper-small", "Systran/faster-whisper-medium", "Systran/faster-whisper-large-v3"],
    // Speaches transcribes only; summaries need a server with a chat endpoint, e.g. LocalAI.
    defaultSummaryModel: "",
    summaryModels: [],
  },
  custom: {
    id: "custom",
    baseUrl: "",
    fixedBaseUrl: false,
    defaultModel: "",
    models: ["whisper-large-v3", "whisper-1"],
    defaultSummaryModel: "",
    summaryModels: [],
  },
};

export const DEFAULT_SETTINGS: Settings = {
  connections: {
    openai: { baseUrl: PROVIDER_PRESETS.openai.baseUrl, apiKey: "" },
    openrouter: { baseUrl: PROVIDER_PRESETS.openrouter.baseUrl, apiKey: "" },
    local: { baseUrl: PROVIDER_PRESETS.local.baseUrl, apiKey: "" },
    custom: { baseUrl: "", apiKey: "" },
  },
  transcription: { provider: "openai", model: PROVIDER_PRESETS.openai.defaultModel },
  summary: { provider: "openai", model: PROVIDER_PRESETS.openai.defaultSummaryModel },
  language: "auto",
  uploadFormat: "original",
  // OpenAI's documented upload limit for /audio/transcriptions.
  maxFileSizeMb: 25,
  timeoutSec: 120,
};

const STORAGE_KEY = "settings";
const SCHEMA_VERSION = 2;

/**
 * Hosts reachable over plain http. Traffic to them never leaves the machine,
 * so they also need no API key. Must stay in sync with the http entries in
 * the manifest's optional_host_permissions.
 */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1"]);

export function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(baseUrl.trim()).hostname);
  } catch {
    return false;
  }
}

/** Which provider a base URL belongs to; used to migrate settings saved before connections existed. */
export function providerFor(baseUrl: string): ProviderId {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  if (!normalized) return "custom";
  if (normalized === PROVIDER_PRESETS.openai.baseUrl) return "openai";
  if (normalized === PROVIDER_PRESETS.openrouter.baseUrl) return "openrouter";
  return isLocalBaseUrl(normalized) ? "local" : "custom";
}

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && (PROVIDER_IDS as readonly string[]).includes(value);
}

export type BaseUrlValidation = { ok: true; url: URL } | { ok: false; reason: string };

export function validateBaseUrl(input: string): BaseUrlValidation {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, reason: t("url.empty") };
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, reason: t("url.invalid") };
  }
  const isLoopbackHttp = url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !isLoopbackHttp) {
    return { ok: false, reason: t("url.https") };
  }
  if (url.username || url.password) {
    return { ok: false, reason: t("url.credentials") };
  }
  if (url.search || url.hash) {
    return { ok: false, reason: t("url.params") };
  }
  return { ok: true, url };
}

/** `{baseUrl}/audio/transcriptions`, tolerating one or more trailing slashes. */
export function transcriptionEndpoint(baseUrl: string): string {
  return `${baseUrl.trim().replace(/\/+$/, "")}/audio/transcriptions`;
}

/** Chrome match pattern for the API host. Ports are matched implicitly. */
export function hostPermissionPattern(baseUrl: string): string {
  const url = new URL(baseUrl.trim());
  return `${url.protocol}//${url.hostname}/*`;
}

export function apiHost(baseUrl: string): string {
  return new URL(baseUrl.trim()).host;
}

/** Local servers usually run without authentication; remote services need a key. */
export function requiresApiKey(baseUrl: string): boolean {
  return !isLocalBaseUrl(baseUrl);
}

/** Base URL valid and, where needed, a key present. */
export function isConnectionReady(connection: Connection): boolean {
  return (
    validateBaseUrl(connection.baseUrl).ok &&
    (connection.apiKey.trim().length > 0 || !requiresApiKey(connection.baseUrl))
  );
}

export function transcriptionConnection(settings: Settings): Connection {
  return settings.connections[settings.transcription.provider];
}

export function summaryConnection(settings: Settings): Connection | null {
  return settings.summary.provider === "off" ? null : settings.connections[settings.summary.provider];
}

export function isConfigured(settings: Settings): boolean {
  return isConnectionReady(transcriptionConnection(settings)) && settings.transcription.model.trim().length > 0;
}

export function isSummaryConfigured(settings: Settings): boolean {
  const connection = summaryConnection(settings);
  return connection !== null && isConnectionReady(connection) && settings.summary.model.trim().length > 0;
}

/** Host patterns the current choices need: transcription host, plus the summary host if summaries are on. */
export function requiredHostPatterns(settings: Settings): string[] {
  const patterns = new Set<string>();
  for (const connection of [transcriptionConnection(settings), summaryConnection(settings)]) {
    if (connection && validateBaseUrl(connection.baseUrl).ok) patterns.add(hostPermissionPattern(connection.baseUrl));
  }
  return [...patterns];
}

/** Settings as written by version 0.4 and earlier: one service for everything. */
interface LegacySettings {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  summaryModel?: string;
}

type RawSettings = Partial<Omit<Settings, "connections">> & {
  version?: number;
  connections?: Partial<Record<ProviderId, Partial<Connection>>>;
} & LegacySettings;

/** Turns stored (possibly legacy or tampered) data into valid settings. */
export function sanitizeSettings(raw: RawSettings | undefined): Settings {
  const source = raw ?? {};
  const base = source.version === SCHEMA_VERSION || source.connections ? source : migrateLegacy(source);

  const connections = {} as Record<ProviderId, Connection>;
  for (const id of PROVIDER_IDS) {
    const stored = base.connections?.[id];
    const preset = PROVIDER_PRESETS[id];
    connections[id] = {
      baseUrl: preset.fixedBaseUrl ? preset.baseUrl : String(stored?.baseUrl ?? DEFAULT_SETTINGS.connections[id].baseUrl).trim(),
      apiKey: String(stored?.apiKey ?? "").trim(),
    };
  }

  const transcriptionProvider = isProviderId(base.transcription?.provider)
    ? base.transcription.provider
    : DEFAULT_SETTINGS.transcription.provider;
  const summaryProvider =
    base.summary?.provider === "off" || isProviderId(base.summary?.provider)
      ? base.summary.provider
      : DEFAULT_SETTINGS.summary.provider;
  const language = base.language === "de" || base.language === "en" ? base.language : "auto";

  return {
    connections,
    transcription: { provider: transcriptionProvider, model: String(base.transcription?.model ?? "").trim() },
    summary: { provider: summaryProvider, model: String(base.summary?.model ?? "").trim() },
    language,
    uploadFormat: base.uploadFormat === "wav" ? "wav" : "original",
    maxFileSizeMb: clampNumber(base.maxFileSizeMb, 1, 500, DEFAULT_SETTINGS.maxFileSizeMb),
    timeoutSec: clampNumber(base.timeoutSec, 10, 600, DEFAULT_SETTINGS.timeoutSec),
  };
}

function migrateLegacy(raw: RawSettings): RawSettings {
  const baseUrl = String(raw.baseUrl ?? "").trim();
  if (!baseUrl) return { ...raw, version: SCHEMA_VERSION };
  const provider = providerFor(baseUrl);
  // Settings saved before summaries existed get the provider's default model once.
  const summaryModel =
    raw.summaryModel === undefined ? PROVIDER_PRESETS[provider].defaultSummaryModel : String(raw.summaryModel).trim();
  return {
    ...raw,
    version: SCHEMA_VERSION,
    connections: { [provider]: { baseUrl, apiKey: raw.apiKey ?? "" } },
    transcription: { provider, model: String(raw.model ?? "") },
    summary: summaryModel ? { provider, model: summaryModel } : { provider: "off", model: "" },
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export async function loadSettings(): Promise<Settings> {
  const stored = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY] as RawSettings | undefined;
  const keys = await secrets.getApiKeys();
  const raw: RawSettings = { ...stored };
  if (stored && stored.version !== SCHEMA_VERSION && !stored.connections) {
    // Legacy: one key for the one service.
    raw.apiKey = keys.legacy ?? "";
  }
  const settings = sanitizeSettings(raw);
  for (const id of PROVIDER_IDS) {
    if (keys[id] !== undefined) settings.connections[id].apiKey = keys[id];
  }
  return settings;
}

export async function saveSettings(settings: Settings): Promise<void> {
  const clean = sanitizeSettings({ ...settings, version: SCHEMA_VERSION });
  const keys = Object.fromEntries(PROVIDER_IDS.map((id) => [id, clean.connections[id].apiKey])) as Record<
    ProviderId,
    string
  >;
  await secrets.setApiKeys(keys);
  const connections = Object.fromEntries(
    PROVIDER_IDS.map((id) => [id, { baseUrl: clean.connections[id].baseUrl }]),
  );
  await chrome.storage.local.set({ [STORAGE_KEY]: { ...clean, version: SCHEMA_VERSION, connections } });
}

export async function deleteApiKey(provider: ProviderId): Promise<void> {
  await secrets.deleteApiKey(provider);
}
