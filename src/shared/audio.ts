/**
 * Audio helpers: local WAV conversion (no playback, decoding only), size checks
 * and binary transport encoding for chrome.runtime messages (JSON only).
 */
import { TranscriptionError } from "./errors";

/** Whisper resamples to 16 kHz internally, so a 16 kHz mono WAV loses nothing relevant. */
export const WAV_SAMPLE_RATE = 16_000;

/** Encodes mono float samples as 16-bit PCM WAV. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (const sample of samples) {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += bytesPerSample;
  }
  return buffer;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

export function mixToMono(channels: Float32Array[]): Float32Array {
  const first = channels[0];
  if (!first) return new Float32Array(0);
  if (channels.length === 1) return first;
  const mono = new Float32Array(first.length);
  for (const channel of channels) {
    for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) / channels.length;
  }
  return mono;
}

/**
 * Decodes any browser-supported audio (incl. Ogg/Opus) and re-encodes it as
 * 16 kHz mono WAV. Uses an OfflineAudioContext, so nothing is played back.
 * Only available in window contexts (content script, extension pages).
 */
export async function convertToWav(data: ArrayBuffer): Promise<Blob> {
  try {
    const context = new OfflineAudioContext(1, 1, WAV_SAMPLE_RATE);
    // decodeAudioData detaches the buffer, so hand it a copy.
    const decoded = await context.decodeAudioData(data.slice(0));
    const channels: Float32Array[] = [];
    for (let i = 0; i < decoded.numberOfChannels; i++) channels.push(decoded.getChannelData(i));
    return new Blob([encodeWav(mixToMono(channels), decoded.sampleRate)], { type: "audio/wav" });
  } catch (error) {
    throw new TranscriptionError({
      code: "CONVERSION_FAILED",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

export function assertWithinSizeLimit(sizeBytes: number, limitBytes: number): void {
  if (sizeBytes > limitBytes) {
    throw new TranscriptionError({ code: "FILE_TOO_LARGE", sizeBytes, limitBytes });
  }
}

/** File name with an extension the service can use to detect the container. */
export function filenameForMimeType(mimeType: string, base = "voice-message"): string {
  const type = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  const extension: Record<string, string> = {
    "audio/ogg": "ogg",
    "audio/opus": "ogg",
    "application/ogg": "ogg",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/wave": "wav",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "m4a",
    "audio/webm": "webm",
    "audio/flac": "flac",
    "audio/x-flac": "flac",
    "video/mp4": "mp4",
    "video/webm": "webm",
  };
  return `${base}.${extension[type] ?? "ogg"}`;
}

/** Normalises WhatsApp's "audio/ogg; codecs=opus" to a plain container type. */
export function uploadMimeType(mimeType: string): string {
  const type = mimeType.split(";")[0]?.trim().toLowerCase();
  return type || "audio/ogg";
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
