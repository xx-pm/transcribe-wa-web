import { WAV_SAMPLE_RATE, bytesToBase64, encodeWav } from "../shared/audio";
import { describeError, toErrorInfo } from "../shared/errors";
import { callBackground } from "../shared/messages";
import {
  type Settings,
  apiHost,
  deleteApiKey,
  hostPermissionPattern,
  loadSettings,
  saveSettings,
  transcriptionEndpoint,
  validateBaseUrl,
} from "../shared/settings";

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
}

const form = $<HTMLFormElement>("settings");
const baseUrlInput = $<HTMLInputElement>("baseUrl");
const baseUrlError = $<HTMLParagraphElement>("baseUrlError");
const endpoint = $<HTMLElement>("endpoint");
const hostInfo = $<HTMLDivElement>("hostInfo");
const hostName = $<HTMLElement>("hostName");
const permissionState = $<HTMLParagraphElement>("permissionState");
const grantButton = $<HTMLButtonElement>("grant");
const apiKeyInput = $<HTMLInputElement>("apiKey");
const toggleKey = $<HTMLButtonElement>("toggleKey");
const keyState = $<HTMLParagraphElement>("keyState");
const modelInput = $<HTMLInputElement>("model");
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

function keyHint(settings: Settings): string {
  return settings.apiKey
    ? `Ein API-Key ist gespeichert (endet auf …${settings.apiKey.slice(-4)}). Zum Ersetzen neuen Key eingeben, leer lassen zum Beibehalten.`
    : "Noch kein API-Key gespeichert. Er bleibt lokal in diesem Chrome-Profil und geht nur an den API-Host.";
}

function fill(settings: Settings): void {
  baseUrlInput.value = settings.baseUrl;
  apiKeyInput.value = "";
  apiKeyInput.placeholder = settings.apiKey ? "•••••••• gespeichert" : "sk-…";
  keyState.textContent = keyHint(settings);
  deleteKeyButton.disabled = !settings.apiKey;
  modelInput.value = settings.model;
  uploadFormat.value = settings.uploadFormat;
  maxFileSizeMb.value = String(settings.maxFileSizeMb);
  timeoutSec.value = String(settings.timeoutSec);
}

function readForm(): Settings {
  return {
    baseUrl: baseUrlInput.value.trim(),
    apiKey: apiKeyInput.value.trim() || saved.apiKey,
    model: modelInput.value.trim(),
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
  const granted = await chrome.permissions.contains({ origins: [hostPermissionPattern(baseUrlInput.value)] });
  permissionState.textContent = granted
    ? "Chrome hat den Zugriff auf diesen Host freigegeben."
    : "Chrome hat den Zugriff auf diesen Host noch nicht freigegeben. Er wird beim Speichern angefragt.";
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
  if (!next.apiKey) {
    setStatus("Bitte einen API-Key eingeben.", "error");
    apiKeyInput.focus();
    return;
  }
  if (!next.model) {
    setStatus("Bitte eine Modell-ID eingeben.", "error");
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
    setStatus(`Gespeichert. Audiodateien werden an ${host} gesendet.`, "ok");
  } else {
    setStatus(
      `Gespeichert, aber Chrome hat den Zugriff auf ${host} nicht freigegeben. Ohne Freigabe ist keine Transkription möglich.`,
      "warn",
    );
  }
  await refreshHostInfo();
});

grantButton.addEventListener("click", async () => {
  const granted = await requestHostAccess(saved.baseUrl);
  setStatus(
    granted ? `Zugriff auf ${apiHost(saved.baseUrl)} freigegeben.` : "Zugriff wurde nicht freigegeben.",
    granted ? "ok" : "warn",
  );
  await refreshHostInfo();
});

toggleKey.addEventListener("click", () => {
  const show = apiKeyInput.type === "password";
  apiKeyInput.type = show ? "text" : "password";
  toggleKey.textContent = show ? "Verbergen" : "Anzeigen";
  toggleKey.setAttribute("aria-pressed", String(show));
});

deleteKeyButton.addEventListener("click", async () => {
  if (!confirm("Gespeicherten API-Key wirklich löschen?")) return;
  await deleteApiKey();
  saved = await loadSettings();
  fill(saved);
  setStatus("API-Key gelöscht.", "ok");
});

testButton.addEventListener("click", async () => {
  if (isDirty()) {
    setStatus("Bitte die Änderungen zuerst speichern.", "warn");
    return;
  }
  testButton.disabled = true;
  setStatus("Verbindung wird getestet …");
  // One second of silence: checks URL, key, model and access without real audio.
  const silence = new Uint8Array(encodeWav(new Float32Array(WAV_SAMPLE_RATE), WAV_SAMPLE_RATE));
  try {
    await callBackground({ type: "preflight" });
    await callBackground({
      type: "transcribe",
      requestKey: "connection-test",
      audioBase64: bytesToBase64(silence),
      mimeType: "audio/wav",
      filename: "connection-test.wav",
      isConvertedWav: true,
    });
    setStatus("Verbindung funktioniert.", "ok");
  } catch (error) {
    const info = toErrorInfo(error);
    if (info.code === "EMPTY_RESULT") {
      setStatus("Verbindung funktioniert (in der Stille wurde erwartungsgemäß kein Text erkannt).", "ok");
    } else {
      const { message } = describeError(info);
      setStatus(info.detail && info.code !== "PERMISSION_MISSING" ? `${message} (${info.detail})` : message, "error");
    }
  } finally {
    testButton.disabled = false;
  }
});

baseUrlInput.addEventListener("input", () => {
  showBaseUrlError(null);
  void refreshHostInfo();
});
chrome.permissions.onAdded.addListener(() => void refreshHostInfo());
chrome.permissions.onRemoved.addListener(() => void refreshHostInfo());

async function init(): Promise<void> {
  saved = await loadSettings();
  fill(saved);
  await refreshHostInfo();
  if (location.hash === "#permission") {
    hostInfo.classList.add("highlight");
    hostInfo.scrollIntoView({ block: "center" });
    if (!grantButton.hidden) grantButton.focus();
  } else if (!saved.baseUrl) {
    baseUrlInput.focus();
  }
}

void init();
