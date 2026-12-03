/**
 * Error model shared by all extension contexts. Errors cross context boundaries
 * (page → content script → service worker) as plain `ErrorInfo` objects, so the
 * class is only a convenience for throwing inside one context.
 */
import { type MessageKey, locale, t } from "./i18n";

export type ErrorCode =
  | "NOT_CONFIGURED"
  | "PERMISSION_MISSING"
  | "INVALID_API_KEY"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "UNSUPPORTED_FORMAT"
  | "FILE_TOO_LARGE"
  | "MODEL_NOT_FOUND"
  | "ENDPOINT_NOT_FOUND"
  | "BAD_REQUEST"
  | "NETWORK"
  | "SERVER"
  | "EMPTY_RESULT"
  | "BAD_RESPONSE"
  | "AUDIO_UNAVAILABLE"
  | "CONVERSION_FAILED"
  | "EXTENSION_RELOADED"
  | "SUMMARY_NOT_CONFIGURED"
  | "UNKNOWN";

export interface ErrorInfo {
  code: ErrorCode;
  /** Technical detail (provider message, HTTP status). Shown as secondary text. */
  detail?: string;
  retryAfterSec?: number;
  /** Set when the failed upload already was a locally converted WAV file. */
  wavTried?: boolean;
  /** For FILE_TOO_LARGE: actual and allowed size in bytes. */
  sizeBytes?: number;
  limitBytes?: number;
  /** Set when the error happened while summarising a transcript, not while transcribing. */
  stage?: "summary";
}

export class TranscriptionError extends Error {
  readonly info: ErrorInfo;

  constructor(info: ErrorInfo) {
    super(`${info.code}${info.detail ? `: ${info.detail}` : ""}`);
    this.name = "TranscriptionError";
    this.info = info;
  }
}

export function toErrorInfo(error: unknown): ErrorInfo {
  if (error instanceof TranscriptionError) return error.info;
  if (isErrorInfo(error)) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (/Extension context invalidated|Receiving end does not exist/i.test(message)) {
    return { code: "EXTENSION_RELOADED", detail: message };
  }
  return { code: "UNKNOWN", detail: message };
}

export function isErrorInfo(value: unknown): value is ErrorInfo {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { code?: unknown }).code === "string"
  );
}

export type ErrorAction =
  | "open-settings"
  | "retry"
  | "retry-as-wav"
  | "manual-fallback"
  | "reload-page"
  | "none";

export interface ErrorPresentation {
  message: string;
  action: ErrorAction;
  actionLabel?: string;
}

const MB = 1024 * 1024;

export function formatMegabytes(bytes: number): string {
  return `${(bytes / MB).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB`;
}

/** Human-readable size; small files in KB so they don't show as "0 MB". */
export function formatFileSize(bytes: number): string {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString(locale())} KB`;
  return formatMegabytes(bytes);
}

const retry = (key: MessageKey): ErrorPresentation => ({ message: t(key), action: "retry", actionLabel: t("retry") });
const settings = (key: MessageKey, label: MessageKey): ErrorPresentation => ({
  message: t(key),
  action: "open-settings",
  actionLabel: t(label),
});

/** User-facing message in the UI language and the matching follow-up action for an error. */
export function describeError(info: ErrorInfo): ErrorPresentation {
  if (info.stage === "summary") {
    const summary = describeSummaryError(info);
    if (summary) return summary;
  }
  switch (info.code) {
    case "SUMMARY_NOT_CONFIGURED":
      return settings("error.summaryNotConfigured", "openSettings");
    case "NOT_CONFIGURED":
      return settings("error.notConfigured", "openSettings");
    case "PERMISSION_MISSING":
      return {
        message: t("error.permissionMissing", { host: info.detail ?? t("error.permissionMissingHost") }),
        action: "open-settings",
        actionLabel: t("action.grantAccess"),
      };
    case "INVALID_API_KEY":
      return settings("error.invalidApiKey", "action.checkApiKey");
    case "RATE_LIMITED":
      return {
        message: info.retryAfterSec
          ? t("error.rateLimitedFor", { seconds: info.retryAfterSec })
          : t("error.rateLimited"),
        action: "retry",
        actionLabel: t("retry"),
      };
    case "TIMEOUT":
      return retry("error.timeout");
    case "UNSUPPORTED_FORMAT":
      return info.wavTried
        ? settings("error.unsupportedFormatWav", "action.checkSettings")
        : { message: t("error.unsupportedFormat"), action: "retry-as-wav", actionLabel: t("action.sendAsWav") };
    case "FILE_TOO_LARGE":
      return {
        message:
          info.sizeBytes !== undefined && info.limitBytes !== undefined
            ? t("error.fileTooLargeSized", {
                size: formatMegabytes(info.sizeBytes),
                limit: formatMegabytes(info.limitBytes),
              })
            : t("error.fileTooLarge"),
        action: "none",
      };
    case "MODEL_NOT_FOUND":
      return settings("error.modelNotFound", "action.checkModelId");
    case "ENDPOINT_NOT_FOUND":
      return settings("error.endpointNotFound", "action.checkBaseUrl");
    case "BAD_REQUEST":
      return settings("error.badRequest", "action.checkSettings");
    case "NETWORK":
      return retry("error.network");
    case "SERVER":
      return retry("error.server");
    case "EMPTY_RESULT":
      return retry("error.emptyResult");
    case "BAD_RESPONSE":
      return retry("error.badResponse");
    case "AUDIO_UNAVAILABLE":
      return {
        message: t("error.audioUnavailable"),
        action: "manual-fallback",
        actionLabel: t("action.manualFallback"),
      };
    case "CONVERSION_FAILED":
      return retry("error.conversionFailed");
    case "EXTENSION_RELOADED":
      return { message: t("error.extensionReloaded"), action: "reload-page", actionLabel: t("action.reloadPage") };
    case "UNKNOWN":
      return retry("error.unknown");
  }
}

/** Summary-specific wording where the transcription text would mislead. */
function describeSummaryError(info: ErrorInfo): ErrorPresentation | null {
  switch (info.code) {
    case "MODEL_NOT_FOUND":
      return settings("error.summaryModelNotFound", "action.checkModel");
    case "ENDPOINT_NOT_FOUND":
      return settings("error.summaryEndpointNotFound", "action.checkSettings");
    case "EMPTY_RESULT":
    case "BAD_RESPONSE":
      return retry("error.summaryBadResult");
    case "UNKNOWN":
      return retry("error.summaryUnknown");
    default:
      return null;
  }
}
