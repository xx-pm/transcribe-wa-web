/**
 * Manual fallback: transcribe a saved audio file. Same pipeline as in WhatsApp
 * Web (preflight → optional WAV conversion → size check → service worker).
 */
import { bytesToBase64, convertToWav } from "../shared/audio";
import { type ErrorInfo, describeError, formatFileSize } from "../shared/errors";
import { callBackground } from "../shared/messages";
import { type MessageState, TranscriptionController } from "../content/controller";

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
}

const isTab = new URLSearchParams(location.search).get("view") === "tab";
document.body.classList.toggle("tab", isTab);
$("openTab").hidden = isTab;

const fileInput = $<HTMLInputElement>("file");
const drop = $<HTMLLabelElement>("drop");
const dropLabel = $<HTMLSpanElement>("dropLabel");
const startButton = $<HTMLButtonElement>("start");
const progress = $<HTMLElement>("progress");
const result = $<HTMLElement>("result");
const transcript = $<HTMLParagraphElement>("transcript");
const copyButton = $<HTMLButtonElement>("copy");
const errorBox = $<HTMLElement>("error");
const errorMessage = $<HTMLParagraphElement>("errorMessage");
const errorDetail = $<HTMLParagraphElement>("errorDetail");
const errorAction = $<HTMLButtonElement>("errorAction");
const errorRetry = $<HTMLButtonElement>("errorRetry");

let selectedFile: File | null = null;
let currentKey: string | null = null;

const controller = new TranscriptionController({
  preflight: () => callBackground({ type: "preflight" }),
  fetchAudio: async () => {
    if (!selectedFile) throw new Error("Keine Datei ausgewählt");
    return { data: await selectedFile.arrayBuffer(), mimeType: selectedFile.type || "audio/ogg" };
  },
  convertToWav,
  upload: async (request) => {
    const bytes = new Uint8Array(await request.audio.arrayBuffer());
    const { text } = await callBackground({
      type: "transcribe",
      requestKey: request.requestKey,
      audioBase64: bytesToBase64(bytes),
      mimeType: request.mimeType,
      filename: request.mimeType === "audio/wav" ? request.filename : (selectedFile?.name ?? request.filename),
      isConvertedWav: request.isConvertedWav,
    });
    return text;
  },
});

controller.subscribe((key) => {
  if (key === currentKey) render(controller.get(key));
});

function fileKey(file: File): string {
  return `manual:${file.name}:${file.size}:${file.lastModified}`;
}

function render(state: MessageState | undefined): void {
  progress.hidden = state?.status !== "loading";
  result.hidden = state?.status !== "done";
  errorBox.hidden = state?.status !== "error";
  startButton.disabled = !selectedFile || state?.status === "loading";
  if (state?.status === "done") transcript.textContent = state.text;
  if (state?.status === "error") renderError(state.error);
}

let pendingAction: (() => void) | null = null;

function renderError(error: ErrorInfo): void {
  const { message, action, actionLabel } = describeError(error);
  errorMessage.textContent = message;
  errorDetail.textContent = error.code === "PERMISSION_MISSING" ? "" : (error.detail ?? "");
  errorDetail.hidden = !errorDetail.textContent;

  pendingAction = null;
  errorAction.hidden = true;
  errorRetry.hidden = true;
  if (action === "open-settings") {
    pendingAction = () => openOptions(error.code === "PERMISSION_MISSING");
    errorRetry.hidden = false;
  } else if (action === "retry") {
    pendingAction = () => start();
  } else if (action === "retry-as-wav") {
    pendingAction = () => start(true);
  }
  if (pendingAction && actionLabel) {
    errorAction.textContent = actionLabel;
    errorAction.hidden = false;
  }
}

function selectFile(file: File | undefined): void {
  if (!file) return;
  selectedFile = file;
  currentKey = fileKey(file);
  dropLabel.textContent = `${file.name} (${formatFileSize(file.size)})`;
  render(controller.get(currentKey));
}

function start(forceWav = false): void {
  if (!selectedFile || !currentKey) return;
  controller.start(currentKey, { forceWav });
}

function openOptions(permission = false): void {
  void callBackground({ type: "openOptions", section: permission ? "permission" : undefined });
}

fileInput.addEventListener("change", () => selectFile(fileInput.files?.[0]));
drop.addEventListener("dragover", (event) => {
  event.preventDefault();
  drop.classList.add("dragover");
});
drop.addEventListener("dragleave", () => drop.classList.remove("dragover"));
drop.addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("dragover");
  selectFile(event.dataTransfer?.files[0]);
});

startButton.addEventListener("click", () => start());
errorAction.addEventListener("click", () => pendingAction?.());
errorRetry.addEventListener("click", () => start());
copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(transcript.textContent ?? "");
    copyButton.textContent = "Kopiert";
  } catch {
    copyButton.textContent = "Kopieren nicht möglich";
  }
  setTimeout(() => (copyButton.textContent = "Kopieren"), 2000);
});
$("openOptions").addEventListener("click", () => openOptions());
$("setup").addEventListener("click", () => openOptions());
$("openTab").addEventListener("click", () => {
  void callBackground({ type: "openManualFallback" });
  window.close();
});

async function init(): Promise<void> {
  const config = $<HTMLParagraphElement>("config");
  try {
    const upload = await callBackground({ type: "preflight" });
    config.textContent = `Audio wird gesendet an ${upload.apiHost}.`;
  } catch (error) {
    const info = (error as { info?: ErrorInfo }).info;
    if (info?.code === "NOT_CONFIGURED") {
      $("notConfigured").hidden = false;
    } else if (info) {
      config.textContent = describeError(info).message;
    }
  }
  render(undefined);
}

void init();
