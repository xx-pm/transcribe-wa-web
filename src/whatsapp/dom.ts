/**
 * Everything that depends on WhatsApp Web's DOM structure. If WhatsApp changes
 * its markup, the fix belongs here.
 */

export const SELECTORS = {
  /** Open conversation panel. */
  conversationPanel: "#main",
  /** Message rows carry the message id in `data-id` (format: see MESSAGE_ID_PATTERN). */
  messageRow: "[data-id]",
  /** Bubble wrapper; also tells incoming from outgoing. */
  bubbleWrapper: ".message-in, .message-out",
  outgoing: ".message-out",
  /**
   * Hints that a row is a voice/audio message, used only when the bridge cannot
   * tell. Current WhatsApp Web has none of these; detection relies on the bridge.
   */
  voiceHints: [
    '[data-icon="audio-play"]',
    '[data-icon="audio-pause"]',
    '[data-icon="audio-download"]',
    '[data-icon*="ptt"]',
    '[aria-label*="Sprachnachricht"]',
    '[aria-label*="voice message" i]',
  ].join(", "),
  /** Audio element WhatsApp creates once a message has been played. */
  playedAudio: 'audio[src^="blob:"]',
} as const;

/**
 * Older WhatsApp Web: serialized key `false_<chat>@c.us_<id>`.
 * Current WhatsApp Web (seen Dec 2026): bare message id such as `3EB0…`.
 */
const MESSAGE_ID_PATTERN = /^(?:(?:true|false)_[^_\s]+_[^\s]+|[A-Za-z0-9]{8,64})$/;

export function isMessageId(value: string | undefined | null): value is string {
  return typeof value === "string" && MESSAGE_ID_PATTERN.test(value);
}

export function getMessageId(row: Element): string | null {
  const id = row.getAttribute("data-id");
  return isMessageId(id) ? id : null;
}

/** Top-level message rows of the open chat (nested quoted-message ids are skipped). */
export function findMessageRows(doc: Document = document): HTMLElement[] {
  const panel = doc.querySelector(SELECTORS.conversationPanel);
  if (!panel) return [];
  return Array.from(panel.querySelectorAll<HTMLElement>(SELECTORS.messageRow)).filter(
    (row) => getMessageId(row) !== null && !row.parentElement?.closest(SELECTORS.messageRow),
  );
}

export function findRowByMessageId(messageId: string, doc: Document = document): HTMLElement | null {
  const panel = doc.querySelector(SELECTORS.conversationPanel);
  return panel?.querySelector<HTMLElement>(`[data-id="${CSS.escape(messageId)}"]`) ?? null;
}

export function looksLikeVoiceMessage(row: Element): boolean {
  return row.querySelector(SELECTORS.voiceHints) !== null;
}

export interface MountTarget {
  parent: HTMLElement;
  outgoing: boolean;
}

/** Where to attach the transcription UI so it sits directly below the bubble. */
export function mountTarget(row: HTMLElement): MountTarget {
  const wrapper = row.querySelector<HTMLElement>(SELECTORS.bubbleWrapper);
  return {
    parent: wrapper ?? row,
    outgoing:
      (wrapper ?? row).matches(SELECTORS.outgoing) ||
      row.querySelector(`${SELECTORS.outgoing}, [data-icon="tail-out"]`) !== null,
  };
}

export interface BubbleInsets {
  /** Distance from the container's content edge to the bubble's left edge, in px. */
  left: number;
  /** Distance from the bubble's right edge to the container's content edge, in px. */
  right: number;
}

/**
 * Measures where the message bubble sits inside `container`. WhatsApp's class
 * names are obfuscated, so the bubble is found geometrically: the largest
 * element with an opaque background that is clearly narrower than the row.
 * Returns null while the row has no layout yet.
 */
export function measureBubbleInsets(container: HTMLElement, exclude: Element): BubbleInsets | null {
  const box = container.getBoundingClientRect();
  if (box.width === 0) return null;
  let bubble: DOMRect | null = null;
  for (const el of container.querySelectorAll<HTMLElement>("div, span")) {
    if (exclude.contains(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 60 || rect.height < 24 || rect.width > box.width * 0.95) continue;
    if (bubble && rect.width * rect.height <= bubble.width * bubble.height) continue;
    const background = getComputedStyle(el).backgroundColor;
    if (!background || background === "transparent" || background === "rgba(0, 0, 0, 0)") continue;
    bubble = rect;
  }
  if (!bubble) return null;
  // Our UI already sits inside the container's padding; only the rest is needed.
  const style = getComputedStyle(container);
  const contentLeft = box.left + (Number.parseFloat(style.borderLeftWidth) || 0) + (Number.parseFloat(style.paddingLeft) || 0);
  const contentRight = box.right - (Number.parseFloat(style.borderRightWidth) || 0) - (Number.parseFloat(style.paddingRight) || 0);
  return {
    left: Math.max(0, Math.round(bubble.left - contentLeft)),
    right: Math.max(0, Math.round(contentRight - bubble.right)),
  };
}

export function findPlayedAudio(row: Element): HTMLAudioElement | null {
  return row.querySelector<HTMLAudioElement>(SELECTORS.playedAudio);
}

export function isDarkTheme(doc: Document = document): boolean {
  return doc.body?.classList.contains("dark") ?? false;
}
