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

## App icon

Open **Settings → App icon** to choose the icon used in the browser tab and when
saving DataDeck as a web app. Each option shows a live preview before you switch;
the choice is saved locally. Options render from the `APP_ICONS` catalog in
`frontend/src/lib/app-icon.ts`, so adding a new set under
`frontend/public/icons/<id>/` (plus one catalog entry) makes it appear here
automatically.

### macOS application icon (build time)

The `.app` bundle and `.dmg`/`.zip` icons are compiled into the bundle at
packaging time, so they are chosen when building the app rather than at runtime.
`scripts/build-macos-app.sh` reads the icon set from `DATADECK_APP_ICON`
(default: `black-blue-accent`, the primary set) and uses
`frontend/public/icons/<id>/png/datadeck-<id>-1024.png`:

```bash
DATADECK_APP_ICON=black bash scripts/build-macos-app.sh --package
```

To ship a different icon set for a release, add its directory under
`frontend/public/icons/<id>/` and pass `DATADECK_APP_ICON=<id>` to the packaging
script.
