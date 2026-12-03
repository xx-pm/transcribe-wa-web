/**
 * Error model shared by all extension contexts. Errors cross context boundaries
 * (page → content script → service worker) as plain `ErrorInfo` objects, so the
 * class is only a convenience for throwing inside one context.
 */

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
  return `${(bytes / MB).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`;
}

/** Human-readable size; small files in KB so they don't show as "0 MB". */
export function formatFileSize(bytes: number): string {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("de-DE")} KB`;
  return formatMegabytes(bytes);
}

/** User-facing German message and the matching follow-up action for an error. */
export function describeError(info: ErrorInfo): ErrorPresentation {
  if (info.stage === "summary") {
    const summary = describeSummaryError(info);
    if (summary) return summary;
  }
  switch (info.code) {
    case "SUMMARY_NOT_CONFIGURED":
      return {
        message: "Für Zusammenfassungen ist noch kein Modell eingestellt.",
        action: "open-settings",
        actionLabel: "Einstellungen öffnen",
      };
    case "NOT_CONFIGURED":
      return {
        message: "Bitte zuerst den Transkriptionsdienst in den Einstellungen einrichten.",
        action: "open-settings",
        actionLabel: "Einstellungen öffnen",
      };
    case "PERMISSION_MISSING":
      return {
        message: `Chrome hat den Zugriff auf ${info.detail ?? "den API-Host"} noch nicht freigegeben.`,
        action: "open-settings",
        actionLabel: "Zugriff freigeben",
      };
    case "INVALID_API_KEY":
      return {
        message: "Der Dienst hat den API-Key abgelehnt.",
        action: "open-settings",
        actionLabel: "API-Key prüfen",
      };
    case "RATE_LIMITED":
      return {
        message: info.retryAfterSec
          ? `Rate-Limit des Dienstes erreicht. Bitte in etwa ${info.retryAfterSec} s erneut versuchen.`
          : "Rate-Limit des Dienstes erreicht. Bitte kurz warten und erneut versuchen.",
        action: "retry",
        actionLabel: "Erneut versuchen",
      };
    case "TIMEOUT":
      return {
        message: "Der Dienst hat nicht rechtzeitig geantwortet.",
        action: "retry",
        actionLabel: "Erneut versuchen",
      };
    case "UNSUPPORTED_FORMAT":
      return info.wavTried
        ? {
            message: "Der Dienst lehnt das Audioformat ab, auch als WAV.",
            action: "open-settings",
            actionLabel: "Einstellungen prüfen",
          }
        : {
            message: "Der Dienst unterstützt das Audioformat Ogg/Opus nicht.",
            action: "retry-as-wav",
            actionLabel: "Als WAV senden",
          };
    case "FILE_TOO_LARGE":
      return {
        message:
          info.sizeBytes !== undefined && info.limitBytes !== undefined
            ? `Die Audiodatei ist ${formatMegabytes(info.sizeBytes)} groß, erlaubt sind höchstens ${formatMegabytes(info.limitBytes)}.`
            : "Die Audiodatei ist für den Dienst zu groß.",
        action: "none",
      };
    case "MODEL_NOT_FOUND":
      return {
        message: "Der Dienst kennt die eingestellte Modell-ID nicht.",
        action: "open-settings",
        actionLabel: "Modell-ID prüfen",
      };
    case "ENDPOINT_NOT_FOUND":
      return {
        message: "Unter der Base URL wurde kein Transkriptions-Endpunkt gefunden.",
        action: "open-settings",
        actionLabel: "Base URL prüfen",
      };
    case "BAD_REQUEST":
      return {
        message: "Der Dienst hat die Anfrage abgelehnt.",
        action: "open-settings",
        actionLabel: "Einstellungen prüfen",
      };
    case "NETWORK":
      return {
        message: "Der Dienst ist nicht erreichbar. Bitte Internetverbindung und Base URL prüfen.",
        action: "retry",
        actionLabel: "Erneut versuchen",
      };
    case "SERVER":
      return {
        message: "Beim Dienst ist ein Fehler aufgetreten.",
        action: "retry",
        actionLabel: "Erneut versuchen",
      };
    case "EMPTY_RESULT":
      return {
        message: "Der Dienst hat keinen Text erkannt.",
        action: "retry",
        actionLabel: "Erneut versuchen",
      };
    case "BAD_RESPONSE":
      return {
        message: "Der Dienst hat eine unerwartete Antwort geliefert.",
        action: "retry",
        actionLabel: "Erneut versuchen",
      };
    case "AUDIO_UNAVAILABLE":
      return {
        message:
          "Die Audiodatei dieser Nachricht ließ sich nicht eindeutig abrufen. Sie können sie herunterladen und über das Erweiterungssymbol manuell transkribieren.",
        action: "manual-fallback",
        actionLabel: "Datei manuell transkribieren",
      };
    case "CONVERSION_FAILED":
      return {
        message: "Die Audiodatei konnte nicht lokal in WAV umgewandelt werden.",
        action: "retry",
        actionLabel: "Erneut versuchen",
      };
    case "EXTENSION_RELOADED":
      return {
        message: "Die Erweiterung wurde neu geladen. Bitte WhatsApp Web neu laden.",
        action: "reload-page",
        actionLabel: "Seite neu laden",
      };
    case "UNKNOWN":
      return {
        message: "Unbekannter Fehler bei der Transkription.",
        action: "retry",
        actionLabel: "Erneut versuchen",
      };
  }
}

/** Summary-specific wording where the transcription text would mislead. */
function describeSummaryError(info: ErrorInfo): ErrorPresentation | null {
  switch (info.code) {
    case "MODEL_NOT_FOUND":
      return {
        message: "Der Dienst kennt das Modell für Zusammenfassungen nicht.",
        action: "open-settings",
        actionLabel: "Modell prüfen",
      };
    case "ENDPOINT_NOT_FOUND":
      return {
        message: "Der Dienst bietet keinen Chat-Endpunkt (/chat/completions) für Zusammenfassungen.",
        action: "open-settings",
        actionLabel: "Einstellungen prüfen",
      };
    case "EMPTY_RESULT":
    case "BAD_RESPONSE":
      return {
        message: "Der Dienst hat keine brauchbare Zusammenfassung geliefert.",
        action: "retry",
        actionLabel: "Erneut versuchen",
      };
    case "UNKNOWN":
      return {
        message: "Unbekannter Fehler bei der Zusammenfassung.",
        action: "retry",
        actionLabel: "Erneut versuchen",
      };
    default:
      return null;
  }
}
