/**
 * POST to the configured OpenAI-compatible service with a timeout. Shared by
 * transcription and summary so both report timeouts and unreachable servers
 * the same way.
 */
import { TranscriptionError } from "./errors";
import { t } from "./i18n";
import { apiHost, isLocalBaseUrl } from "./settings";

export interface ServiceRequest {
  baseUrl: string;
  url: string;
  apiKey: string;
  body: BodyInit;
  contentType?: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

export interface ServiceResponse {
  ok: boolean;
  status: number;
  headers: Headers;
  bodyText: string;
}

export async function postToService(request: ServiceRequest): Promise<ServiceResponse> {
  const fetchImpl = request.fetchImpl ?? fetch;
  const headers: Record<string, string> = {};
  // Local servers often run without a key; an empty Bearer token would confuse some of them.
  if (request.apiKey) headers.Authorization = `Bearer ${request.apiKey}`;
  if (request.contentType) headers["Content-Type"] = request.contentType;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, request.timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetchImpl(request.url, {
        method: "POST",
        headers,
        body: request.body,
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store",
      });
    } catch (error) {
      if (timedOut) throw new TranscriptionError({ code: "TIMEOUT" });
      throw new TranscriptionError({
        code: "NETWORK",
        // A refused connection to localhost almost always means the server is not running.
        detail: isLocalBaseUrl(request.baseUrl)
          ? t("detail.localServerDown", { host: apiHost(request.baseUrl) })
          : error instanceof Error
            ? error.message
            : String(error),
      });
    }
    try {
      return { ok: response.ok, status: response.status, headers: response.headers, bodyText: await response.text() };
    } catch (error) {
      if (timedOut) throw new TranscriptionError({ code: "TIMEOUT" });
      throw new TranscriptionError({ code: "NETWORK", detail: String(error) });
    }
  } finally {
    clearTimeout(timer);
  }
}
