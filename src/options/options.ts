/**
 * Settings page. Credentials (one expandable row per provider) are separate
 * from the choice of service and model for transcription and summaries.
 */
import { WAV_SAMPLE_RATE, bytesToBase64, encodeWav } from "../shared/audio";
import { describeError, toErrorInfo } from "../shared/errors";
import { type MessageKey, applyI18n, fillTemplate, resolveLanguage, setLanguage, t } from "../shared/i18n";
import { callBackground } from "../shared/messages";
import {
  type Connection,
  type LanguagePreference,
  PROVIDER_IDS,
  PROVIDER_PRESETS,
  type ProviderId,
  type Settings,
  apiHost,
  deleteApiKey,
  hostPermissionPattern,
  isConnectionReady,
  isLocalBaseUrl,
  isProviderId,
  loadSettings,
  requiredHostPatterns,
  requiresApiKey,
  saveSettings,
  transcriptionEndpoint,
  validateBaseUrl,
} from "../shared/settings";
import { chatEndpoint } from "../shared/summarize";

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
}

const form = $<HTMLFormElement>("settings");
const connectionsBox = $<HTMLDivElement>("connections");
const transcriptionProvider = $<HTMLSelectElement>("transcriptionProvider");
const transcriptionProviderError = $<HTMLParagraphElement>("transcriptionProviderError");
const modelInput = $<HTMLInputElement>("model");
const modelSuggestions = $<HTMLDataListElement>("modelSuggestions");
const modelHint = $<HTMLParagraphElement>("modelHint");
const hostInfo = $<HTMLDivElement>("hostInfo");
const hostName = $<HTMLElement>("hostName");
const hostNote = $<HTMLElement>("hostNote");
const permissionState = $<HTMLParagraphElement>("permissionState");
const grantButton = $<HTMLButtonElement>("grant");
const summaryProvider = $<HTMLSelectElement>("summaryProvider");
const summaryProviderError = $<HTMLParagraphElement>("summaryProviderError");
const summaryFields = $<HTMLElement>("summaryFields");
const summaryOffHint = $<HTMLParagraphElement>("summaryOffHint");
const summaryModelInput = $<HTMLInputElement>("summaryModel");
const summaryModelSuggestions = $<HTMLDataListElement>("summaryModelSuggestions");
const summaryModelHint = $<HTMLParagraphElement>("summaryModelHint");
const summaryHostInfo = $<HTMLDivElement>("summaryHostInfo");
const summaryHostName = $<HTMLElement>("summaryHostName");
const summaryHostNote = $<HTMLElement>("summaryHostNote");
const summaryPermissionState = $<HTMLParagraphElement>("summaryPermissionState");
const languageSelect = $<HTMLSelectElement>("language");
const uploadFormat = $<HTMLSelectElement>("uploadFormat");
const maxFileSizeMb = $<HTMLInputElement>("maxFileSizeMb");
const timeoutSec = $<HTMLInputElement>("timeoutSec");
const testButton = $<HTMLButtonElement>("test");
const status = $<HTMLParagraphElement>("status");

let saved: Settings;

const PROVIDER_NAMES: Record<ProviderId, MessageKey> = {
  openai: "options.providerOpenai",
  openrouter: "options.providerOpenrouter",
  local: "options.providerLocal",
  custom: "options.providerCustom",
};

const PROVIDER_HINTS: Record<ProviderId, MessageKey> = {
  openai: "options.providerHintOpenai",
  openrouter: "options.providerHintOpenrouter",
  local: "options.providerHintLocal",
  custom: "options.providerHintCustom",
};

/** Status survives the reload that a language change needs. */
const STATUS_KEY = "wvt-options-status";

function setStatus(text: string, tone: "ok" | "warn" | "error" | "" = ""): void {
  status.textContent = text;
  status.className = `status-line ${tone}`;
}

// ---------- connections ----------

interface ConnectionCard {
  id: ProviderId;
  row: HTMLDivElement;
  body: HTMLDivElement;
  toggle: HTMLButtonElement;
  badge: HTMLSpanElement;
  sub: HTMLSpanElement;
  url: HTMLInputElement | null;
  urlError: HTMLParagraphElement | null;
  key: HTMLInputElement;
  keyLabel: HTMLSpanElement;
  keyState: HTMLParagraphElement;
  deleteKey: HTMLButtonElement;
}

const cards = {} as Record<ProviderId, ConnectionCard>;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** Neutral glyphs instead of brand logos. */
const PROVIDER_GLYPHS: Record<ProviderId, string> = {
  // sparkle: a hosted AI service
  openai: "M12 3.5l1.9 5 5 1.9-5 1.9-1.9 5-1.9-5-5-1.9 5-1.9zM18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z",
  // route: one key, many models
  openrouter: "M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 18h6.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H16",
  // monitor: this computer
  local: "M4 5h16v11H4zM9 20h6M12 16v4",
  // link: any URL
  custom: "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1",
};

function providerMark(id: ProviderId): HTMLSpanElement {
  const mark = element("span", { className: "provider-mark" });
  mark.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", PROVIDER_GLYPHS[id]);
  svg.append(path);
  mark.append(svg);
  return mark;
}

function setExpanded(id: ProviderId, open: boolean): void {
  const { row, body, toggle } = cards[id];
  body.hidden = !open;
  row.classList.toggle("open", open);
  toggle.setAttribute("aria-expanded", String(open));
  updateRowStatus(id);
}

/** Opens a connection's row so its fields can be filled in, and focuses the first one that needs input. */
function openConnection(id: ProviderId, focus: "url" | "key" = "key"): void {
  setExpanded(id, true);
  const card = cards[id];
  (focus === "url" && card.url ? card.url : card.key).focus();
}

function buildConnectionCards(): void {
  for (const id of PROVIDER_IDS) {
    const preset = PROVIDER_PRESETS[id];
    const row = element("div", { className: "connection" });
    row.dataset.provider = id;

    const bodyId = `connection-${id}`;
    const name = element("span", { className: "row-title", textContent: t(PROVIDER_NAMES[id]) });
    const sub = element("span", { className: "hint" });
    const badge = element("span", { className: "badge" });
    const toggle = element("button", { type: "button", id: `toggle-${id}`, className: "secondary small" });
    toggle.setAttribute("aria-controls", bodyId);
    toggle.addEventListener("click", () => setExpanded(id, cards[id].body.hidden !== false));
    const head = element(
      "div",
      { className: "connection-head" },
      providerMark(id),
      element("span", { className: "row-text" }, name, sub),
      badge,
      toggle,
    );

    const body = element("div", { className: "connection-body", id: bodyId, hidden: true });
    body.append(element("p", { className: "hint", textContent: t(PROVIDER_HINTS[id]) }));

    let url: HTMLInputElement | null = null;
    let urlError: HTMLParagraphElement | null = null;
    if (!preset.fixedBaseUrl) {
      url = element("input", { id: `url-${id}`, type: "url", autocomplete: "off", spellcheck: false });
      url.placeholder = preset.baseUrl || "https://api.example.com/v1";
      urlError = element("p", { className: "hint error-text", hidden: true });
      body.append(element("label", { className: "field" }, element("span", { textContent: t("options.baseUrl") }), url, urlError));
    }

    const key = element("input", { id: `key-${id}`, type: "password", autocomplete: "off", spellcheck: false });
    const show = element("button", { type: "button", className: "ghost small", textContent: t("options.show") });
    show.setAttribute("aria-pressed", "false");
    show.addEventListener("click", () => {
      const visible = key.type === "password";
      key.type = visible ? "text" : "password";
      show.textContent = t(visible ? "options.hide" : "options.show");
      show.setAttribute("aria-pressed", String(visible));
    });
    const keyLabel = element("span", { id: `keyLabel-${id}` });
    const keyState = element("p", { className: "hint" });
    const deleteKey = element("button", { type: "button", className: "link delete-key", textContent: t("options.deleteKey") });
    deleteKey.addEventListener("click", () => void removeKey(id));
    body.append(
      element("label", { className: "field" }, keyLabel, element("span", { className: "input-wrap" }, key, show), keyState),
      deleteKey,
    );

    row.append(head, body);
    cards[id] = { id, row, body, toggle, badge, sub, url, urlError, key, keyLabel, keyState, deleteKey };
    url?.addEventListener("input", () => {
      showUrlError(id, null);
      refresh();
    });
    key.addEventListener("input", refresh);
    connectionsBox.append(row);
  }
}

/** Status badge, the line under the name and the toggle label of one connection row. */
function updateRowStatus(id: ProviderId): void {
  const { badge, sub, toggle, body } = cards[id];
  const ready = isConnectionReady(formConnection(id));
  badge.textContent = t(ready ? "options.statusReady" : "options.statusMissing");
  badge.className = `badge ${ready ? "ok" : "muted"}`;

  const forTranscription = currentTranscriptionProvider() === id;
  const forSummary = currentSummaryProvider() === id;
  sub.textContent = t(
    forTranscription && forSummary
      ? "options.usedForBoth"
      : forTranscription
        ? "options.usedForTranscription"
        : forSummary
          ? "options.usedForSummary"
          : "options.notUsed",
  );
  toggle.textContent = t(body.hidden === false ? "options.close" : ready ? "options.edit" : "options.setUp");
}

function showUrlError(id: ProviderId, message: string | null): void {
  const { url, urlError } = cards[id];
  if (!url || !urlError) return;
  urlError.hidden = !message;
  urlError.textContent = message ?? "";
  url.setAttribute("aria-invalid", message ? "true" : "false");
}

/** A key belongs to the host it was saved for and is never sent to another one. */
function sameHost(a: string, b: string): boolean {
  return validateBaseUrl(a).ok && validateBaseUrl(b).ok && apiHost(a) === apiHost(b);
}

function formBaseUrl(id: ProviderId): string {
  return cards[id].url?.value.trim() ?? PROVIDER_PRESETS[id].baseUrl;
}

/** The stored key, if it may be used with the base URL currently in the form. */
function reusableKey(id: ProviderId): string {
  const stored = saved.connections[id];
  return sameHost(formBaseUrl(id), stored.baseUrl) ? stored.apiKey : "";
}

function formConnection(id: ProviderId): Connection {
  return { baseUrl: formBaseUrl(id), apiKey: cards[id].key.value.trim() || reusableKey(id) };
}

function updateKeyUi(id: ProviderId): void {
  const { key, keyLabel, keyState, deleteKey } = cards[id];
  const baseUrl = formBaseUrl(id);
  const optional = validateBaseUrl(baseUrl).ok && !requiresApiKey(baseUrl);
  const stored = reusableKey(id);
  const savedConnection = saved.connections[id];
  keyLabel.textContent = t(optional ? "options.apiKeyOptional" : "options.apiKey");
  key.placeholder = stored ? t("options.keyPlaceholderStored") : optional ? t("options.keyPlaceholderOptional") : "sk-…";
  deleteKey.hidden = !savedConnection.apiKey;
  if (stored) {
    keyState.textContent = t("options.keyStored", { last4: stored.slice(-4) });
  } else if (savedConnection.apiKey && validateBaseUrl(savedConnection.baseUrl).ok) {
    keyState.textContent = t("options.keyOtherHost", { host: apiHost(savedConnection.baseUrl) });
  } else if (optional) {
    keyState.textContent = t("options.keyOptional");
  } else {
    keyState.textContent = t("options.keyNone");
  }
}

async function removeKey(id: ProviderId): Promise<void> {
  if (!confirm(t("options.confirmDeleteKey", { provider: t(PROVIDER_NAMES[id]) }))) return;
  await deleteApiKey(id);
  saved = await loadSettings();
  cards[id].key.value = "";
  refresh();
  setStatus(t("options.keyDeleted"), "ok");
}

// ---------- service and model choice ----------

function providerLabel(id: ProviderId): string {
  const name = t(PROVIDER_NAMES[id]);
  return isConnectionReady(formConnection(id)) ? name : t("options.providerNotReady", { provider: name });
}

function fillProviderSelect(select: HTMLSelectElement, withOff: boolean): void {
  const value = select.value;
  const options = PROVIDER_IDS.map((id) => element("option", { value: id, textContent: providerLabel(id) }));
  if (withOff) options.unshift(element("option", { value: "off", textContent: t("options.summaryOff") }));
  select.replaceChildren(...options);
  if (value) select.value = value;
}

function suggestions(list: HTMLDataListElement, models: string[]): void {
  list.replaceChildren(...models.map((model) => element("option", { value: model })));
}

/** Fills in the provider's default model unless the user typed their own. */
function applyModelDefault(input: HTMLInputElement, provider: ProviderId | "off", kind: "transcription" | "summary"): void {
  const known = PROVIDER_IDS.flatMap((id) =>
    kind === "transcription" ? PROVIDER_PRESETS[id].models : PROVIDER_PRESETS[id].summaryModels,
  );
  const current = input.value.trim();
  if (current && !known.includes(current)) return;
  if (provider === "off") return;
  const preset = PROVIDER_PRESETS[provider];
  input.value = kind === "transcription" ? preset.defaultModel : preset.defaultSummaryModel;
}

function currentTranscriptionProvider(): ProviderId {
  return isProviderId(transcriptionProvider.value) ? transcriptionProvider.value : "openai";
}

function currentSummaryProvider(): ProviderId | "off" {
  return isProviderId(summaryProvider.value) ? summaryProvider.value : "off";
}

function updateModelHints(): void {
  const provider = currentTranscriptionProvider();
  const preset = PROVIDER_PRESETS[provider];
  suggestions(modelSuggestions, preset.models);
  const examples = preset.models.length >= 2 ? preset.models : ["whisper-1", "whisper-large-v3"];
  fillTemplate(modelHint, provider === "custom" ? "options.modelHintCustom" : "options.modelHintPreset", {
    first: element("code", { textContent: examples[0] }),
    second: element("code", { textContent: examples[1] }),
  });

  const summary = currentSummaryProvider();
  summaryFields.hidden = summary === "off";
  summaryModelHint.hidden = summary === "off";
  summaryOffHint.hidden = summary !== "off";
  if (summary !== "off") {
    suggestions(summaryModelSuggestions, PROVIDER_PRESETS[summary].summaryModels);
    const baseUrl = formBaseUrl(summary);
    const endpoint = validateBaseUrl(baseUrl).ok ? chatEndpoint(baseUrl) : "{Base URL}/chat/completions";
    summaryModelHint.textContent = t(summary === "local" ? "options.summaryHintLocal" : "options.summaryHint", { endpoint });
  }
}

/** Under a service choice: says when the chosen service still needs setting up, with a shortcut to it. */
function showProviderHint(box: HTMLParagraphElement, id: ProviderId | "off"): void {
  if (id === "off" || isConnectionReady(formConnection(id))) {
    box.hidden = true;
    return;
  }
  const setUp = element("button", { type: "button", className: "link", textContent: t("options.setUp") });
  setUp.addEventListener("click", () => {
    cards[id].row.scrollIntoView({ block: "center", behavior: "smooth" });
    openConnection(id, PROVIDER_PRESETS[id].fixedBaseUrl ? "key" : "url");
  });
  box.replaceChildren(t("options.connectionMissing", { provider: t(PROVIDER_NAMES[id]) }), " ", setUp);
  box.hidden = false;
}

/** Shows where audio and transcripts go and whether Chrome granted access. */
async function refreshHostInfo(): Promise<void> {
  const transcription = formConnection(currentTranscriptionProvider());
  const summaryId = currentSummaryProvider();
  const summary = summaryId === "off" ? null : formConnection(summaryId);
  const missing = await renderHost(transcription, hostInfo, hostName, hostNote, permissionState);
  const summaryMissing = summary
    ? await renderHost(summary, summaryHostInfo, summaryHostName, summaryHostNote, summaryPermissionState)
    : false;
  if (!summary) summaryHostInfo.hidden = true;
  // Granting only makes sense for saved hosts; unsaved ones are requested when saving.
  grantButton.hidden = !(missing || summaryMissing) || isDirty();
}

async function renderHost(
  connection: Connection,
  box: HTMLElement,
  name: HTMLElement,
  note: HTMLElement,
  state: HTMLElement,
): Promise<boolean> {
  if (!validateBaseUrl(connection.baseUrl).ok) {
    box.hidden = true;
    return false;
  }
  box.hidden = false;
  name.textContent = apiHost(connection.baseUrl);
  note.textContent = isLocalBaseUrl(connection.baseUrl) ? t("options.hostLocalNote") : "";
  const granted = await chrome.permissions.contains({ origins: [hostPermissionPattern(connection.baseUrl)] });
  state.textContent = t(granted ? "options.permissionGranted" : "options.permissionMissing");
  state.className = `perm ${granted ? "ok" : "missing"}`;
  return !granted;
}

function refresh(): void {
  for (const id of PROVIDER_IDS) updateKeyUi(id);
  fillProviderSelect(transcriptionProvider, false);
  fillProviderSelect(summaryProvider, true);
  for (const id of PROVIDER_IDS) updateRowStatus(id);
  showProviderHint(transcriptionProviderError, currentTranscriptionProvider());
  showProviderHint(summaryProviderError, currentSummaryProvider());
  updateModelHints();
  void refreshHostInfo();
}

// ---------- form ----------

function fill(settings: Settings): void {
  for (const id of PROVIDER_IDS) {
    const card = cards[id];
    if (card.url) card.url.value = settings.connections[id].baseUrl;
    card.key.value = "";
    showUrlError(id, null);
  }
  fillProviderSelect(transcriptionProvider, false);
  fillProviderSelect(summaryProvider, true);
  transcriptionProvider.value = settings.transcription.provider;
  modelInput.value = settings.transcription.model;
  summaryProvider.value = settings.summary.provider;
  summaryModelInput.value = settings.summary.model;
  languageSelect.value = settings.language;
  uploadFormat.value = settings.uploadFormat;
  maxFileSizeMb.value = String(settings.maxFileSizeMb);
  timeoutSec.value = String(settings.timeoutSec);
  refresh();
}

function readForm(): Settings {
  const connections = Object.fromEntries(PROVIDER_IDS.map((id) => [id, formConnection(id)])) as Record<ProviderId, Connection>;
  const summary = currentSummaryProvider();
  return {
    connections,
    transcription: { provider: currentTranscriptionProvider(), model: modelInput.value.trim() },
    summary: { provider: summary, model: summary === "off" ? "" : summaryModelInput.value.trim() },
    language: (["auto", "de", "en"].includes(languageSelect.value) ? languageSelect.value : "auto") as LanguagePreference,
    uploadFormat: uploadFormat.value === "wav" ? "wav" : "original",
    maxFileSizeMb: Number(maxFileSizeMb.value),
    timeoutSec: Number(timeoutSec.value),
  };
}

function comparable(settings: Settings): string {
  return JSON.stringify({ ...settings, summary: settings.summary.provider === "off" ? { provider: "off" } : settings.summary });
}

function isDirty(): boolean {
  return saved !== undefined && comparable(readForm()) !== comparable(saved);
}

/** Checks one provider's connection; on a problem it opens the row and returns false. */
function checkConnection(id: ProviderId, errorBox: HTMLParagraphElement): boolean {
  const connection = formConnection(id);
  const validation = validateBaseUrl(connection.baseUrl);
  if (!validation.ok) {
    showUrlError(id, validation.reason);
    showProviderHint(errorBox, id);
    openConnection(id, "url");
    return false;
  }
  if (!connection.apiKey && requiresApiKey(connection.baseUrl)) {
    showProviderHint(errorBox, id);
    openConnection(id, "key");
    return false;
  }
  errorBox.hidden = true;
  return true;
}

/** Hosts that receive data with the current choices, as shown to the user. */
function usedHosts(settings: Settings): string {
  const connections = [settings.connections[settings.transcription.provider]];
  if (settings.summary.provider !== "off") connections.push(settings.connections[settings.summary.provider]);
  return [...new Set(connections.filter((c) => validateBaseUrl(c.baseUrl).ok).map((c) => apiHost(c.baseUrl)))].join(", ");
}

async function requestHostAccess(patterns: string[]): Promise<boolean> {
  if (patterns.length === 0) return true;
  try {
    return await chrome.permissions.request({ origins: patterns });
  } catch {
    return false;
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const next = readForm();
  // A typed but invalid URL on an unused card is still worth flagging.
  for (const id of PROVIDER_IDS) {
    const url = cards[id].url?.value.trim();
    const validation = url ? validateBaseUrl(url) : null;
    showUrlError(id, validation && !validation.ok ? validation.reason : null);
  }
  if (!checkConnection(next.transcription.provider, transcriptionProviderError)) {
    setStatus(t("options.connectionMissing", { provider: t(PROVIDER_NAMES[next.transcription.provider]) }), "error");
    return;
  }
  if (!next.transcription.model) {
    setStatus(t("options.enterModel"), "error");
    modelInput.focus();
    return;
  }
  if (next.summary.provider !== "off") {
    if (!checkConnection(next.summary.provider, summaryProviderError)) {
      setStatus(t("options.connectionMissing", { provider: t(PROVIDER_NAMES[next.summary.provider as ProviderId]) }), "error");
      return;
    }
    if (!next.summary.model) {
      setStatus(t("options.enterSummaryModel"), "error");
      summaryModelInput.focus();
      return;
    }
  }

  // Must be the first await so Chrome still sees the click as a user gesture.
  const patterns = requiredHostPatterns(next);
  const granted = await requestHostAccess(patterns);
  const previousPatterns = requiredHostPatterns(saved);
  const languageChanged = next.language !== saved.language;

  await saveSettings(next);
  saved = await loadSettings();

  // Do not keep access to hosts that are no longer used.
  const unused = previousPatterns.filter((pattern) => !patterns.includes(pattern));
  if (unused.length > 0) await chrome.permissions.remove({ origins: unused }).catch(() => false);

  const hosts = usedHosts(saved);
  setLanguage(resolveLanguage(saved.language));
  const message = granted ? t("options.saved", { host: hosts }) : t("options.savedNoAccess", { host: hosts });
  if (languageChanged) {
    try {
      sessionStorage.setItem(STATUS_KEY, JSON.stringify({ message, tone: granted ? "ok" : "warn" }));
    } catch {
      // Without session storage the status is just not shown after the reload.
    }
    location.reload();
    return;
  }
  fill(saved);
  setStatus(message, granted ? "ok" : "warn");
});

grantButton.addEventListener("click", async () => {
  const patterns = requiredHostPatterns(saved);
  const granted = await requestHostAccess(patterns);
  const hosts = usedHosts(saved);
  setStatus(granted ? t("options.accessGranted", { host: hosts }) : t("options.accessDenied"), granted ? "ok" : "warn");
  await refreshHostInfo();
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
  if (saved.summary.provider === "off") {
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

transcriptionProvider.addEventListener("change", () => {
  applyModelDefault(modelInput, currentTranscriptionProvider(), "transcription");
  refresh();
});
summaryProvider.addEventListener("change", () => {
  applyModelDefault(summaryModelInput, currentSummaryProvider(), "summary");
  refresh();
});
for (const input of [modelInput, summaryModelInput]) input.addEventListener("input", () => void refreshHostInfo());
chrome.permissions.onAdded.addListener(() => void refreshHostInfo());
chrome.permissions.onRemoved.addListener(() => void refreshHostInfo());

async function init(): Promise<void> {
  saved = await loadSettings();
  setLanguage(resolveLanguage(saved.language));
  applyI18n();
  buildConnectionCards();
  fill(saved);
  try {
    const pending = sessionStorage.getItem(STATUS_KEY);
    sessionStorage.removeItem(STATUS_KEY);
    if (pending) {
      const { message, tone } = JSON.parse(pending) as { message: string; tone: "ok" | "warn" };
      setStatus(message, tone);
    }
  } catch {
    // No session storage: nothing to restore.
  }
  if (location.hash === "#permission") {
    hostInfo.classList.add("highlight");
    hostInfo.scrollIntoView({ block: "center" });
    if (!grantButton.hidden) grantButton.focus();
  } else if (!isConnectionReady(saved.connections[saved.transcription.provider])) {
    openConnection(saved.transcription.provider, PROVIDER_PRESETS[saved.transcription.provider].fixedBaseUrl ? "key" : "url");
  }
}

void init();
