# DataDeck Desktop (Tauri v2)

DataDeck also ships as a native desktop app built with **Tauri v2**, on the
`tauri-version` branch. It is the same UI (Next.js static export) and the same Go
backend; Tauri bundles them into a macOS `.app` (and `.dmg`) with its own window
and icon — no browser tab, no Node runtime.

> The Web/PWA path on `main` is unchanged. This document covers the desktop
> variant.

## Architecture

```text
Tauri (Rust shell)
├── Webview  ── loads the Next.js static export (frontend/out, embedded) ──
│              frontend calls the Go API over HTTP at 127.0.0.1:<port>
└── Sidecar  ── Go backend (datadeck-backend-<target-triple>)
               binds 127.0.0.1:0 (OS-assigned port), serves /api/v1
```

Lifecycle:

1. Tauri starts and spawns the Go sidecar with `PORT=0`, a per-user data
   directory, and the encryption key.
2. The backend binds a dynamic loopback port and writes a structured
   `{"msg":"listening","port":N,...}` line to stdout.
3. The Rust shell reads that line and stores the base URL; the frontend's
   `RuntimeGate` calls the `api_base_url` command and applies it to the API
   client before any request is made.
4. On quit, Tauri sends SIGTERM to the sidecar; the Go backend performs a
   graceful shutdown (pools closed, storage flushed). No zombie processes.

## Storage & encryption key

- Data directory (macOS): `~/Library/Application Support/io.datadeck.desktop/`
  with `datadeck.db` (metadata) and `encryption.key` (0600, 32 raw bytes).
- **Never rotates** the key. On first run it migrates an existing key from the
  legacy macOS Keychain entry (service `io.datadeck.desktop`, account
  `encryption-key`) if present, so credentials saved by the previous Swift
  launcher keep working. If no key exists, a new one is generated and stored 0600.
- `ENCRYPTION_KEY` env overrides the file (development/testing only).
- The key is passed to the sidecar via env, never argv, and never logged.

> The key is stored in a 0600 file rather than the Keychain because an
> ad-hoc/unsigned build triggers a macOS Keychain authorization prompt on every
> run (the binary's code signature changes each build), which would block
> startup. The file is protected by macOS file permissions and the
> `~/Library/Application Support` directory's default ACLs. For a hardened build,
> re-enable Keychain storage once the app is signed with a stable Developer ID.

## Security

- The backend binds **only** `127.0.0.1` (loopback); remote binding still
  requires `ALLOW_REMOTE=1`. The sidecar never sets it.
- CORS and CSRF treat the Tauri webview origins (`tauri://localhost`,
  `http://tauri.localhost`) as trusted (they are the app itself), in addition to
  the configured allowlist. A malicious website cannot drive the local API
  because its `Origin` is neither same-origin, allowlisted, nor a Tauri origin.

## Prerequisites

- Rust (stable) + cargo
- Node.js (for building the frontend)
- Go (for the sidecar)
- macOS: Xcode Command Line Tools

```bash
# one-time
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

## Build & run

```bash
# 1. Build the Go sidecar for the host triple → src-tauri/binaries/
make tauri-sidecar

# 2. Development (opens the Tauri window; loads the static export)
make tauri-dev

# 3. Production macOS Apple Silicon .app + .dmg
make tauri-build-macos
#   → frontend/src-tauri/target/aarch64-apple-darwin/release/bundle/macos/DataDeck.app
#   → frontend/src-tauri/target/aarch64-apple-darwin/release/bundle/dmg/DataDeck_<ver>_aarch64.dmg
```

`make tauri-build` builds for the host target. The frontend is compiled with
`npm run build:static` (Tauri `beforeBuildCommand`), producing `frontend/out`
which Tauri embeds at compile time — no Node server is needed at runtime.

## Testing

- Static export: `cd frontend && npm run build:static`.
- Backend: `cd backend && go build ./... && go test ./...` (includes the dynamic
  port + Tauri-origin middleware tests).
- Frontend: `cd frontend && npm run lint && npm run typecheck && npm run test`.
- Desktop smoke: build the sidecar + app, launch the `.app`, confirm the sidecar
  binds a port and `/api/v1/health` responds; quit and confirm no
  `datadeck-backend` process remains.

## Known limitations

- **Not notarized / not Developer ID signed.** The `.app`/`.dmg` are ad-hoc
  signed. On first launch Gatekeeper warns: right-click → Open, or
  `xattr -dr com.apple.quarantine /Applications/DataDeck.app`. Ad-hoc signing is
  not equivalent to Developer ID + notarization.
- Priority target is macOS Apple Silicon; other targets build the same way by
  passing the corresponding Rust triple to `scripts/build-tauri-sidecar.sh` and
  `tauri build --target`.
- The encryption key currently uses a 0600 file (see above) to avoid ad-hoc
  Keychain prompts; migrate to Keychain once signed with a stable identity.

## WKWebView compatibility fixes (dogfooding)

These were found using the built `.app` (not dev mode) and fixed at the root
cause. Each only affects the desktop runtime; the Web/PWA path is unchanged.

- **Native macOS menu (Edit shortcuts).** Tauri does not install a menu by
  default, so WKWebView never received ⌘C/⌘V/⌘X/⌘A/⌘Z (a WKWebView only honors
  key equivalents bound to a menu item). The shell now sets
  `tauri::menu::Menu::default`, which provides the standard App/File/**Edit**
  (Undo, Redo, Cut, Copy, Paste, Select All)/View/Window/Help menus. This makes
  clipboard and text-editing shortcuts work in inputs, textareas, CodeMirror, and
  dialogs without overriding the editor's own Cmd+Enter/Cmd+S handling.
- **File save (export/download).** The web `<a download>` trick is ignored by
  WKWebView. `downloadBlob`/`downloadExport` now open a native **Save** dialog
  (`@tauri-apps/plugin-dialog`) and write bytes with `@tauri-apps/plugin-fs` to
  the user-chosen path. Export dialogs close only after a successful save; a
  cancelled dialog leaves the dialog open. The Web/PWA keeps the browser download.
- **Clipboard.** `copyText` uses `@tauri-apps/plugin-clipboard-manager` in the
  desktop runtime (custom-protocol webviews can restrict `navigator.clipboard`),
  falling back to `navigator.clipboard` on the web.
- **SQLite file selection.** The connection form gains a desktop-only
  **Browse…** button (native open dialog) beside the database path field; the
  typed path still works and the button is hidden on the Web/PWA.

Plugins added: `tauri-plugin-dialog`, `tauri-plugin-fs`,
`tauri-plugin-clipboard-manager` (with scoped capabilities for save/open,
read/write-file, and read/write clipboard text).

## Single instance

DataDeck enforces a single running instance via
`tauri-plugin-single-instance` (registered as the **first** plugin). When the
app is launched again (Dock, Spotlight, or the binary directly), the second
process detects the running instance, focuses/restores the first window, and
**exits before `setup()` runs** — so it never starts a second Go sidecar, never
opens the metadata SQLite store again, and never binds a second port. This also
holds when the second launch races the first during startup (the second process
blocks on the single-instance socket until the first is ready, then exits).

- The sidecar is started **only** in the first instance's `setup()`; the
  single-instance callback never starts the backend.
- `argv`/`cwd` from the second launch are ignored for now and must never affect
  storage location or the encryption key (documented for future open-file /
  deep-link support).
- Shutdown: Cmd+Q / window close / quit run `RunEvent::Exit` → SIGTERM to the
  sidecar (graceful backend shutdown). A `Drop` backstop on the state also
  terminates the child on unwind. Verified: after quit, zero `datadeck` and zero
  `datadeck-backend` processes remain.
- Platform: works on macOS/Windows/Linux; the Linux build pulls `zbus` for DBus
  IPC. Snap/Flatpak single-instance behavior should be re-verified if those
  packaging formats are adopted (sandboxing can affect the socket/lock path).

## CI (GitHub Actions)

`.github/workflows/tauri-build.yml` verifies and builds the desktop app on
pushes/PRs to `tauri-version` and on manual dispatch. It **never** creates tags
or releases and never signs.

Stages:

1. **checks** (ubuntu): frontend lint + typecheck + tests, Go build/vet/tests,
   and `cargo check --locked`.
2. **build** (matrix): for each target, install Go/Node/Rust + the target
   triple, build the Go sidecar for *that* triple via
   `scripts/build-tauri-sidecar.sh <triple>`, then
   `tauri build --target <triple> --bundles <list> --ci`, validate the bundle
   exists, and upload a per-target artifact.

| Matrix | Runner | Target | Bundles |
| --- | --- | --- | --- |
| macos-arm64 | `macos-14` | `aarch64-apple-darwin` | app, dmg |
| macos-x64 | `macos-13` | `x86_64-apple-darwin` | app, dmg |
| windows-x64 | `windows-2022` | `x86_64-pc-windows-msvc` | nsis, msi |
| linux-x64 | `ubuntu-22.04` | `x86_64-unknown-linux-gnu` | appimage, deb |

Artifacts are named `DataDeck-<version>-<platform>` where `<version>` is read
from the repo `VERSION` file (not hardcoded). Linux needs the WebKitGTK 4.1 /
GTK3 / appindicator / librsvg / patchelf packages (installed in the job); the Go
sidecar is CGO-free and statically linked, so no extra runtime libs. Signature:
none (no Developer ID / certs) — macOS output is **not notarized** and Windows
output is unsigned; Gatekeeper/SmartScreen will warn.

Run manually: **Actions → Tauri desktop build → Run workflow** (on the
`tauri-version` branch). Artifacts appear under the run's Artifacts section.
