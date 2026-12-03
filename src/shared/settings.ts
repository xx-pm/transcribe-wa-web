/**
 * Settings: pure validation helpers plus persistence. Non-secret settings live
 * in chrome.storage.local; the API key lives in the extension-origin IndexedDB
 * (see secret-store.ts) so content scripts cannot read it.
 */
import * as secrets from "./secret-store";

export type UploadFormat = "original" | "wav";

export interface Settings {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Chat model for summaries; empty disables them. */
  summaryModel: string;
  uploadFormat: UploadFormat;
  maxFileSizeMb: number;
  timeoutSec: number;
}

export const DEFAULT_SETTINGS: Settings = {
  baseUrl: "",
  apiKey: "",
  model: "",
  summaryModel: "",
  uploadFormat: "original",
  // OpenAI's documented upload limit for /audio/transcriptions.
  maxFileSizeMb: 25,
  timeoutSec: 120,
};

const STORAGE_KEY = "settings";

/** Preset services in the settings dropdown. "custom" means any other OpenAI-compatible URL. */
export type ProviderId = "openai" | "local" | "custom";

export interface ProviderPreset {
  id: Exclude<ProviderId, "custom">;
  label: string;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  /** Chat model for summaries via /chat/completions; empty if the service usually has none. */
  defaultSummaryModel: string;
  summaryModels: string[];
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "whisper-1",
    // whisper-1 and gpt-4o-*-transcribe shut down on 2027-02-26; gpt-transcribe succeeds them
    // (OpenAI deprecations page, checked 2026-12-03).
    models: ["whisper-1", "gpt-transcribe"],
    // gpt-5-mini shuts down on 2026-12-11. gpt-6-luna is the cheapest current chat model.
    defaultSummaryModel: "gpt-6-luna",
    summaryModels: ["gpt-6-luna", "gpt-6.1-terra"],
  },
  {
    // Speaches (formerly faster-whisper-server) listens on port 8000 by default.
    id: "local",
    label: "Lokaler Server (localhost)",
    baseUrl: "http://localhost:8000/v1",
    defaultModel: "Systran/faster-whisper-small",
    models: ["Systran/faster-whisper-small", "Systran/faster-whisper-medium", "Systran/faster-whisper-large-v3"],
    // Speaches transcribes only; summaries need a server with a chat endpoint, e.g. LocalAI.
    defaultSummaryModel: "",
    summaryModels: [],
  },
];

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

/** Which dropdown entry a stored Base URL belongs to. */
export function providerFor(baseUrl: string): ProviderId {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  if (!normalized) return "custom";
  if (normalized === PROVIDER_PRESETS[0]?.baseUrl) return "openai";
  return isLocalBaseUrl(normalized) ? "local" : "custom";
}

export function presetById(id: ProviderId): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((preset) => preset.id === id);
}

export type BaseUrlValidation = { ok: true; url: URL } | { ok: false; reason: string };

export function validateBaseUrl(input: string): BaseUrlValidation {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, reason: "Bitte eine Base URL eingeben." };
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, reason: "Die Base URL ist keine gültige Adresse." };
  }
  const isLoopbackHttp = url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !isLoopbackHttp) {
    return { ok: false, reason: "Die Base URL muss mit https:// beginnen (http:// nur für localhost)." };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "Die Base URL darf keine Zugangsdaten enthalten." };
  }
  if (url.search || url.hash) {
    return { ok: false, reason: "Die Base URL darf keine Parameter (? oder #) enthalten." };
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

export function isConfigured(settings: Settings): boolean {
  return (
    validateBaseUrl(settings.baseUrl).ok &&
    (settings.apiKey.trim().length > 0 || !requiresApiKey(settings.baseUrl)) &&
    settings.model.trim().length > 0
  );
}

export function isSummaryConfigured(settings: Settings): boolean {
  return settings.summaryModel.trim().length > 0;
}

export function sanitizeSettings(raw: Partial<Settings> | undefined): Settings {
  const merged = { ...DEFAULT_SETTINGS, ...raw };
  const baseUrl = String(merged.baseUrl ?? "").trim();
  // Settings saved before summaries existed get the provider's default model once.
  const summaryModel =
    raw?.summaryModel === undefined ? (presetById(providerFor(baseUrl))?.defaultSummaryModel ?? "") : String(merged.summaryModel);
  return {
    baseUrl,
    apiKey: String(merged.apiKey ?? "").trim(),
    model: String(merged.model ?? "").trim(),
    summaryModel: summaryModel.trim(),
    uploadFormat: merged.uploadFormat === "wav" ? "wav" : "original",
    maxFileSizeMb: clampNumber(merged.maxFileSizeMb, 1, 500, DEFAULT_SETTINGS.maxFileSizeMb),
    timeoutSec: clampNumber(merged.timeoutSec, 10, 600, DEFAULT_SETTINGS.timeoutSec),
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export async function loadSettings(): Promise<Settings> {
  const [stored, apiKey] = await Promise.all([chrome.storage.local.get(STORAGE_KEY), secrets.getApiKey()]);
  const { apiKey: _ignored, ...rest } = (stored[STORAGE_KEY] ?? {}) as Partial<Settings>;
  return sanitizeSettings({ ...rest, apiKey });
}

export async function saveSettings(settings: Settings): Promise<void> {
  const { apiKey, ...rest } = sanitizeSettings(settings);
  await secrets.setApiKey(apiKey);
  await chrome.storage.local.set({ [STORAGE_KEY]: rest });
}

export async function deleteApiKey(): Promise<void> {
  await secrets.deleteApiKey();
}
