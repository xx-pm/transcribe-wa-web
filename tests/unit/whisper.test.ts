import { describe, expect, test } from "bun:test";
import { TranscriptionError } from "../../src/shared/errors";
import { mapHttpError, parseTranscriptionResponse, transcribe } from "../../src/shared/whisper";

function captureFetch(response: Response | (() => Promise<Response>)) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return typeof response === "function" ? response() : response;
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

async function errorOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(TranscriptionError);
    return (error as TranscriptionError).info;
  }
  throw new Error("expected rejection");
}

const base = {
  apiKey: "sk-test",
  model: "whisper-large-v3",
  audio: new Blob([new Uint8Array([1, 2, 3])], { type: "audio/ogg" }),
  filename: "voice-message.ogg",
  timeoutMs: 1000,
};

describe("transcribe", () => {
  test("sends no Authorization header without a key (local server)", async () => {
    const { calls, fetchImpl } = captureFetch(Response.json({ text: "Hallo" }));
    await transcribe({ ...base, apiKey: "", baseUrl: "http://localhost:8000/v1", fetchImpl });
    expect(calls[0]!.url).toBe("http://localhost:8000/v1/audio/transcriptions");
    expect(calls[0]!.init.headers).toEqual({});
  });

  test("a refused local connection points to the local server", async () => {
    const fetchImpl = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const info = await errorOf(transcribe({ ...base, apiKey: "", baseUrl: "http://localhost:8000/v1", fetchImpl }));
    expect(info.code).toBe("NETWORK");
    expect(info.detail).toContain("localhost:8000");
  });

  test("posts multipart form with file, model and response_format to {baseUrl}/audio/transcriptions", async () => {
    const { calls, fetchImpl } = captureFetch(Response.json({ text: " Hallo Welt " }));
    const text = await transcribe({ ...base, baseUrl: "https://api.example.com/v1/", fetchImpl });

    expect(text).toBe("Hallo Welt");
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe("https://api.example.com/v1/audio/transcriptions");
    expect(call.init.method).toBe("POST");
    expect((call.init.headers as Record<string, string>).Authorization).toBe("Bearer sk-test");
    const form = call.init.body as FormData;
    expect(form.get("model")).toBe("whisper-large-v3");
    expect(form.get("response_format")).toBe("json");
    expect(form.has("language")).toBe(false);
    const file = form.get("file") as File;
    expect(file.name).toBe("voice-message.ogg");
    expect(file.size).toBe(3);
  });

  test("maps 401 to INVALID_API_KEY", async () => {
    const { fetchImpl } = captureFetch(
      Response.json({ error: { message: "Incorrect API key provided" } }, { status: 401 }),
    );
    const info = await errorOf(transcribe({ ...base, baseUrl: "https://api.example.com/v1", fetchImpl }));
    expect(info.code).toBe("INVALID_API_KEY");
    expect(info.detail).toContain("Incorrect API key");
  });

  test("maps 429 with Retry-After to RATE_LIMITED", async () => {
    const { fetchImpl } = captureFetch(
      new Response("{}", { status: 429, headers: { "Retry-After": "12" } }),
    );
    const info = await errorOf(transcribe({ ...base, baseUrl: "https://api.example.com/v1", fetchImpl }));
    expect(info).toMatchObject({ code: "RATE_LIMITED", retryAfterSec: 12 });
  });

  test("aborts after the timeout and reports TIMEOUT", async () => {
    const fetchImpl = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })) as unknown as typeof fetch;
    const info = await errorOf(
      transcribe({ ...base, timeoutMs: 20, baseUrl: "https://api.example.com/v1", fetchImpl }),
    );
    expect(info.code).toBe("TIMEOUT");
  });

  test("network failure becomes NETWORK", async () => {
    const fetchImpl = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const info = await errorOf(transcribe({ ...base, baseUrl: "https://api.example.com/v1", fetchImpl }));
    expect(info.code).toBe("NETWORK");
  });
});

describe("parseTranscriptionResponse", () => {
  test("rejects empty text", () => {
    expect(() => parseTranscriptionResponse('{"text":"   "}')).toThrow("EMPTY_RESULT");
  });
  test("rejects non-JSON and missing text", () => {
    expect(() => parseTranscriptionResponse("<html>")).toThrow("BAD_RESPONSE");
    expect(() => parseTranscriptionResponse('{"result":"x"}')).toThrow("BAD_RESPONSE");
    expect(() => parseTranscriptionResponse('{"text":42}')).toThrow("BAD_RESPONSE");
  });
});

describe("mapHttpError", () => {
  const h = new Headers();
  test.each([
    [400, '{"error":{"message":"Invalid file format. Supported formats: [flac, mp3, wav]"}}', "UNSUPPORTED_FORMAT"],
    [400, '{"error":{"message":"could not decode audio"}}', "UNSUPPORTED_FORMAT"],
    [415, "", "UNSUPPORTED_FORMAT"],
    [400, '{"error":{"message":"The model `foo` does not exist"}}', "MODEL_NOT_FOUND"],
    [404, '{"error":{"message":"model_not_found"}}', "MODEL_NOT_FOUND"],
    [404, "Not Found", "ENDPOINT_NOT_FOUND"],
    [413, "", "FILE_TOO_LARGE"],
    [400, '{"error":{"message":"Maximum content size limit (26214400) exceeded"}}', "FILE_TOO_LARGE"],
    [400, '{"error":{"message":"something else"}}', "BAD_REQUEST"],
    [403, "", "INVALID_API_KEY"],
    [504, "", "TIMEOUT"],
    [502, "", "SERVER"],
  ])("HTTP %i %s → %s", (status, body, code) => {
    expect(mapHttpError(status, body, h, false).code).toBe(code as never);
  });

  test("marks format errors of converted WAV uploads", () => {
    expect(mapHttpError(415, "", h, true)).toMatchObject({ code: "UNSUPPORTED_FORMAT", wavTried: true });
  });
});
