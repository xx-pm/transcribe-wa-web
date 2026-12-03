/**
 * Client for an OpenAI-compatible `POST {baseUrl}/audio/transcriptions` endpoint.
 * No `language` parameter is sent, so the service detects the spoken language and
 * returns the transcript in that language.
 */
import { type ErrorInfo, TranscriptionError } from "./errors";
import { apiHost, isLocalBaseUrl, transcriptionEndpoint } from "./settings";

export interface TranscribeParams {
  baseUrl: string;
  apiKey: string;
  model: string;
  audio: Blob;
  filename: string;
  timeoutMs: number;
  /** True when `audio` is a locally converted WAV file (affects error wording). */
  isConvertedWav?: boolean;
  fetchImpl?: typeof fetch;
}

export async function transcribe(params: TranscribeParams): Promise<string> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const form = new FormData();
  form.append("file", params.audio, params.filename);
  form.append("model", params.model);
  form.append("response_format", "json");

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, params.timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetchImpl(transcriptionEndpoint(params.baseUrl), {
        method: "POST",
        // Local servers often run without a key; an empty Bearer token would confuse some of them.
        headers: params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {},
        body: form,
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store",
      });
    } catch (error) {
      if (timedOut) throw new TranscriptionError({ code: "TIMEOUT" });
      throw new TranscriptionError({
        code: "NETWORK",
        // A refused connection to localhost almost always means the server is not running.
        detail: isLocalBaseUrl(params.baseUrl)
          ? `Unter ${apiHost(params.baseUrl)} antwortet kein Server. Läuft der lokale Whisper-Server?`
          : error instanceof Error
            ? error.message
            : String(error),
      });
    }

    let bodyText: string;
    try {
      bodyText = await response.text();
    } catch (error) {
      if (timedOut) throw new TranscriptionError({ code: "TIMEOUT" });
      throw new TranscriptionError({ code: "NETWORK", detail: String(error) });
    }

    if (!response.ok) {
      throw new TranscriptionError(
        mapHttpError(response.status, bodyText, response.headers, params.isConvertedWav ?? false),
      );
    }
    return parseTranscriptionResponse(bodyText);
  } finally {
    clearTimeout(timer);
  }
}

/** Extracts the transcript; empty or malformed bodies are errors. */
export function parseTranscriptionResponse(bodyText: string): string {
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    throw new TranscriptionError({ code: "BAD_RESPONSE", detail: truncate(bodyText) });
  }
  if (typeof body !== "object" || body === null || !("text" in body)) {
    throw new TranscriptionError({ code: "BAD_RESPONSE", detail: truncate(bodyText) });
  }
  const text = (body as { text: unknown }).text;
  if (typeof text !== "string") {
    throw new TranscriptionError({ code: "BAD_RESPONSE", detail: truncate(bodyText) });
  }
  const trimmed = text.trim();
  if (!trimmed) throw new TranscriptionError({ code: "EMPTY_RESULT" });
  return trimmed;
}

const MODEL_PATTERN = /model/i;
const SIZE_PATTERN = /too large|too big|maximum (content|file|upload)? ?size|exceeds|file size/i;
const FORMAT_PATTERN =
  /file format|audio format|unsupported|not supported|invalid file|could not (decode|process|read)|decod|codec|ffmpeg|unrecognized/i;

export function mapHttpError(
  status: number,
  bodyText: string,
  headers: Headers,
  isConvertedWav: boolean,
): ErrorInfo {
  const providerMessage = extractProviderMessage(bodyText);
  const detail = `HTTP ${status}${providerMessage ? `: ${providerMessage}` : ""}`;

  if (status === 401 || status === 403) return { code: "INVALID_API_KEY", detail };
  if (status === 429) {
    return { code: "RATE_LIMITED", detail, retryAfterSec: parseRetryAfter(headers) };
  }
  if (status === 413) return { code: "FILE_TOO_LARGE", detail };
  if (status === 415) return { code: "UNSUPPORTED_FORMAT", detail, wavTried: isConvertedWav };
  if (status === 408 || status === 504) return { code: "TIMEOUT", detail };
  if (status === 404) {
    return MODEL_PATTERN.test(providerMessage)
      ? { code: "MODEL_NOT_FOUND", detail }
      : { code: "ENDPOINT_NOT_FOUND", detail };
  }
  if (status === 400 || status === 422) {
    if (MODEL_PATTERN.test(providerMessage)) return { code: "MODEL_NOT_FOUND", detail };
    if (SIZE_PATTERN.test(providerMessage)) return { code: "FILE_TOO_LARGE", detail };
    if (FORMAT_PATTERN.test(providerMessage)) {
      return { code: "UNSUPPORTED_FORMAT", detail, wavTried: isConvertedWav };
    }
    return { code: "BAD_REQUEST", detail };
  }
  if (status >= 500) return { code: "SERVER", detail };
  return { code: "UNKNOWN", detail };
}

function extractProviderMessage(bodyText: string): string {
  if (!bodyText) return "";
  try {
    const body = JSON.parse(bodyText) as Record<string, unknown>;
    const error = body.error;
    if (typeof error === "string") return truncate(error);
    if (error && typeof error === "object") {
      const message = (error as Record<string, unknown>).message;
      if (typeof message === "string") return truncate(message);
    }
    for (const key of ["message", "detail"] as const) {
      const value = body[key];
      if (typeof value === "string") return truncate(value);
    }
    return truncate(bodyText);
  } catch {
    return truncate(bodyText);
  }
}

export function parseRetryAfter(headers: Headers): number | undefined {
  const raw = headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const date = Date.parse(raw);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

function truncate(text: string, max = 300): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)} …` : clean;
}
