/**
 * Minimal Markdown for model-written summaries: headings, paragraphs, bullet and
 * numbered lists, task items, bold, italic, inline code and horizontal rules.
 *
 * Security: the model output derives from untrusted chat content. Parsing yields
 * plain data, and rendering builds DOM nodes with textContent only. Raw HTML in
 * the input stays visible text, and links render as their label without a URL.
 */

export type Inline =
  | { type: "text"; text: string }
  | { type: "strong"; text: string }
  | { type: "em"; text: string }
  | { type: "code"; text: string };

export type Block =
  | { type: "heading"; level: 1 | 2 | 3; content: Inline[] }
  | { type: "paragraph"; content: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "rule" };

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s*[-*+•]\s+(.*)$/;
const ORDERED = /^\s*\d{1,3}[.)]\s+(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TASK = /^\[([ xX])\]\s+/;
const FENCE = /^\s*```/;

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = (): void => {
    if (paragraph.length) blocks.push({ type: "paragraph", content: parseInline(paragraph.join(" ")) });
    paragraph = [];
  };
  const flushList = (): void => {
    if (list) blocks.push({ type: "list", ordered: list.ordered, items: list.items.map(listItem) });
    list = null;
  };

  for (const line of source.replace(/\r\n?/g, "\n").split("\n")) {
    // Code fences carry no meaning in a summary; their content is kept as text.
    if (FENCE.test(line)) continue;
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      const level = Math.min(heading[1]!.length, 3) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, content: parseInline(heading[2]!) });
      continue;
    }
    if (RULE.test(line)) {
      flushParagraph();
      flushList();
      blocks.push({ type: "rule" });
      continue;
    }
    const bullet = BULLET.exec(line);
    const ordered = bullet ? null : ORDERED.exec(line);
    const item = bullet ?? ordered;
    if (item) {
      flushParagraph();
      const isOrdered = ordered !== null;
      if (list && list.ordered !== isOrdered) flushList();
      list ??= { ordered: isOrdered, items: [] };
      list.items.push(item[1]!);
      continue;
    }
    if (list && /^\s{2,}\S/.test(line)) {
      // Indented continuation of the previous list item.
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  return blocks;
}

function listItem(text: string): Inline[] {
  const task = TASK.exec(text);
  if (!task) return parseInline(text);
  const box = task[1] === " " ? "☐ " : "☑ ";
  const out: Inline[] = [{ type: "text", text: box }];
  for (const node of parseInline(text.slice(task[0].length))) {
    if (node.type === "text") pushText(out, node.text);
    else out.push(node);
  }
  return out;
}

const INLINE = /`([^`]+)`|\*\*(.+?)\*\*|__(.+?)__|\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])|\[([^\]]+)\]\((?:[^()\s]|\([^()]*\))*\)/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) pushText(out, text.slice(last, index));
    const [, code, strong1, strong2, em1, em2, linkLabel] = match;
    if (code !== undefined) out.push({ type: "code", text: code });
    else if (strong1 !== undefined || strong2 !== undefined) out.push({ type: "strong", text: stripMarks(strong1 ?? strong2!) });
    else if (em1 !== undefined || em2 !== undefined) out.push({ type: "em", text: em1 ?? em2! });
    else if (linkLabel !== undefined) pushText(out, linkLabel);
    last = index + match[0].length;
  }
  if (last < text.length) pushText(out, text.slice(last));
  return out;
}

function pushText(out: Inline[], text: string): void {
  const previous = out[out.length - 1];
  if (previous?.type === "text") previous.text += text;
  else out.push({ type: "text", text });
}

/** Nested emphasis such as **_x_** is flattened to its text. */
function stripMarks(text: string): string {
  return text.replace(/(\*\*|__|\*|_)(.+?)\1/g, "$2");
}

/** Plain text of a Markdown document, e.g. for screen readers or clipboard fallbacks. */
export function markdownToPlainText(source: string): string {
  return parseMarkdown(source)
    .map((block) => {
      if (block.type === "rule") return "";
      if (block.type === "list") {
        return block.items
          .map((item, i) => `${block.ordered ? `${i + 1}.` : "•"} ${item.map((n) => n.text).join("")}`)
          .join("\n");
      }
      return block.content.map((n) => n.text).join("");
    })
    .filter(Boolean)
    .join("\n\n");
}

/** Builds DOM nodes for parsed Markdown. Uses textContent only, never innerHTML. */
export function renderMarkdown(source: string, doc: Document = document): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  for (const block of parseMarkdown(source)) {
    if (block.type === "rule") {
      fragment.append(doc.createElement("hr"));
    } else if (block.type === "heading") {
      // Headings sit inside a small card, so they map to h3–h5.
      const heading = doc.createElement(`h${block.level + 2}`);
      appendInline(heading, block.content, doc);
      fragment.append(heading);
    } else if (block.type === "paragraph") {
      const p = doc.createElement("p");
      appendInline(p, block.content, doc);
      fragment.append(p);
    } else {
      const list = doc.createElement(block.ordered ? "ol" : "ul");
      for (const item of block.items) {
        const li = doc.createElement("li");
        appendInline(li, item, doc);
        list.append(li);
      }
      fragment.append(list);
    }
  }
  return fragment;
}

function appendInline(parent: HTMLElement, content: Inline[], doc: Document): void {
  for (const node of content) {
    if (node.type === "text") {
      parent.append(doc.createTextNode(node.text));
    } else {
      const el = doc.createElement(node.type === "strong" ? "strong" : node.type === "em" ? "em" : "code");
      el.textContent = node.text;
      parent.append(el);
    }
  }
}
