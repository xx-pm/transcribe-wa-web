/**
 * Transcription UI under a voice message. Rendered in a shadow root so neither
 * WhatsApp's CSS nor ours leaks across. All provider text goes in via
 * textContent, never as HTML.
 */
import { type ErrorAction, type ErrorInfo, describeError } from "../shared/errors";
import { renderMarkdown } from "../shared/markdown";
import type { BubbleInsets, MountTarget } from "../whatsapp/dom";
import type { MessageState } from "./controller";

export interface ViewCallbacks {
  onTranscribe(messageId: string, options: { forceWav?: boolean; summarize?: boolean }): void;
  onAction(messageId: string, action: ErrorAction, error: ErrorInfo): void;
}

const HOST_ATTRIBUTE = "data-wvt-host";

const STYLES = `
:host { display: block; }
.wvt {
  --surface: #ffffff; --border: rgba(11, 20, 26, 0.12); --text: #111b21; --muted: #667781;
  --accent: #008069; --accent-tint: rgba(0, 128, 105, 0.08); --error: #b3261e;
  --shadow: 0 1px 0.5px rgba(11, 20, 26, 0.13);
  display: flex; justify-content: flex-start; padding: 4px 0 8px; text-align: start;
  font-family: inherit; font-size: 13px; line-height: 1.4; color: var(--text);
}
.wvt[data-theme="dark"] {
  --surface: #1f2c34; --border: rgba(233, 237, 239, 0.14); --text: #e9edef; --muted: #8696a0;
  --accent: #00a884; --accent-tint: rgba(0, 168, 132, 0.12); --error: #f28b82;
  --shadow: 0 1px 0.5px rgba(0, 0, 0, 0.3);
}
.wvt[data-align="out"] { justify-content: flex-end; }
.card {
  box-sizing: border-box; max-width: min(560px, 100%); padding: 8px 10px;
  background: var(--surface); border-radius: 8px; box-shadow: var(--shadow);
}
.card.error { border-left: 3px solid var(--error); }
button {
  font: inherit; font-size: 13px; cursor: pointer; border-radius: 999px;
  padding: 4px 12px; border: none; background: var(--surface); color: var(--accent);
  box-shadow: var(--shadow); display: inline-flex; align-items: center; gap: 6px; min-height: 28px;
}
.card button { box-shadow: none; border: 1px solid var(--border); }
button:hover { background: var(--accent-tint); }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
button:disabled { cursor: default; opacity: 0.7; }
button.secondary { color: var(--muted); }
svg { width: 14px; height: 14px; flex: none; }
.status { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); }
.spinner {
  width: 12px; height: 12px; border-radius: 50%;
  border: 2px solid var(--border); border-top-color: var(--accent);
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s; } }
.text {
  margin: 0; font-size: 14px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere;
  user-select: text; -webkit-user-select: text; cursor: text;
}
.footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 6px; }
.label { color: var(--muted); font-size: 12px; }
.message { margin: 0; }
.detail {
  margin: 4px 0 0; color: var(--muted); font-size: 12px; overflow-wrap: anywhere;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.row { display: flex; flex-wrap: wrap; gap: 8px; }
.stack { display: flex; flex-direction: column; gap: 6px; max-width: min(560px, 100%); }
.stack .card { max-width: none; }
.buttons { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
.md { font-size: 14px; line-height: 1.45; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; cursor: text; }
.md > :first-child { margin-top: 0; }
.md > :last-child { margin-bottom: 0; }
.md h3, .md h4, .md h5 { font-size: 13.5px; font-weight: 600; margin: 10px 0 2px; }
.md p { margin: 0 0 6px; }
.md ul, .md ol { margin: 0 0 6px; padding-inline-start: 20px; }
.md li { margin: 2px 0; }
.md li::marker { color: var(--muted); }
.md code { font-family: ui-monospace, Menlo, monospace; font-size: 12.5px; background: var(--accent-tint); padding: 0 3px; border-radius: 3px; }
.md hr { border: none; border-top: 1px solid var(--border); margin: 8px 0; }
.transcript { margin: 8px 0 0; padding-top: 8px; border-top: 1px solid var(--border); color: var(--muted); font-size: 13px; }
`;

const WAVE_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3 6h1.5v4H3zm3-3h1.5v10H6zm3 2h1.5v6H9zm3 2h1.5v2H12z"/></svg>';
const SUMMARY_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2 3h12v1.5H2zm0 4h8v1.5H2zm0 4h10v1.5H2z"/></svg>';
const COPY_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 2h7a1 1 0 0 1 1 1v8h-1.5V3.5H5zM3 5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm.5 1.5v6h6v-6z"/></svg>';

/** Events inside the UI must not reach WhatsApp's own handlers (selection, shortcuts). */
const ISOLATED_EVENTS = ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "keydown", "keyup", "keypress"];

export class TranscriptView {
  readonly host: HTMLElement;
  private readonly container: HTMLDivElement;
  private renderedState: MessageState | undefined | null = null;

  constructor(
    readonly messageId: string,
    private readonly callbacks: ViewCallbacks,
  ) {
    this.host = document.createElement("div");
    this.host.setAttribute(HOST_ATTRIBUTE, messageId);
    for (const type of ISOLATED_EVENTS) this.host.addEventListener(type, (e) => e.stopPropagation());

    const root = this.host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLES;
    this.container = document.createElement("div");
    this.container.className = "wvt";
    root.append(style, this.container);
  }

  static findIn(parent: Element): HTMLElement | null {
    return parent.querySelector<HTMLElement>(`:scope > [${HOST_ATTRIBUTE}]`);
  }

  static messageIdOf(host: Element): string | null {
    return host.getAttribute(HOST_ATTRIBUTE);
  }

  get isConnected(): boolean {
    return this.host.isConnected;
  }

  attach(target: MountTarget): void {
    this.setOutgoing(target.outgoing);
    target.parent.append(this.host);
  }

  /** The direction can become known only after classification; a change forces a re-measure. */
  setOutgoing(outgoing: boolean): void {
    const align = outgoing ? "out" : "in";
    if (this.container.dataset.align === align) return;
    this.container.dataset.align = align;
    this.measuredWidth = 0;
  }

  detach(): void {
    this.host.remove();
  }

  /** Width of the container the insets were measured for; 0 = not yet measured. */
  measuredWidth = 0;

  /**
   * Aligns the UI flush with the bubble edge it belongs to: left for incoming,
   * right for outgoing messages. Toward the other side it may grow wider than
   * the bubble (up to the card's max-width), so summaries and buttons have room.
   */
  setInsets(insets: BubbleInsets, containerWidth: number): void {
    this.measuredWidth = containerWidth;
    // Keep at least 40% of the row for the UI on narrow windows.
    const cap = Math.round(containerWidth * 0.6);
    const outgoing = this.container.dataset.align === "out";
    this.container.style.paddingLeft = outgoing ? "0px" : `${Math.min(insets.left, cap)}px`;
    this.container.style.paddingRight = outgoing ? `${Math.min(insets.right, cap)}px` : "0px";
  }

  setTheme(dark: boolean): void {
    this.container.dataset.theme = dark ? "dark" : "light";
  }

  render(state: MessageState | undefined): void {
    if (state === this.renderedState) return;
    this.renderedState = state;
    this.container.replaceChildren(this.build(state));
  }

  private build(state: MessageState | undefined): HTMLElement {
    if (!state) {
      const row = document.createElement("div");
      row.className = "row";
      const transcribe = this.button("Transkribieren", WAVE_ICON);
      const summarize = this.button("Zusammenfassen", SUMMARY_ICON);
      transcribe.addEventListener("click", () => {
        transcribe.disabled = summarize.disabled = true;
        this.callbacks.onTranscribe(this.messageId, {});
      });
      summarize.addEventListener("click", () => {
        transcribe.disabled = summarize.disabled = true;
        this.callbacks.onTranscribe(this.messageId, { summarize: true });
      });
      row.append(transcribe, summarize);
      return row;
    }

    if (state.status === "loading") {
      const status = document.createElement("div");
      status.className = "status";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      const spinner = document.createElement("span");
      spinner.className = "spinner";
      status.append(spinner, state.phase === "summarize" ? "Wird zusammengefasst …" : "Wird transkribiert …");
      return status;
    }

    if (state.status === "done") {
      return state.summary === undefined ? this.transcriptCard(state.text, true) : this.summaryCard(state.summary, state.text);
    }

    const errorCard = this.errorCard(state.error);
    if (state.text === undefined) return errorCard;
    // A failed summary keeps the transcript visible above the error.
    const stack = document.createElement("div");
    stack.className = "stack";
    stack.append(this.transcriptCard(state.text, false), errorCard);
    return stack;
  }

  private transcriptCard(text: string, offerSummary: boolean): HTMLElement {
    const card = document.createElement("div");
    card.className = "card";
    const body = document.createElement("p");
    body.className = "text";
    body.textContent = text;
    const buttons = document.createElement("span");
    buttons.className = "buttons";
    if (offerSummary) {
      const summarize = this.button("Zusammenfassen", SUMMARY_ICON);
      summarize.addEventListener("click", () => {
        summarize.disabled = true;
        this.callbacks.onTranscribe(this.messageId, { summarize: true });
      });
      buttons.append(summarize);
    }
    const copy = this.button("Kopieren", COPY_ICON);
    copy.addEventListener("click", () => void this.copy(text, copy));
    buttons.append(copy);
    card.append(body, this.footer("Transkript", buttons));
    return card;
  }

  private summaryCard(summary: string, transcript: string): HTMLElement {
    const card = document.createElement("div");
    card.className = "card";
    const body = document.createElement("div");
    body.className = "md";
    body.append(renderMarkdown(summary));

    const transcriptText = document.createElement("p");
    transcriptText.className = "text transcript";
    transcriptText.textContent = transcript;
    transcriptText.hidden = true;

    const buttons = document.createElement("span");
    buttons.className = "buttons";
    const toggle = this.button("Transkript");
    toggle.setAttribute("aria-expanded", "false");
    toggle.addEventListener("click", () => {
      transcriptText.hidden = !transcriptText.hidden;
      toggle.setAttribute("aria-expanded", String(!transcriptText.hidden));
    });
    const copy = this.button("Kopieren", COPY_ICON);
    copy.addEventListener("click", () => void this.copy(summary, copy));
    buttons.append(toggle, copy);
    card.append(body, transcriptText, this.footer("Zusammenfassung", buttons));
    return card;
  }

  private footer(labelText: string, buttons: HTMLElement): HTMLElement {
    const footer = document.createElement("div");
    footer.className = "footer";
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = labelText;
    footer.append(label, buttons);
    return footer;
  }

  private errorCard(error: ErrorInfo): HTMLElement {
    const card = document.createElement("div");
    card.className = "card";
    const { message, action, actionLabel } = describeError(error);
    card.classList.add("error");
    card.setAttribute("role", "alert");
    const text = document.createElement("p");
    text.className = "message";
    text.textContent = message;
    card.append(text);
    if (error.detail && error.code !== "PERMISSION_MISSING") {
      const detail = document.createElement("p");
      detail.className = "detail";
      detail.textContent = error.detail;
      detail.title = error.detail;
      card.append(detail);
    }

    const actions = document.createElement("div");
    actions.className = "actions";
    if (action !== "none" && actionLabel) {
      const primary = this.button(actionLabel);
      primary.addEventListener("click", () => this.callbacks.onAction(this.messageId, action, error));
      actions.append(primary);
    }
    // After fixing settings or downloading the file, the user wants to try again here.
    if (action === "open-settings" || action === "manual-fallback") {
      const retry = this.button("Erneut versuchen");
      retry.classList.add("secondary");
      retry.addEventListener("click", () => this.callbacks.onAction(this.messageId, "retry", error));
      actions.append(retry);
    }
    if (actions.childElementCount > 0) card.append(actions);
    return card;
  }

  private button(label: string, iconSvg?: string): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    if (iconSvg) button.insertAdjacentHTML("afterbegin", iconSvg); // static markup only
    button.append(label);
    return button;
  }

  private async copy(text: string, button: HTMLButtonElement): Promise<void> {
    const setLabel = (label: string): void => {
      button.lastChild!.textContent = label;
    };
    try {
      await navigator.clipboard.writeText(text);
      setLabel("Kopiert");
    } catch {
      setLabel("Kopieren nicht möglich");
    }
    setTimeout(() => setLabel("Kopieren"), 2000);
  }
}
