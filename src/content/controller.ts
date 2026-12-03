/**
 * Per-message transcription state, keyed by WhatsApp's message id rather than
 * by DOM node. Re-rendered rows, chat switches and reloaded messages therefore
 * always find the state of their own message, and a message never has more
 * than one request in flight. A transcript is kept, so a later summary request
 * sends only the text and never uploads the audio again.
 */
import {
  assertWithinSizeLimit,
  filenameForMimeType,
  uploadMimeType,
} from "../shared/audio";
import { type ErrorInfo, toErrorInfo } from "../shared/errors";
import type { UploadConfig } from "../shared/messages";

export type Phase = "transcribe" | "summarize";

export type MessageState =
  | { status: "loading"; phase: Phase; text?: string }
  | { status: "done"; text: string; summary?: string }
  /** `text` survives a failed summary; `summarize` tells a retry what was asked for. */
  | { status: "error"; error: ErrorInfo; text?: string; summarize: boolean };

export interface UploadRequest {
  requestKey: string;
  audio: Blob;
  mimeType: string;
  filename: string;
  isConvertedWav: boolean;
}

export interface TranscriptionDeps {
  preflight(): Promise<UploadConfig>;
  fetchAudio(messageId: string): Promise<{ data: ArrayBuffer; mimeType: string }>;
  convertToWav(data: ArrayBuffer): Promise<Blob>;
  upload(request: UploadRequest): Promise<string>;
  summarize(requestKey: string, transcript: string): Promise<string>;
}

export interface StartOptions {
  forceWav?: boolean;
  /** Also summarise; an existing transcript is reused. */
  summarize?: boolean;
}

export class TranscriptionController {
  private readonly states = new Map<string, MessageState>();
  private readonly listeners = new Set<(messageId: string) => void>();

  constructor(
    private readonly deps: TranscriptionDeps,
    /** Transcripts are kept in memory only; old ones are dropped beyond this count. */
    private readonly maxEntries = 200,
  ) {}

  get(messageId: string): MessageState | undefined {
    return this.states.get(messageId);
  }

  isBusy(messageId: string): boolean {
    return this.states.get(messageId)?.status === "loading";
  }

  subscribe(listener: (messageId: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Transcribes and, if asked, summarises a message. Returns null when nothing
   * starts: a request is already running, or the result already exists.
   */
  start(messageId: string, options: StartOptions = {}): Promise<void> | null {
    const current = this.states.get(messageId);
    if (current?.status === "loading") return null;
    const wantSummary = options.summarize === true;
    const transcript = current?.status === "done" || current?.status === "error" ? current.text : undefined;

    if (transcript !== undefined) {
      if (!wantSummary && current?.status === "done") return null;
      if (wantSummary && current?.status === "done" && current.summary) return null;
      if (wantSummary) return this.summarizeText(messageId, transcript);
    }
    this.set(messageId, { status: "loading", phase: "transcribe" });
    return this.run(messageId, options, wantSummary);
  }

  private async run(messageId: string, options: StartOptions, wantSummary: boolean): Promise<void> {
    const text = await this.transcribe(messageId, options, wantSummary);
    if (text === null) return;
    if (wantSummary) await this.summarizeText(messageId, text);
    else this.set(messageId, { status: "done", text });
  }

  private async summarizeText(messageId: string, text: string): Promise<void> {
    this.set(messageId, { status: "loading", phase: "summarize", text });
    try {
      const summary = await this.deps.summarize(messageId, text);
      this.set(messageId, { status: "done", text, summary });
    } catch (error) {
      this.set(messageId, { status: "error", error: { ...toErrorInfo(error), stage: "summary" }, text, summarize: true });
    }
  }

  /** The transcript, or null after storing the error state. */
  private async transcribe(messageId: string, options: StartOptions, wantSummary: boolean): Promise<string | null> {
    let usedWav = false;
    try {
      const config = await this.deps.preflight();
      const audio = await this.deps.fetchAudio(messageId);
      usedWav = options.forceWav === true || config.uploadFormat === "wav";

      let blob: Blob;
      let mimeType: string;
      let filename: string;
      if (usedWav) {
        blob = await this.deps.convertToWav(audio.data);
        mimeType = "audio/wav";
        filename = "voice-message.wav";
      } else {
        mimeType = uploadMimeType(audio.mimeType);
        blob = new Blob([audio.data], { type: mimeType });
        filename = filenameForMimeType(mimeType);
      }
      assertWithinSizeLimit(blob.size, config.maxFileSizeBytes);

      return await this.deps.upload({
        requestKey: messageId,
        audio: blob,
        mimeType,
        filename,
        isConvertedWav: usedWav,
      });
    } catch (error) {
      const info = toErrorInfo(error);
      this.set(messageId, {
        status: "error",
        error: info.code === "UNSUPPORTED_FORMAT" && usedWav ? { ...info, wavTried: true } : info,
        summarize: wantSummary,
      });
      return null;
    }
  }

  private set(messageId: string, state: MessageState): void {
    // Re-insert to keep Map order = recency for eviction.
    this.states.delete(messageId);
    this.states.set(messageId, state);
    this.evict();
    for (const listener of this.listeners) listener(messageId);
  }

  private evict(): void {
    for (const [id, state] of this.states) {
      if (this.states.size <= this.maxEntries) break;
      if (state.status !== "loading") this.states.delete(id);
    }
  }
}
