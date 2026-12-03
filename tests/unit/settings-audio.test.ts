import { describe, expect, test } from "bun:test";
import { setLanguage } from "../../src/shared/i18n";
import {
  base64ToBytes,
  bytesToBase64,
  encodeWav,
  filenameForMimeType,
  mixToMono,
  uploadMimeType,
} from "../../src/shared/audio";
import { describeError } from "../../src/shared/errors";
import { isMessageId } from "../../src/whatsapp/dom";
import {
  PROVIDER_PRESETS,
  hostPermissionPattern,
  isConfigured,
  isLocalBaseUrl,
  isSummaryConfigured,
  providerFor,
  requiredHostPatterns,
  requiresApiKey,
  sanitizeSettings,
  summaryConnection,
  transcriptionConnection,
  transcriptionEndpoint,
  validateBaseUrl,
} from "../../src/shared/settings";

// Expectations below use the German texts.
setLanguage("de");

describe("settings", () => {
  test("joins endpoint with and without trailing slashes", () => {
    expect(transcriptionEndpoint("https://api.example.com/v1")).toBe("https://api.example.com/v1/audio/transcriptions");
    expect(transcriptionEndpoint("https://api.example.com/v1/")).toBe("https://api.example.com/v1/audio/transcriptions");
    expect(transcriptionEndpoint(" https://api.example.com/openai/v1// ")).toBe(
      "https://api.example.com/openai/v1/audio/transcriptions",
    );
  });

  test("requires https and rejects credentials or query", () => {
    expect(validateBaseUrl("https://api.example.com/v1").ok).toBe(true);
    expect(validateBaseUrl("http://api.example.com/v1").ok).toBe(false);
    expect(validateBaseUrl("https://user:pw@api.example.com").ok).toBe(false);
    expect(validateBaseUrl("https://api.example.com/v1?x=1").ok).toBe(false);
    expect(validateBaseUrl("not a url").ok).toBe(false);
    expect(validateBaseUrl("").ok).toBe(false);
  });

  test("allows plain http only for localhost", () => {
    expect(validateBaseUrl("http://localhost:8000/v1").ok).toBe(true);
    expect(validateBaseUrl("http://127.0.0.1:9000/v1").ok).toBe(true);
    expect(validateBaseUrl("http://localhost.example.com/v1").ok).toBe(false);
    expect(validateBaseUrl("http://192.168.1.10:8000/v1").ok).toBe(false);
    expect(validateBaseUrl("ftp://localhost/v1").ok).toBe(false);
  });

  test("local servers need no API key, remote services do", () => {
    expect(isLocalBaseUrl("http://localhost:8000/v1")).toBe(true);
    expect(isLocalBaseUrl("https://api.openai.com/v1")).toBe(false);
    expect(requiresApiKey("http://127.0.0.1:8000/v1")).toBe(false);
    expect(requiresApiKey("https://api.openai.com/v1")).toBe(true);
    const local = sanitizeSettings({ baseUrl: "http://localhost:8000/v1", apiKey: "", model: "m" });
    expect(isConfigured(local)).toBe(true);
  });

  test("maps Base URLs to dropdown entries", () => {
    expect(providerFor("https://api.openai.com/v1")).toBe("openai");
    expect(providerFor("https://api.openai.com/v1/")).toBe("openai");
    expect(providerFor("http://localhost:9000/v1")).toBe("local");
    expect(providerFor("https://api.groq.com/openai/v1")).toBe("custom");
    expect(providerFor("")).toBe("custom");
    expect(providerFor("https://openrouter.ai/api/v1/")).toBe("openrouter");
    for (const preset of Object.values(PROVIDER_PRESETS)) {
      if (preset.id !== "custom") expect(validateBaseUrl(preset.baseUrl).ok).toBe(true);
      if (preset.defaultModel) expect(preset.models).toContain(preset.defaultModel);
      if (preset.defaultSummaryModel) expect(preset.summaryModels).toContain(preset.defaultSummaryModel);
    }
  });

  test("local host permission matches the manifest's optional http entries", async () => {
    const manifest = JSON.parse(await Bun.file(new URL("../../src/static/manifest.json", import.meta.url)).text());
    expect(manifest.optional_host_permissions).toContain(hostPermissionPattern("http://localhost:8000/v1"));
    expect(manifest.optional_host_permissions).toContain(hostPermissionPattern("http://127.0.0.1:8000/v1"));
  });

  test("host permission pattern covers only the API host", () => {
    expect(hostPermissionPattern("https://api.example.com:8443/v1")).toBe("https://api.example.com/*");
  });

  test("isConfigured needs url, key and model of the chosen connection", () => {
    const s = sanitizeSettings({ baseUrl: "https://a.example/v1", apiKey: "k", model: "m" });
    expect(s.transcription.provider).toBe("custom");
    expect(isConfigured(s)).toBe(true);
    expect(isConfigured({ ...s, transcription: { provider: "custom", model: " " } })).toBe(false);
    expect(isConfigured({ ...s, connections: { ...s.connections, custom: { baseUrl: "https://a.example/v1", apiKey: "" } } })).toBe(false);
    // Another provider's key does not help.
    expect(isConfigured({ ...s, transcription: { provider: "openai", model: "whisper-1" } })).toBe(false);
  });

  test("transcription and summary can use different connections", () => {
    const s = sanitizeSettings({
      version: 2,
      connections: { local: { baseUrl: "http://localhost:8000/v1" }, openrouter: { apiKey: "or-key", baseUrl: "https://evil.example" } },
      transcription: { provider: "local", model: "Systran/faster-whisper-small" },
      summary: { provider: "openrouter", model: "openai/gpt-6-luna" },
    });
    // Hosted services keep their fixed base URL.
    expect(s.connections.openrouter.baseUrl).toBe("https://openrouter.ai/api/v1");
    expect(isConfigured(s)).toBe(true);
    expect(isSummaryConfigured(s)).toBe(true);
    expect(transcriptionConnection(s).baseUrl).toBe("http://localhost:8000/v1");
    expect(summaryConnection(s)?.apiKey).toBe("or-key");
    expect(requiredHostPatterns(s)).toEqual(["http://localhost/*", "https://openrouter.ai/*"]);
    const off = { ...s, summary: { provider: "off" as const, model: "" } };
    expect(isSummaryConfigured(off)).toBe(false);
    expect(requiredHostPatterns(off)).toEqual(["http://localhost/*"]);
  });

  test("migrates settings from 0.4 and earlier", () => {
    const s = sanitizeSettings({ baseUrl: "https://api.openai.com/v1", apiKey: "sk-old", model: "whisper-1", summaryModel: "gpt-6-luna" });
    expect(s.transcription).toEqual({ provider: "openai", model: "whisper-1" });
    expect(s.summary).toEqual({ provider: "openai", model: "gpt-6-luna" });
    expect(s.connections.openai.apiKey).toBe("sk-old");
    expect(s.connections.local.baseUrl).toBe("http://localhost:8000/v1");
    expect(s.language).toBe("auto");
  });

  test("sanitize clamps numbers and falls back to defaults", () => {
    const s = sanitizeSettings({ maxFileSizeMb: -5, timeoutSec: Number.NaN, uploadFormat: "mp3" as never });
    expect(s.maxFileSizeMb).toBe(1);
    expect(s.timeoutSec).toBe(120);
    expect(s.uploadFormat).toBe("original");
  });
});

describe("audio", () => {
  test("encodes a valid 16-bit mono WAV header", () => {
    const wav = new DataView(encodeWav(new Float32Array([0, 1, -1]), 16000));
    const ascii = (o: number) => String.fromCharCode(...new Uint8Array(wav.buffer, o, 4));
    expect(ascii(0)).toBe("RIFF");
    expect(ascii(8)).toBe("WAVE");
    expect(wav.getUint16(22, true)).toBe(1);
    expect(wav.getUint32(24, true)).toBe(16000);
    expect(wav.getUint32(40, true)).toBe(6);
    expect(wav.getInt16(46, true)).toBe(32767);
    expect(wav.getInt16(48, true)).toBe(-32768);
  });

  test("mixes channels to mono", () => {
    expect(Array.from(mixToMono([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
  });

  test("base64 round trip for large buffers", () => {
    const bytes = new Uint8Array(200_000).map((_, i) => i % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  test("WhatsApp mime type becomes .ogg upload", () => {
    expect(uploadMimeType("audio/ogg; codecs=opus")).toBe("audio/ogg");
    expect(filenameForMimeType("audio/ogg; codecs=opus")).toBe("voice-message.ogg");
    expect(filenameForMimeType("audio/mpeg")).toBe("voice-message.mp3");
  });
});

describe("describeError", () => {
  test("offers the spec'd actions", () => {
    expect(describeError({ code: "INVALID_API_KEY" }).actionLabel).toBe("API-Key prüfen");
    expect(describeError({ code: "TIMEOUT" }).actionLabel).toBe("Erneut versuchen");
    expect(describeError({ code: "UNSUPPORTED_FORMAT" }).action).toBe("retry-as-wav");
    expect(describeError({ code: "UNSUPPORTED_FORMAT", wavTried: true }).action).toBe("open-settings");
    expect(describeError({ code: "FILE_TOO_LARGE", sizeBytes: 30 * 1048576, limitBytes: 25 * 1048576 }).message).toBe(
      "Die Audiodatei ist 30 MB groß, erlaubt sind höchstens 25 MB.",
    );
  });
});

describe("WhatsApp message ids", () => {
  test("accepts current bare ids and legacy serialized keys", () => {
    expect(isMessageId("3EB0C431D9A1B2C3D4E5")).toBe(true);
    expect(isMessageId("3A12345BFED12A3B4567B")).toBe(true);
    expect(isMessageId("false_491701111111@c.us_3EB0C431D9A1B2C3D4E5")).toBe(true);
    expect(isMessageId("")).toBe(false);
    expect(isMessageId("abc")).toBe(false);
    expect(isMessageId("some text with spaces")).toBe(false);
  });
});
