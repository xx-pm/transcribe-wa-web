/**
 * Transcription UI under a voice message. Rendered in a shadow root so neither
 * WhatsApp's CSS nor ours leaks across. All provider text goes in via
 * textContent, never as HTML.
 */
import { type ErrorAction, type ErrorInfo, describeError } from "../shared/errors";
import type { BubbleInsets, MountTarget } from "../whatsapp/dom";
import type { MessageState } from "./controller";

export interface ViewCallbacks {
  onTranscribe(messageId: string, options: { forceWav?: boolean }): void;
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
`;

const WAVE_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3 6h1.5v4H3zm3-3h1.5v10H6zm3 2h1.5v6H9zm3 2h1.5v2H12z"/></svg>';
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
    this.container.dataset.align = target.outgoing ? "out" : "in";
    target.parent.append(this.host);
  }

  detach(): void {
    this.host.remove();
  }

  /** Width of the container the insets were measured for; 0 = not yet measured. */
  measuredWidth = 0;

  /** Aligns the UI flush with the bubble edge instead of the row edge. */
  setInsets(insets: BubbleInsets, containerWidth: number): void {
    this.measuredWidth = containerWidth;
    // Keep at least 40% of the row for the transcript on narrow windows.
    const cap = Math.round(containerWidth * 0.6);
    this.container.style.paddingLeft = `${Math.min(insets.left, cap)}px`;
    this.container.style.paddingRight = `${Math.min(insets.right, cap)}px`;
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
      const button = this.button("Transkribieren", WAVE_ICON);
      button.addEventListener("click", () => {
        button.disabled = true;
        this.callbacks.onTranscribe(this.messageId, {});
      });
      return button;
    }

    if (state.status === "loading") {
      const status = document.createElement("div");
      status.className = "status";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      const spinner = document.createElement("span");
      spinner.className = "spinner";
      status.append(spinner, "Wird transkribiert …");
      return status;
    }

    const card = document.createElement("div");
    card.className = "card";

    if (state.status === "done") {
      const text = document.createElement("p");
      text.className = "text";
      text.textContent = state.text;
      const footer = document.createElement("div");
      footer.className = "footer";
      const label = document.createElement("span");
      label.className = "label";
      label.textContent = "Transkript";
      const copy = this.button("Kopieren", COPY_ICON);
      copy.addEventListener("click", () => void this.copy(state.text, copy));
      footer.append(label, copy);
      card.append(text, footer);
      return card;
    }

    const { message, action, actionLabel } = describeError(state.error);
    card.classList.add("error");
    card.setAttribute("role", "alert");
    const text = document.createElement("p");
    text.className = "message";
    text.textContent = message;
    card.append(text);
    if (state.error.detail && state.error.code !== "PERMISSION_MISSING") {
      const detail = document.createElement("p");
      detail.className = "detail";
      detail.textContent = state.error.detail;
      detail.title = state.error.detail;
      card.append(detail);
    }

    const actions = document.createElement("div");
    actions.className = "actions";
    if (action !== "none" && actionLabel) {
      const primary = this.button(actionLabel);
      primary.addEventListener("click", () => this.callbacks.onAction(this.messageId, action, state.error));
      actions.append(primary);
    }
    // After fixing settings or downloading the file, the user wants to try again here.
    if (action === "open-settings" || action === "manual-fallback") {
      const retry = this.button("Erneut versuchen");
      retry.classList.add("secondary");
      retry.addEventListener("click", () => this.callbacks.onAction(this.messageId, "retry", state.error));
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
