"use client";

import { useMemo } from "react";

import { parseBlocks, parseInline, type Block, type Inline } from "@/lib/markdown";

/**
 * Render GitHub-flavored release-note Markdown as themed React nodes (no raw
 * HTML injection). Used by the update dialog changelog. Interprets inline
 * formatting and block structure rather than showing the source.
 */
export function Markdown({ source }: { source: string }) {
  const blocks = useMemo(() => parseBlocks(source), [source]);
  return <div className="flex flex-col gap-2">{blocks.map((block, i) => renderBlock(block, i))}</div>;
}

function renderBlock(block: Block, key: number) {
  switch (block.type) {
    case "heading": {
      const size =
        block.level <= 2
          ? "text-sm font-semibold text-foreground"
          : "text-xs font-semibold text-foreground";
      return (
        <p key={key} role="heading" aria-level={block.level} className={size}>
          {renderInline(block.text)}
        </p>
      );
    }
    case "paragraph":
      return (
        <p key={key} className="text-xs leading-relaxed text-muted-foreground">
          {renderInline(block.text)}
        </p>
      );
    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag
          key={key}
          className={`flex flex-col gap-1 pl-4 text-xs leading-relaxed text-muted-foreground ${
            block.ordered ? "list-decimal" : "list-disc"
          }`}
        >
          {block.items.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </ListTag>
      );
    }
    case "quote":
      return (
        <blockquote
          key={key}
          className="border-l-2 border-border pl-3 text-xs italic text-subtle-foreground"
        >
          {renderInline(block.text)}
        </blockquote>
      );
    case "hr":
      return <hr key={key} className="border-border" />;
    default:
      return null;
  }
}

function renderInline(text: string): React.ReactNode[] {
  return parseInline(text).map((token: Inline, i) => {
    switch (token.type) {
      case "code":
        return (
          <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
            {token.text}
          </code>
        );
      case "bold":
        return (
          <strong key={i} className="font-semibold text-foreground">
            {token.text}
          </strong>
        );
      case "italic":
        return <em key={i}>{token.text}</em>;
      case "link":
        return (
          <a
            key={i}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline"
          >
            {token.text}
          </a>
        );
      default:
        return token.text;
    }
  });
}
