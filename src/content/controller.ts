/**
 * Per-message transcription state, keyed by WhatsApp's message id rather than
 * by DOM node. Re-rendered rows, chat switches and reloaded messages therefore
 * always find the state of their own message, and a message never has more
 * than one request in flight.
 */
import {
  assertWithinSizeLimit,
  filenameForMimeType,
  uploadMimeType,
} from "../shared/audio";
import { type ErrorInfo, toErrorInfo } from "../shared/errors";
import type { UploadConfig } from "../shared/messages";

export type MessageState =
  | { status: "loading" }
  | { status: "done"; text: string }
  | { status: "error"; error: ErrorInfo };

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
}

export interface StartOptions {
  forceWav?: boolean;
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

  /** Starts a transcription unless one is already running for this message. */
  start(messageId: string, options: StartOptions = {}): Promise<void> | null {
    if (this.isBusy(messageId)) return null;
    this.set(messageId, { status: "loading" });
    return this.run(messageId, options);
  }

  private async run(messageId: string, options: StartOptions): Promise<void> {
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

      const text = await this.deps.upload({
        requestKey: messageId,
        audio: blob,
        mimeType,
        filename,
        isConvertedWav: usedWav,
      });
      this.set(messageId, { status: "done", text });
    } catch (error) {
      const info = toErrorInfo(error);
      this.set(messageId, {
        status: "error",
        error: info.code === "UNSUPPORTED_FORMAT" && usedWav ? { ...info, wavTried: true } : info,
      });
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
