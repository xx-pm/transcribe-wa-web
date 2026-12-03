import { afterEach, describe, expect, test } from "bun:test";
import { describeError } from "../../src/shared/errors";
import { type Language, type MessageKey, detectLanguage, setLanguage, t } from "../../src/shared/i18n";
import { validateBaseUrl } from "../../src/shared/settings";

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();


describe("i18n", () => {
  afterEach(() => setLanguage("de"));

  test("every English text has the same placeholders as the German one", async () => {
    const source = await Bun.file(new URL("../../src/shared/i18n.ts", import.meta.url)).text();
    const keys = [...source.slice(0, source.indexOf("export type MessageKey")).matchAll(/^\s+"?([\w.]+)"?:/gm)].map(
      (m) => m[1] as MessageKey,
    );
    expect(keys.length).toBeGreaterThan(100);
    for (const key of keys) {
      setLanguage("de");
      const de = t(key);
      setLanguage("en");
      const en = t(key);
      expect({ key, placeholders: placeholders(en) }).toEqual({ key, placeholders: placeholders(de) });
      expect(en.length).toBeGreaterThan(0);
    }
  });

  test("fills placeholders and keeps unknown ones", () => {
    setLanguage("en");
    expect(t("options.saved", { host: "api.openai.com" })).toBe("Saved. Audio files are sent to api.openai.com.");
    expect(t("options.saved")).toBe("Saved. Audio files are sent to {host}.");
  });

  test("error texts and validation follow the language", () => {
    setLanguage("en");
    expect(describeError({ code: "INVALID_API_KEY" })).toEqual({
      message: "The service rejected the API key.",
      action: "open-settings",
      actionLabel: "Check API key",
    });
    expect(validateBaseUrl("http://example.com/v1")).toEqual({
      ok: false,
      reason: "The base URL must start with https:// (http:// only for localhost).",
    });
    expect(describeError({ code: "FILE_TOO_LARGE", sizeBytes: 31_457_280, limitBytes: 26_214_400 }).message).toBe(
      "The audio file is 30 MB; the limit is 25 MB.",
    );
    setLanguage("de");
    expect(describeError({ code: "FILE_TOO_LARGE", sizeBytes: 1.5 * 1024 * 1024, limitBytes: 26_214_400 }).message).toBe(
      "Die Audiodatei ist 1,5 MB groß, erlaubt sind höchstens 25 MB.",
    );
  });

  test("German for de-* browsers, English for everything else", () => {
    const original = globalThis.navigator;
    const detectWith = (lang: string): Language => {
      Object.defineProperty(globalThis, "navigator", { value: { language: lang }, configurable: true });
      return detectLanguage();
    };
    try {
      expect(detectWith("de-AT")).toBe("de");
      expect(detectWith("de")).toBe("de");
      expect(detectWith("en-GB")).toBe("en");
      expect(detectWith("fr-FR")).toBe("en");
    } finally {
      Object.defineProperty(globalThis, "navigator", { value: original, configurable: true });
    }
  });

  test("manifest locales define the same messages", async () => {
    const read = async (lang: string): Promise<string[]> =>
      Object.keys(await Bun.file(new URL(`../../src/static/_locales/${lang}/messages.json`, import.meta.url)).json()).sort();
    expect(await read("en")).toEqual(await read("de"));
    const manifest = await Bun.file(new URL("../../src/static/manifest.json", import.meta.url)).json();
    expect(manifest.default_locale).toBe("en");
    for (const match of JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)) expect(await read("en")).toContain(match[1]!);
  });
});
