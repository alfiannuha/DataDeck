/**
 * Minimal, dependency-free Markdown renderer for GitHub release notes.
 *
 * Covers the subset DataDeck's release notes use: ATX headings, ordered and
 * unordered lists, blockquotes, horizontal rules, paragraphs, and inline bold /
 * italic / code / links. It renders to React nodes only (never dangerouslySet
 * HTML), so untrusted content can never inject markup. Links are restricted to
 * http(s).
 */

export type Block =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "quote"; text: string }
  | { type: "hr" };

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "link"; text: string; href: string };

/** Parse a Markdown document into top-level blocks. */
export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: "paragraph", text: paragraph.join(" ").trim() });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push({ type: "list", ordered: list.ordered, items: list.items });
      list = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();

    if (line.trim() === "") {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({
        type: "heading",
        level: heading[1]!.length as 1 | 2 | 3 | 4 | 5 | 6,
        text: heading[2]!.trim(),
      });
      continue;
    }

    if (/^(---+|\*\*\*+|___+)$/.test(line.trim())) {
      flushParagraph();
      flushList();
      blocks.push({ type: "hr" });
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      flushParagraph();
      flushList();
      blocks.push({ type: "quote", text: quote[1]!.trim() });
      continue;
    }

    const unordered = /^[-*+]\s+(.*)$/.exec(line);
    const ordered = /^\d+\.\s+(.*)$/.exec(line);
    if (unordered || ordered) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      if (!list || list.ordered !== isOrdered) {
        flushList();
        list = { ordered: isOrdered, items: [] };
      }
      list.items.push((unordered?.[1] ?? ordered?.[1] ?? "").trim());
      continue;
    }

    // Plain text line → paragraph (lists end at the first non-list line).
    flushList();
    paragraph.push(line.trim());
  }

  flushParagraph();
  flushList();
  return blocks;
}

/** Split a line into inline tokens (code, bold, italic, links, text). */
export function parseInline(text: string): Inline[] {
  const tokens: Inline[] = [];
  // Order matters: code before emphasis so backticked text is literal.
  const pattern =
    /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      tokens.push({ type: "text", text: text.slice(last, match.index) });
    }
    if (match[1] !== undefined) {
      tokens.push({ type: "code", text: match[1] });
    } else if (match[2] !== undefined && match[3] !== undefined) {
      tokens.push({ type: "link", text: match[2], href: safeHref(match[3]) });
    } else if (match[4] !== undefined) {
      tokens.push({ type: "bold", text: match[4] });
    } else if (match[5] !== undefined) {
      tokens.push({ type: "italic", text: match[5] });
    } else if (match[6] !== undefined) {
      tokens.push({ type: "italic", text: match[6] });
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) {
    tokens.push({ type: "text", text: text.slice(last) });
  }
  return tokens;
}

/** Only allow http(s) links; anything else is rendered as plain text. */
function safeHref(href: string): string {
  return /^https?:\/\//i.test(href) ? href : "#";
}
