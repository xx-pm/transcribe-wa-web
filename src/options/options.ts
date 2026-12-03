import { WAV_SAMPLE_RATE, bytesToBase64, encodeWav } from "../shared/audio";
import { chatEndpoint } from "../shared/summarize";
import { describeError, toErrorInfo } from "../shared/errors";
import { applyI18n, fillTemplate, t } from "../shared/i18n";
import { callBackground } from "../shared/messages";
import {
  PROVIDER_PRESETS,
  type ProviderId,
  type Settings,
  apiHost,
  deleteApiKey,
  hostPermissionPattern,
  isLocalBaseUrl,
  loadSettings,
  presetById,
  providerFor,
  requiresApiKey,
  saveSettings,
  transcriptionEndpoint,
  validateBaseUrl,
} from "../shared/settings";

applyI18n();

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
}

const form = $<HTMLFormElement>("settings");
const providerSelect = $<HTMLSelectElement>("provider");
const providerHint = $<HTMLParagraphElement>("providerHint");
const baseUrlInput = $<HTMLInputElement>("baseUrl");
const baseUrlError = $<HTMLParagraphElement>("baseUrlError");
const endpoint = $<HTMLElement>("endpoint");
const hostInfo = $<HTMLDivElement>("hostInfo");
const hostName = $<HTMLElement>("hostName");
const hostNote = $<HTMLElement>("hostNote");
const permissionState = $<HTMLParagraphElement>("permissionState");
const grantButton = $<HTMLButtonElement>("grant");
const apiKeyLabel = $<HTMLElement>("apiKeyLabel");
const apiKeyInput = $<HTMLInputElement>("apiKey");
const toggleKey = $<HTMLButtonElement>("toggleKey");
const keyState = $<HTMLParagraphElement>("keyState");
const modelInput = $<HTMLInputElement>("model");
const modelSuggestions = $<HTMLDataListElement>("modelSuggestions");
const modelHint = $<HTMLParagraphElement>("modelHint");
const summaryModelInput = $<HTMLInputElement>("summaryModel");
const summaryModelSuggestions = $<HTMLDataListElement>("summaryModelSuggestions");
const summaryModelHint = $<HTMLParagraphElement>("summaryModelHint");
const uploadFormat = $<HTMLSelectElement>("uploadFormat");
const maxFileSizeMb = $<HTMLInputElement>("maxFileSizeMb");
const timeoutSec = $<HTMLInputElement>("timeoutSec");
const testButton = $<HTMLButtonElement>("test");
const deleteKeyButton = $<HTMLButtonElement>("deleteKey");
const status = $<HTMLParagraphElement>("status");

let saved: Settings;

function setStatus(text: string, tone: "ok" | "warn" | "error" | "" = ""): void {
  status.textContent = text;
  status.className = `status-line ${tone}`;
}

const PROVIDER_HINTS = {
  openai: "options.providerHintOpenai",
  local: "options.providerHintLocal",
  custom: "options.providerHintCustom",
} as const satisfies Record<ProviderId, string>;

/** A key belongs to the host it was saved for and is never sent to another one. */
function sameHost(a: string, b: string): boolean {
  return validateBaseUrl(a).ok && validateBaseUrl(b).ok && apiHost(a) === apiHost(b);
}

/** The stored key, if it may be used with the Base URL currently in the form. */
function reusableKey(): string {
  return sameHost(baseUrlInput.value, saved.baseUrl) ? saved.apiKey : "";
}

function updateKeyUi(): void {
  const optional = !requiresApiKey(baseUrlInput.value);
  const stored = reusableKey();
  apiKeyLabel.textContent = t(optional ? "options.apiKeyOptional" : "options.apiKey");
  apiKeyInput.placeholder = stored
    ? t("options.keyPlaceholderStored")
    : optional
      ? t("options.keyPlaceholderOptional")
      : "sk-…";
  if (stored) {
    keyState.textContent = t("options.keyStored", { last4: stored.slice(-4) });
  } else if (saved.apiKey && validateBaseUrl(saved.baseUrl).ok) {
    keyState.textContent = t("options.keyOtherHost", { host: apiHost(saved.baseUrl) });
  } else if (optional) {
    keyState.textContent = t("options.keyOptional");
  } else {
    keyState.textContent = t("options.keyNone");
  }
}

function updateSummaryHint(id: ProviderId): void {
  const endpoint = validateBaseUrl(baseUrlInput.value).ok ? chatEndpoint(baseUrlInput.value) : "{Base URL}/chat/completions";
  summaryModelHint.textContent = t(id === "local" ? "options.summaryHintLocal" : "options.summaryHint", { endpoint });
}

function updateProviderUi(): void {
  const id = providerSelect.value as ProviderId;
  updateSummaryHint(id);
  providerHint.textContent = t(PROVIDER_HINTS[id]);
  const preset = presetById(id);
  modelSuggestions.replaceChildren(
    ...(preset?.models ?? []).map((model) => Object.assign(document.createElement("option"), { value: model })),
  );
  summaryModelSuggestions.replaceChildren(
    ...(preset?.summaryModels ?? []).map((model) => Object.assign(document.createElement("option"), { value: model })),
  );
  const examples = preset?.models.slice(0, 2) ?? ["whisper-1", "whisper-large-v3"];
  fillTemplate(modelHint, preset ? "options.modelHintPreset" : "options.modelHintCustom", {
    first: Object.assign(document.createElement("code"), { textContent: examples[0] }),
    second: Object.assign(document.createElement("code"), { textContent: examples[1] }),
  });
  updateKeyUi();
}

/** Fills Base URL and, unless the user typed their own, the model for a preset. */
function applyProvider(id: ProviderId): void {
  const preset = presetById(id);
  const presetModels = PROVIDER_PRESETS.flatMap((p) => p.models);
  const modelIsPresetDefault = !modelInput.value.trim() || presetModels.includes(modelInput.value.trim());
  const summaryModels = PROVIDER_PRESETS.flatMap((p) => p.summaryModels);
  const summaryIsPresetDefault =
    !summaryModelInput.value.trim() || summaryModels.includes(summaryModelInput.value.trim());
  if (summaryIsPresetDefault) summaryModelInput.value = preset?.defaultSummaryModel ?? "";
  if (preset) {
    baseUrlInput.value = preset.baseUrl;
    if (modelIsPresetDefault) modelInput.value = preset.defaultModel;
  } else {
    if (providerFor(baseUrlInput.value) !== "custom") baseUrlInput.value = "";
    if (modelIsPresetDefault) modelInput.value = "";
    baseUrlInput.focus();
  }
  showBaseUrlError(null);
}

function fill(settings: Settings): void {
  baseUrlInput.value = settings.baseUrl;
  providerSelect.value = providerFor(settings.baseUrl);
  apiKeyInput.value = "";
  deleteKeyButton.disabled = !settings.apiKey;
  modelInput.value = settings.model;
  summaryModelInput.value = settings.summaryModel;
  uploadFormat.value = settings.uploadFormat;
  maxFileSizeMb.value = String(settings.maxFileSizeMb);
  timeoutSec.value = String(settings.timeoutSec);
  updateProviderUi();
}

function readForm(): Settings {
  return {
    baseUrl: baseUrlInput.value.trim(),
    apiKey: apiKeyInput.value.trim() || reusableKey(),
    model: modelInput.value.trim(),
    summaryModel: summaryModelInput.value.trim(),
    uploadFormat: uploadFormat.value === "wav" ? "wav" : "original",
    maxFileSizeMb: Number(maxFileSizeMb.value),
    timeoutSec: Number(timeoutSec.value),
  };
}

function isDirty(): boolean {
  const current = readForm();
  return (Object.keys(current) as (keyof Settings)[]).some((key) => String(current[key]) !== String(saved[key]));
}

/** Shows which host receives audio and whether Chrome granted access to it. */
async function refreshHostInfo(): Promise<void> {
  const validation = validateBaseUrl(baseUrlInput.value);
  endpoint.textContent = validation.ok
    ? transcriptionEndpoint(baseUrlInput.value)
    : "{Base URL}/audio/transcriptions";
  if (!validation.ok) {
    hostInfo.hidden = true;
    return;
  }
  hostInfo.hidden = false;
  hostName.textContent = apiHost(baseUrlInput.value);
  hostNote.textContent = isLocalBaseUrl(baseUrlInput.value) ? t("options.hostLocalNote") : "";
  const granted = await chrome.permissions.contains({ origins: [hostPermissionPattern(baseUrlInput.value)] });
  permissionState.textContent = t(granted ? "options.permissionGranted" : "options.permissionMissing");
  permissionState.className = `perm ${granted ? "ok" : "missing"}`;
  grantButton.hidden = granted || baseUrlInput.value.trim() !== saved.baseUrl;
}

function showBaseUrlError(message: string | null): void {
  baseUrlError.hidden = !message;
  baseUrlError.textContent = message ?? "";
  baseUrlInput.setAttribute("aria-invalid", message ? "true" : "false");
}

async function requestHostAccess(baseUrl: string): Promise<boolean> {
  try {
    return await chrome.permissions.request({ origins: [hostPermissionPattern(baseUrl)] });
  } catch {
    return false;
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const next = readForm();
  const validation = validateBaseUrl(next.baseUrl);
  if (!validation.ok) {
    showBaseUrlError(validation.reason);
    baseUrlInput.focus();
    return;
  }
  showBaseUrlError(null);
  if (!next.apiKey && requiresApiKey(next.baseUrl)) {
    setStatus(t("options.enterApiKey"), "error");
    apiKeyInput.focus();
    return;
  }
  if (!next.model) {
    setStatus(t("options.enterModel"), "error");
    modelInput.focus();
    return;
  }

  // Must be the first await so Chrome still sees the click as a user gesture.
  const granted = await requestHostAccess(next.baseUrl);
  const previousPattern = validateBaseUrl(saved.baseUrl).ok ? hostPermissionPattern(saved.baseUrl) : null;

  await saveSettings(next);
  saved = await loadSettings();
  fill(saved);

  // Do not keep access to a host that is no longer used.
  if (previousPattern && previousPattern !== hostPermissionPattern(saved.baseUrl)) {
    await chrome.permissions.remove({ origins: [previousPattern] }).catch(() => false);
  }

  const host = apiHost(saved.baseUrl);
  if (granted) {
    setStatus(t("options.saved", { host }), "ok");
  } else {
    setStatus(t("options.savedNoAccess", { host }), "warn");
  }
  await refreshHostInfo();
});

grantButton.addEventListener("click", async () => {
  const granted = await requestHostAccess(saved.baseUrl);
  setStatus(
    granted ? t("options.accessGranted", { host: apiHost(saved.baseUrl) }) : t("options.accessDenied"),
    granted ? "ok" : "warn",
  );
  await refreshHostInfo();
});

toggleKey.addEventListener("click", () => {
  const show = apiKeyInput.type === "password";
  apiKeyInput.type = show ? "text" : "password";
  toggleKey.textContent = t(show ? "options.hide" : "options.show");
  toggleKey.setAttribute("aria-pressed", String(show));
});

deleteKeyButton.addEventListener("click", async () => {
  if (!confirm(t("options.confirmDeleteKey"))) return;
  await deleteApiKey();
  saved = await loadSettings();
  fill(saved);
  setStatus(t("options.keyDeleted"), "ok");
});

testButton.addEventListener("click", async () => {
  if (isDirty()) {
    setStatus(t("options.saveFirst"), "warn");
    return;
  }
  testButton.disabled = true;
  setStatus(t("options.testing"));
  // One second of silence: checks URL, key, model and access without real audio.
  const silence = new Uint8Array(encodeWav(new Float32Array(WAV_SAMPLE_RATE), WAV_SAMPLE_RATE));
  const errorText = (error: unknown): string => {
    const info = toErrorInfo(error);
    const { message } = describeError(info);
    return info.detail && info.code !== "PERMISSION_MISSING" ? `${message} (${info.detail})` : message;
  };
  try {
    await callBackground({ type: "preflight" });
    await callBackground({
      type: "transcribe",
      requestKey: "connection-test",
      audioBase64: bytesToBase64(silence),
      mimeType: "audio/wav",
      filename: "connection-test.wav",
      isConvertedWav: true,
    }).catch((error: unknown) => {
      // Silence has no words, so an empty result proves the connection works.
      if (toErrorInfo(error).code !== "EMPTY_RESULT") throw error;
    });
  } catch (error) {
    setStatus(errorText(error), "error");
    testButton.disabled = false;
    return;
  }
  if (!saved.summaryModel) {
    setStatus(t("options.testOkNoSummary"), "ok");
    testButton.disabled = false;
    return;
  }
  try {
    await callBackground({ type: "summarize", requestKey: "connection-test", transcript: t("options.testTranscript") });
    setStatus(t("options.testOk"), "ok");
  } catch (error) {
    setStatus(t("options.testSummaryFailed", { error: errorText(error) }), "warn");
  } finally {
    testButton.disabled = false;
  }
});

baseUrlInput.addEventListener("input", () => {
  showBaseUrlError(null);
  providerSelect.value = providerFor(baseUrlInput.value);
  updateProviderUi();
  void refreshHostInfo();
});
providerSelect.addEventListener("change", () => {
  applyProvider(providerSelect.value as ProviderId);
  updateProviderUi();
  void refreshHostInfo();
});
chrome.permissions.onAdded.addListener(() => void refreshHostInfo());
chrome.permissions.onRemoved.addListener(() => void refreshHostInfo());

async function init(): Promise<void> {
  saved = await loadSettings();
  fill(saved);
  if (!saved.baseUrl) {
    // First run: start with OpenAI, the most common choice; nothing is saved yet.
    providerSelect.value = "openai";
    applyProvider("openai");
    updateProviderUi();
  }
  await refreshHostInfo();
  if (location.hash === "#permission") {
    hostInfo.classList.add("highlight");
    hostInfo.scrollIntoView({ block: "center" });
    if (!grantButton.hidden) grantButton.focus();
  } else if (!saved.baseUrl) {
    providerSelect.focus();
  }
}

void init();
