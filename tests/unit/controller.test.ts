import { describe, expect, test } from "bun:test";
import { type TranscriptionDeps, TranscriptionController, type UploadRequest } from "../../src/content/controller";
import { TranscriptionError } from "../../src/shared/errors";
import type { UploadConfig } from "../../src/shared/messages";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(overrides: Partial<TranscriptionDeps> = {}, config: Partial<UploadConfig> = {}) {
  const uploads: UploadRequest[] = [];
  const pendingUploads = new Map<string, ReturnType<typeof deferred<string>>>();
  const summaries: { key: string; transcript: string }[] = [];
  const pendingSummaries = new Map<string, ReturnType<typeof deferred<string>>>();
  const deps: TranscriptionDeps = {
    preflight: async () => ({ uploadFormat: "original", maxFileSizeBytes: 1024, apiHost: "api.example.com", ...config }),
    fetchAudio: async (id) => ({ data: new TextEncoder().encode(`audio:${id}`).buffer as ArrayBuffer, mimeType: "audio/ogg; codecs=opus" }),
    convertToWav: async () => new Blob([new Uint8Array(10)], { type: "audio/wav" }),
    upload: (request) => {
      uploads.push(request);
      const d = deferred<string>();
      pendingUploads.set(request.requestKey, d);
      return d.promise;
    },
    summarize: (key, transcript) => {
      summaries.push({ key, transcript });
      const d = deferred<string>();
      pendingSummaries.set(key, d);
      return d.promise;
    },
    ...overrides,
  };
  return { controller: new TranscriptionController(deps), uploads, pendingUploads, summaries, pendingSummaries };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("TranscriptionController", () => {
  test("double click starts only one upload", async () => {
    const { controller, uploads, pendingUploads } = setup();
    const first = controller.start("msg-a");
    expect(controller.start("msg-a")).toBeNull();
    await flush();
    expect(controller.start("msg-a")).toBeNull();
    expect(uploads).toHaveLength(1);
    pendingUploads.get("msg-a")!.resolve("Hallo");
    await first;
    expect(controller.get("msg-a")).toEqual({ status: "done", text: "Hallo" });
  });

  test("results resolving out of order stay with their own message", async () => {
    const { controller, pendingUploads } = setup();
    const a = controller.start("msg-a");
    const b = controller.start("msg-b");
    await flush();
    pendingUploads.get("msg-b")!.resolve("Text B");
    pendingUploads.get("msg-a")!.resolve("Text A");
    await Promise.all([a, b]);
    expect(controller.get("msg-a")).toEqual({ status: "done", text: "Text A" });
    expect(controller.get("msg-b")).toEqual({ status: "done", text: "Text B" });
  });

  test("uploads the original Ogg with .ogg name by default", async () => {
    const { controller, uploads, pendingUploads } = setup();
    const run = controller.start("msg-a");
    await flush();
    expect(uploads[0]).toMatchObject({ requestKey: "msg-a", mimeType: "audio/ogg", filename: "voice-message.ogg", isConvertedWav: false });
    pendingUploads.get("msg-a")!.resolve("x");
    await run;
  });

  test("forceWav converts before upload and marks repeated format errors", async () => {
    const { controller, uploads, pendingUploads } = setup();
    const run = controller.start("msg-a", { forceWav: true });
    await flush();
    expect(uploads[0]).toMatchObject({ mimeType: "audio/wav", filename: "voice-message.wav", isConvertedWav: true });
    pendingUploads.get("msg-a")!.reject(new TranscriptionError({ code: "UNSUPPORTED_FORMAT" }));
    await run;
    expect(controller.get("msg-a")).toEqual({ status: "error", error: { code: "UNSUPPORTED_FORMAT", wavTried: true }, summarize: false });
  });

  test("files above the limit are rejected before upload", async () => {
    const { controller, uploads } = setup({}, { maxFileSizeBytes: 4 });
    await controller.start("msg-a");
    expect(uploads).toHaveLength(0);
    expect(controller.get("msg-a")).toMatchObject({ status: "error", error: { code: "FILE_TOO_LARGE", limitBytes: 4 } });
  });

  test("audio retrieval failure is shown and a retry is possible", async () => {
    let attempts = 0;
    const { controller, uploads, pendingUploads } = setup({
      fetchAudio: async () => {
        attempts++;
        if (attempts === 1) throw new TranscriptionError({ code: "AUDIO_UNAVAILABLE" });
        return { data: new ArrayBuffer(3), mimeType: "audio/ogg" };
      },
    });
    await controller.start("msg-a");
    expect(controller.get("msg-a")).toMatchObject({ status: "error", error: { code: "AUDIO_UNAVAILABLE" } });
    const retry = controller.start("msg-a");
    await flush();
    pendingUploads.get("msg-a")!.resolve("ok");
    await retry;
    expect(uploads).toHaveLength(1);
    expect(controller.get("msg-a")).toEqual({ status: "done", text: "ok" });
  });

  test("notifies listeners with the message id", async () => {
    const { controller, pendingUploads } = setup();
    const seen: string[] = [];
    controller.subscribe((id) => seen.push(`${id}:${controller.get(id)?.status}`));
    const run = controller.start("msg-a");
    await flush();
    pendingUploads.get("msg-a")!.resolve("x");
    await run;
    expect(seen).toEqual(["msg-a:loading", "msg-a:done"]);
  });

  test("summarize transcribes first, then summarises the transcript", async () => {
    const { controller, uploads, pendingUploads, summaries, pendingSummaries } = setup();
    const run = controller.start("msg-a", { summarize: true });
    await flush();
    expect(controller.get("msg-a")).toEqual({ status: "loading", phase: "transcribe" });
    pendingUploads.get("msg-a")!.resolve("Komm um acht.");
    await flush();
    expect(controller.get("msg-a")).toEqual({ status: "loading", phase: "summarize", text: "Komm um acht." });
    expect(summaries).toEqual([{ key: "msg-a", transcript: "Komm um acht." }]);
    pendingSummaries.get("msg-a")!.resolve("Treffen um **20 Uhr**.");
    await run;
    expect(uploads).toHaveLength(1);
    expect(controller.get("msg-a")).toEqual({ status: "done", text: "Komm um acht.", summary: "Treffen um **20 Uhr**." });
  });

  test("summarising an existing transcript does not upload the audio again", async () => {
    const { controller, uploads, pendingUploads, pendingSummaries } = setup();
    const first = controller.start("msg-a");
    await flush();
    pendingUploads.get("msg-a")!.resolve("Text");
    await first;
    expect(controller.start("msg-a")).toBeNull();
    const second = controller.start("msg-a", { summarize: true });
    expect(controller.start("msg-a", { summarize: true })).toBeNull();
    pendingSummaries.get("msg-a")!.resolve("Kurz");
    await second;
    expect(uploads).toHaveLength(1);
    expect(controller.get("msg-a")).toEqual({ status: "done", text: "Text", summary: "Kurz" });
    expect(controller.start("msg-a", { summarize: true })).toBeNull();
  });

  test("a failed summary keeps the transcript and retries only the summary", async () => {
    const { controller, uploads, pendingUploads, summaries, pendingSummaries } = setup();
    const run = controller.start("msg-a", { summarize: true });
    await flush();
    pendingUploads.get("msg-a")!.resolve("Text");
    await flush();
    pendingSummaries.get("msg-a")!.reject(new TranscriptionError({ code: "MODEL_NOT_FOUND" }));
    await run;
    expect(controller.get("msg-a")).toEqual({
      status: "error",
      error: { code: "MODEL_NOT_FOUND", stage: "summary" },
      text: "Text",
      summarize: true,
    });
    const retry = controller.start("msg-a", { summarize: true });
    pendingSummaries.get("msg-a")!.resolve("Kurz");
    await retry;
    expect(uploads).toHaveLength(1);
    expect(summaries).toHaveLength(2);
    expect(controller.get("msg-a")).toMatchObject({ status: "done", summary: "Kurz" });
  });

  test("a failed transcription remembers that a summary was asked for", async () => {
    const { controller, pendingUploads } = setup();
    const run = controller.start("msg-a", { summarize: true });
    await flush();
    pendingUploads.get("msg-a")!.reject(new TranscriptionError({ code: "RATE_LIMITED" }));
    await run;
    expect(controller.get("msg-a")).toEqual({ status: "error", error: { code: "RATE_LIMITED" }, summarize: true });
  });
});
