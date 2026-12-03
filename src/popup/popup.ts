/**
 * Manual fallback: transcribe a saved audio file. Same pipeline as in WhatsApp
 * Web (preflight → optional WAV conversion → size check → service worker).
 */
import { bytesToBase64, convertToWav } from "../shared/audio";
import { type ErrorInfo, describeError, formatFileSize } from "../shared/errors";
import { applyI18n, resolveLanguage, setLanguage, t } from "../shared/i18n";
import { renderMarkdown } from "../shared/markdown";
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
const startSummaryButton = $<HTMLButtonElement>("startSummary");
const progress = $<HTMLElement>("progress");
const progressText = $<HTMLElement>("progressText");
const result = $<HTMLElement>("result");
const summary = $<HTMLDivElement>("summary");
const transcript = $<HTMLParagraphElement>("transcript");
const resultLabel = $<HTMLSpanElement>("resultLabel");
const summarizeButton = $<HTMLButtonElement>("summarize");
const toggleTranscript = $<HTMLButtonElement>("toggleTranscript");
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
    if (!selectedFile) throw new Error(t("detail.noFileSelected"));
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
  summarize: async (requestKey, text) => {
    const response = await callBackground({ type: "summarize", requestKey, transcript: text });
    return response.summary;
  },
});

controller.subscribe((key) => {
  if (key === currentKey) render(controller.get(key));
});

function fileKey(file: File): string {
  return `manual:${file.name}:${file.size}:${file.lastModified}`;
}

/** What the copy button copies: the summary if there is one, else the transcript. */
let copyText = "";

function render(state: MessageState | undefined): void {
  const loading = state?.status === "loading";
  progress.hidden = !loading;
  if (loading) progressText.textContent = t(state.phase === "summarize" ? "summarizing" : "transcribing");
  errorBox.hidden = state?.status !== "error";
  startButton.disabled = startSummaryButton.disabled = !selectedFile || loading;

  const text = state && state.status !== "loading" ? state.text : undefined;
  const summaryText = state?.status === "done" ? state.summary : undefined;
  result.hidden = text === undefined;
  if (text !== undefined) {
    transcript.textContent = text;
    summary.hidden = summaryText === undefined;
    summary.replaceChildren(summaryText === undefined ? "" : renderMarkdown(summaryText));
    transcript.hidden = summaryText !== undefined;
    toggleTranscript.hidden = summaryText === undefined;
    toggleTranscript.setAttribute("aria-expanded", "false");
    summarizeButton.hidden = summaryText !== undefined || state?.status === "error";
    resultLabel.textContent = t(summaryText === undefined ? "transcript" : "summary");
    copyText = summaryText ?? text;
  }
  if (state?.status === "error") renderError(state.error, state.summarize);
}

let pendingAction: (() => void) | null = null;

function renderError(error: ErrorInfo, summarize: boolean): void {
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
    pendingAction = () => start(false, summarize);
  } else if (action === "retry-as-wav") {
    pendingAction = () => start(true, summarize);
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

function start(forceWav = false, summarize = false): void {
  if (!selectedFile || !currentKey) return;
  controller.start(currentKey, { forceWav, summarize });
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
startSummaryButton.addEventListener("click", () => start(false, true));
summarizeButton.addEventListener("click", () => start(false, true));
toggleTranscript.addEventListener("click", () => {
  transcript.hidden = !transcript.hidden;
  toggleTranscript.setAttribute("aria-expanded", String(!transcript.hidden));
});
errorAction.addEventListener("click", () => pendingAction?.());
errorRetry.addEventListener("click", () => {
  const state = currentKey ? controller.get(currentKey) : undefined;
  start(false, state?.status === "error" && state.summarize);
});
copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(copyText);
    copyButton.textContent = t("copied");
  } catch {
    copyButton.textContent = t("copyFailed");
  }
  setTimeout(() => (copyButton.textContent = t("copy")), 2000);
});
$("openOptions").addEventListener("click", () => openOptions());
$("setup").addEventListener("click", () => openOptions());
$("openTab").addEventListener("click", () => {
  void callBackground({ type: "openManualFallback" });
  window.close();
});

async function init(): Promise<void> {
  try {
    const stored = (await chrome.storage.local.get("settings")).settings as { language?: string } | undefined;
    setLanguage(resolveLanguage(stored?.language));
  } catch {
    // Storage unavailable: keep the browser language.
  }
  applyI18n();
  const config = $<HTMLParagraphElement>("config");
  try {
    const upload = await callBackground({ type: "preflight" });
    config.textContent = t("popup.sendingTo", { host: upload.apiHost });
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
