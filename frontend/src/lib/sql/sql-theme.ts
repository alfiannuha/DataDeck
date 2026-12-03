import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

/**
 * Editor chrome and syntax highlighting wired to DataDeck design tokens (CSS
 * variables). All colors resolve from the active theme, so a single theme
 * definition follows Light and Dark without rebuilding the editor.
 */
export const dataDeckEditorTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "var(--editor-surface)",
    color: "var(--foreground)",
  },
  ".cm-scroller": { fontFamily: "var(--font-mono, monospace)", fontSize: "13px" },
  ".cm-content": { caretColor: "var(--primary)" },
  ".cm-gutters": {
    backgroundColor: "var(--editor-surface)",
    color: "var(--subtle-foreground)",
    border: "none",
  },
  ".cm-activeLine": { backgroundColor: "var(--hover)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--hover)" },
  "&.cm-focused": { outline: "none" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    { backgroundColor: "var(--selection) !important" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--primary)" },
  ".cm-tooltip": {
    backgroundColor: "var(--panel-raised)",
    border: "1px solid var(--border)",
    color: "var(--foreground)",
  },
  ".cm-tooltip-autocomplete ul li[aria-selected]": {
    backgroundColor: "var(--primary)",
    color: "var(--primary-foreground)",
  },
});

export const dataDeckHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--syntax-keyword)" },
  { tag: tags.string, color: "var(--syntax-string)" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--syntax-number)" },
  { tag: tags.comment, color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: tags.operator, color: "var(--syntax-operator)" },
  { tag: [tags.typeName, tags.className], color: "var(--syntax-type)" },
  { tag: [tags.variableName, tags.propertyName], color: "var(--syntax-variable)" },
]);

export const dataDeckSyntaxHighlighting = syntaxHighlighting(
  dataDeckHighlightStyle,
);
