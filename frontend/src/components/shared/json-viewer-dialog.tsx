"use client";

import { useMemo, useState } from "react";
import { Check, Copy, Minimize2, Maximize2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { copyText } from "@/lib/clipboard";
import { toast } from "@/store/useToastStore";

/** A JSON value opened in the viewer, with an optional raw fallback. */
export interface JsonViewerPayload {
  /** Parsed JSON for highlighting/pretty-print; null when unparseable. */
  value: unknown;
  /** Exact original text, shown verbatim when parsing failed. */
  raw: string;
  /** Column name / label for the dialog title. */
  label?: string;
}

function pretty(value: unknown, indent: 2 | 0): string {
  return indent === 2 ? JSON.stringify(value, null, 2) : String(value);
}

export function JsonViewerDialog({
  payload,
  onOpenChange,
}: {
  payload: JsonViewerPayload | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [compact, setCompact] = useState(false);
  const [copied, setCopied] = useState(false);

  const parseable = payload?.value !== undefined && payload?.value !== null;
  const text = useMemo(() => {
    if (!payload) return "";
    if (!parseable) return payload.raw;
    try {
      return compact
        ? JSON.stringify(payload.value)
        : pretty(payload.value, 2);
    } catch {
      return payload.raw;
    }
  }, [payload, compact, parseable]);

  async function copy() {
    // Copy the exact valid JSON (or raw value when unparseable).
    const toCopy = parseable ? safeStringify(payload!.value) : (payload?.raw ?? "");
    const ok = await copyText(toCopy);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
      toast.success("JSON copied to clipboard");
    } else {
      toast.error("Copy failed — clipboard unavailable");
    }
  }

  return (
    <Dialog open={payload !== null} onOpenChange={onOpenChange}>
      <DialogContent
        aria-labelledby="json-viewer-title"
        data-testid="json-viewer-dialog"
        className="max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle id="json-viewer-title">
            JSON Viewer{payload?.label ? ` — ${payload.label}` : ""}
          </DialogTitle>
          <DialogDescription>
            {parseable
              ? "Read-only formatted view of the stored JSON value."
              : "This value could not be parsed as JSON. Showing the raw text."}
          </DialogDescription>
        </DialogHeader>

        {!parseable ? (
          <p
            role="alert"
            data-testid="json-viewer-invalid"
            className="rounded border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs text-warning"
          >
            Not valid JSON — showing the original raw value.
          </p>
        ) : null}

        <pre
          data-testid="json-viewer-content"
          className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-editor-surface p-3 font-mono text-xs leading-relaxed"
        >
          <code>
            {parseable ? <JsonHighlight code={text} /> : text}
          </code>
        </pre>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {parseable ? (
            <Button
              variant="outline"
              onClick={() => setCompact((c) => !c)}
              data-testid="json-viewer-toggle-compact"
            >
              {compact ? (
                <Maximize2 size={14} aria-hidden="true" />
              ) : (
                <Minimize2 size={14} aria-hidden="true" />
              )}
              {compact ? "Pretty print" : "Compact"}
            </Button>
          ) : null}
          <Button onClick={() => void copy()} data-testid="json-viewer-copy">
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? "Copied" : parseable ? "Copy JSON" : "Copy Raw"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * Minimal JSON syntax highlighter (no dependency): colours keys, strings,
 * numbers, booleans and null via theme-aware classes. Falls back to plain text
 * for anything unexpected.
 */
function JsonHighlight({ code }: { code: string }) {
  const tokens = useMemo(() => tokenizeJson(code), [code]);
  return (
    <>
      {tokens.map((token, index) => {
        if (token.type === "text") return token.text;
        return (
          <span key={index} className={JSON_TOKEN_CLASS[token.type]}>
            {token.text}
          </span>
        );
      })}
    </>
  );
}

type JsonTokenType = "key" | "string" | "number" | "boolean" | "null" | "punct" | "text";
interface JsonToken {
  type: JsonTokenType;
  text: string;
}

const JSON_TOKEN_CLASS: Record<Exclude<JsonTokenType, "text">, string> = {
  key: "text-syntax-keyword",
  string: "text-syntax-string",
  number: "text-syntax-number",
  boolean: "text-syntax-type",
  null: "text-subtle-foreground italic",
  punct: "text-muted-foreground",
};

// Tokenize a JSON string. Values are already syntactically valid here; this
// only needs to visually distinguish token classes, not validate.
function tokenizeJson(code: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\bnull\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(code)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: "text", text: code.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      const isKey = match[2] !== undefined;
      tokens.push({ type: isKey ? "key" : "string", text: match[1] });
      if (isKey) tokens.push({ type: "punct", text: match[2] });
    } else if (match[3] !== undefined) {
      tokens.push({ type: "boolean", text: match[3] });
    } else if (match[0] === "null") {
      tokens.push({ type: "null", text: "null" });
    } else if (match[4] !== undefined) {
      tokens.push({ type: "number", text: match[4] });
    } else if (match[5] !== undefined) {
      tokens.push({ type: "punct", text: match[5] });
    }
    lastIndex = re.lastIndex;
  }
  if (lastIndex < code.length) {
    tokens.push({ type: "text", text: code.slice(lastIndex) });
  }
  return tokens;
}
