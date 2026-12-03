import { describe, expect, test } from "bun:test";
import { setLanguage } from "../../src/shared/i18n";
import { describeError } from "../../src/shared/errors";
import { markdownToPlainText, parseInline, parseMarkdown } from "../../src/shared/markdown";
import { sanitizeSettings } from "../../src/shared/settings";
import { SUMMARY_SYSTEM_PROMPT, chatEndpoint, parseChatResponse, summarize } from "../../src/shared/summarize";
import { TranscriptionError } from "../../src/shared/errors";

// Expectations below use the German texts.
setLanguage("de");

describe("markdown", () => {
  test("parses headings, paragraphs and both list kinds", () => {
    const blocks = parseMarkdown("Kurz gesagt: **Treffen** morgen.\n\n### Zu tun\n- Brot kaufen\n- [ ] Tisch reservieren\n\n1. Erstens\n2) Zweitens\n\n---");
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "heading", "list", "list", "rule"]);
    expect(blocks[0]).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "Kurz gesagt: " }, { type: "strong", text: "Treffen" }, { type: "text", text: " morgen." }],
    });
    expect(blocks[1]).toEqual({ type: "heading", level: 3, content: [{ type: "text", text: "Zu tun" }] });
    expect(blocks[2]).toEqual({
      type: "list",
      ordered: false,
      items: [[{ type: "text", text: "Brot kaufen" }], [{ type: "text", text: "☐ Tisch reservieren" }]],
    });
    expect(blocks[3]).toMatchObject({ type: "list", ordered: true });
  });

  test("keeps HTML as text and drops link targets", () => {
    expect(parseInline('<img src=x onerror="alert(1)"> [hier](javascript:alert(1))')).toEqual([
      { type: "text", text: '<img src=x onerror="alert(1)"> hier' },
    ]);
  });

  test("handles italic, code and snake_case words", () => {
    expect(parseInline("*bald* `npm i` my_var_name")).toEqual([
      { type: "em", text: "bald" },
      { type: "text", text: " " },
      { type: "code", text: "npm i" },
      { type: "text", text: " my_var_name" },
    ]);
  });

  test("ignores code fences and joins wrapped lines", () => {
    const blocks = parseMarkdown("```markdown\nErste Zeile\nzweite Zeile\n```");
    expect(blocks).toEqual([{ type: "paragraph", content: [{ type: "text", text: "Erste Zeile zweite Zeile" }] }]);
  });

  test("plain text keeps list markers", () => {
    expect(markdownToPlainText("### Zu tun\n- **Brot**\n- Milch")).toBe("Zu tun\n\n• Brot\n• Milch");
  });
});

describe("summarize", () => {
  test("posts model and messages to {baseUrl}/chat/completions", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Response.json({ choices: [{ message: { content: "### Kurz\n- Punkt" } }] });
    }) as unknown as typeof fetch;
    const summary = await summarize({
      baseUrl: "https://api.openai.com/v1/",
      apiKey: "sk-test",
      model: "gpt-6-luna",
      transcript: " Hallo, wir treffen uns um acht. ",
      timeoutMs: 1000,
      fetchImpl,
    });
    expect(summary).toBe("### Kurz\n- Punkt");
    expect(calls[0]!.url).toBe("https://api.openai.com/v1/chat/completions");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-test");
    expect(headers["Content-Type"]).toBe("application/json");
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(Object.keys(body).sort()).toEqual(["messages", "model"]);
    expect(body.model).toBe("gpt-6-luna");
    expect(body.messages[0]).toEqual({ role: "system", content: SUMMARY_SYSTEM_PROMPT });
    expect(body.messages[1].content).toContain("Hallo, wir treffen uns um acht.");
  });

  test("strips a fence around the whole answer and rejects empty answers", () => {
    expect(parseChatResponse(JSON.stringify({ choices: [{ message: { content: "```markdown\n- a\n```" } }] }))).toBe("- a");
    expect(() => parseChatResponse(JSON.stringify({ choices: [{ message: { content: "  " } }] }))).toThrow(TranscriptionError);
    expect(() => parseChatResponse("<html>")).toThrow(TranscriptionError);
  });

  test("maps HTTP errors with stage summary", async () => {
    const fetchImpl = (async () =>
      Response.json({ error: { message: "The model `gpt-x` does not exist" } }, { status: 404 })) as unknown as typeof fetch;
    try {
      await summarize({ baseUrl: "https://a.example/v1", apiKey: "k", model: "gpt-x", transcript: "t", timeoutMs: 1000, fetchImpl });
      throw new Error("expected rejection");
    } catch (error) {
      const info = (error as TranscriptionError).info;
      expect(info).toMatchObject({ code: "MODEL_NOT_FOUND", stage: "summary" });
      expect(describeError(info).message).toBe("Der Dienst kennt das Modell für Zusammenfassungen nicht.");
    }
  });

  test("endpoint tolerates trailing slashes", () => {
    expect(chatEndpoint("http://localhost:8080/v1//")).toBe("http://localhost:8080/v1/chat/completions");
  });

  test("settings saved before summaries get the provider default once", () => {
    expect(sanitizeSettings({ baseUrl: "https://api.openai.com/v1" }).summary).toEqual({ provider: "openai", model: "gpt-6-luna" });
    expect(sanitizeSettings({ baseUrl: "https://api.openai.com/v1", summaryModel: "" }).summary.provider).toBe("off");
    expect(sanitizeSettings({ baseUrl: "http://localhost:8000/v1" }).summary.provider).toBe("off");
  });
});
