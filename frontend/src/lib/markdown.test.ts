import { describe, expect, it } from "vitest";

import { parseBlocks, parseInline } from "./markdown";

describe("parseBlocks", () => {
  it("parses headings, lists, quotes, rules and paragraphs", () => {
    const md = [
      "## What's New",
      "",
      "Some intro.",
      "",
      "- First item",
      "- Second **bold** item",
      "",
      "### Fixed",
      "",
      "1. One",
      "2. Two",
      "",
      "> A quote",
      "",
      "---",
      "",
      "Final paragraph.",
    ].join("\n");
    const blocks = parseBlocks(md);
    expect(blocks[0]).toEqual({ type: "heading", level: 2, text: "What's New" });
    expect(blocks[1]).toEqual({ type: "paragraph", text: "Some intro." });
    expect(blocks[2]).toEqual({
      type: "list",
      ordered: false,
      items: ["First item", "Second **bold** item"],
    });
    expect(blocks[3]).toEqual({ type: "heading", level: 3, text: "Fixed" });
    expect(blocks[4]).toEqual({ type: "list", ordered: true, items: ["One", "Two"] });
    expect(blocks[5]).toEqual({ type: "quote", text: "A quote" });
    expect(blocks[6]).toEqual({ type: "hr" });
    expect(blocks[7]).toEqual({ type: "paragraph", text: "Final paragraph." });
  });

  it("groups consecutive paragraph lines and separates lists from prose", () => {
    const blocks = parseBlocks("line one\nline two\n\n- a\n\nafter");
    expect(blocks).toEqual([
      { type: "paragraph", text: "line one line two" },
      { type: "list", ordered: false, items: ["a"] },
      { type: "paragraph", text: "after" },
    ]);
  });
});

describe("parseInline", () => {
  it("tokenizes code, bold, italic and links", () => {
    expect(parseInline("a `code` **bold** *ital* _it2_")).toEqual([
      { type: "text", text: "a " },
      { type: "code", text: "code" },
      { type: "text", text: " " },
      { type: "bold", text: "bold" },
      { type: "text", text: " " },
      { type: "italic", text: "ital" },
      { type: "text", text: " " },
      { type: "italic", text: "it2" },
    ]);
  });

  it("parses links and rejects non-http(s) hrefs", () => {
    expect(parseInline("[site](https://example.com)")).toEqual([
      { type: "link", text: "site", href: "https://example.com" },
    ]);
    expect(parseInline("[x](ftp://example.com)")).toEqual([
      { type: "link", text: "x", href: "#" },
    ]);
  });

  it("leaves plain text untouched", () => {
    expect(parseInline("**Hotfix** for PostgreSQL `time`")).toEqual([
      { type: "bold", text: "Hotfix" },
      { type: "text", text: " for PostgreSQL " },
      { type: "code", text: "time" },
    ]);
  });
});
