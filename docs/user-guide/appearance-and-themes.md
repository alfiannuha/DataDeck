# Appearance & Themes

DataDeck supports **Light**, **Dark**, and **System** themes. Open **Settings**
(the gear icon in the toolbar, or **Help → Settings**) and choose an option under
**Appearance**.

- **System** (default) follows your operating system's light/dark appearance and
  updates live when the OS appearance changes — no restart needed.
- **Light** / **Dark** force that appearance.

Your choice is saved locally and restored on the next launch. When **System** is
selected, the OS-detected appearance is never stored as an explicit preference,
so OS changes keep flowing through.

## Design tokens

All colors come from semantic CSS variables defined in
`frontend/src/app/globals.css` (Light in `:root`, Dark in `.dark`) and exposed to
Tailwind via `@theme inline` (`bg-background`, `text-muted-foreground`,
`border-border`, `text-success`, `text-warning`, `text-destructive`, …).
Components reference these tokens rather than raw hex values, so every module —
shell, sidebar, dialogs, dropdowns, tables, and the SQL editor — follows the
active theme. The SQL editor's chrome and syntax highlighting resolve from the
same tokens (`--syntax-*`), so both themes are readable.

## No flash of the wrong theme

A tiny inline script in `frontend/src/app/layout.tsx` sets the correct `.dark`
class on `<html>` before hydration, based on the stored preference (or the OS
when set to System).
