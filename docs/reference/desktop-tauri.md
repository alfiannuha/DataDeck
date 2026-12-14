# DataDeck Desktop (Tauri v2)

DataDeck also ships as a native desktop app built with **Tauri v2**, on the
`tauri-version` branch. It is the same UI (Next.js static export) and the same Go
backend; Tauri bundles them into a macOS `.app` (and `.dmg`) with its own window
and icon — no browser tab, no Node runtime.

> DataDeck now ships **desktop-only** on `main`: the app runs as a native Tauri
> window and the browser/PWA install surface (service worker, web install) has
> been removed. The Go backend still serves an API; it no longer *is* the UI.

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

## Auto-update (desktop)

The desktop app updates through **`tauri-plugin-updater`**, which downloads a
signed `DataDeck.app.tar.gz`, verifies its signature, replaces the whole `.app`
bundle and relaunches. This is required because the Tauri webview serves the UI
from assets embedded in the app binary — the old Go sidecar self-updater could
only swap the backend sidecar, never the frontend. The Go backend's own
`/api/v1/update/*` updater is still used by the web/server build (non-Tauri
runtime), where the Go binary serves the embedded SPA.

Signing keys (one-time):

```bash
# Private key stays OUTSIDE the repo. Never commit it or paste it into CI logs.
npx tauri signer generate -w ~/.tauri/datadeck.key
# The public key is already set in tauri.conf.json → plugins.updater.pubkey.
```

To publish a desktop update:

```bash
# 1. Bump VERSION, tauri.conf.json version, and Cargo.toml version (semver).
# 2. Build with the private key so Tauri signs the updater bundle.
export TAURI_SIGNING_PRIVATE_KEY=~/.tauri/datadeck.key
make tauri-build-macos
#   → bundle/macos/DataDeck.app                (the app)
#   → bundle/macos/DataDeck.app.tar.gz         (updater bundle)
#   → bundle/macos/DataDeck.app.tar.gz.sig     (its signature)
# 3. Upload DataDeck.app.tar.gz and DataDeck.app.tar.gz.sig to the release,
#    then generate and upload the manifest:
node scripts/generate-latest-json.mjs --version <ver> --arch aarch64
#    → latest.json   (upload it to the same release)
```

The app checks `https://github.com/alfiannuha/DataDeck/releases/latest/download/latest.json`.
CI supplies the key via the `TAURI_SIGNING_PRIVATE_KEY` secret; builds without it
run `tauri build --no-sign` (bundles are produced but cannot be used for updates).

Migration note: desktop builds up to v0.9.2 used the Go sidecar updater, which
cannot install a Tauri update. An existing install must be replaced **once** with
a build that contains `tauri-plugin-updater`; subsequent updates are in-app.

## Testing

- Static export: `cd frontend && npm run build:static`.
- Backend: `cd backend && go build ./... && go test ./...` (includes the dynamic
  port + Tauri-origin middleware tests).
- Frontend: `cd frontend && npm run lint && npm run typecheck && npm run test`.
- Desktop smoke: build the sidecar + app, launch the `.app`, confirm the sidecar
  binds a port and `/api/v1/health` responds; quit and confirm no
  `datadeck-backend` process remains.

## Personal installation (macOS, ad-hoc signed)

DataDeck's macOS builds are **ad-hoc signed, not notarized** (personal use; no
Apple Developer Program). An ad-hoc signature makes the bundle *integrity-valid*
(so macOS no longer reports "DataDeck is damaged and can't be opened"), but
Gatekeeper still treats it as from an unidentified developer. A browser-downloaded
copy therefore needs a one-time, per-app approval.

1. Download `DataDeck-<ver>-macos-arm64.dmg` from the official GitHub Release
   (`https://github.com/alfiannuha/DataDeck/releases`). Do not use third-party mirrors.
2. Verify the checksum before opening:
   ```bash
   shasum -a 256 ~/Downloads/DataDeck-<ver>-macos-arm64.dmg
   # compare against the checksums published in the same release
   ```
3. Open the DMG and drag **DataDeck** into **Applications**.
4. First launch — only if macOS blocks it:
   - Use **System Settings → Privacy & Security → Open Anyway**, or right-click
     the app → **Open** → **Open**.
   - If still blocked, and you have verified the checksum and the path, clear the
     quarantine flag on that one app:
     ```bash
     xattr -dr com.apple.quarantine "/Applications/DataDeck.app"
     ```
     or use the guarded helper (verifies the bundle id `io.datadeck.desktop`,
     warns, asks for confirmation, touches only the given app):
     ```bash
     scripts/remove-quarantine.sh "/Applications/DataDeck.app"
     ```
5. Launch DataDeck. In-app updates then replace the whole signed `.app` on
   future releases.

Why the block happens: the app is ad-hoc signed, not Developer-ID signed or
notarized, so Gatekeeper cannot verify it. This is expected for personal,
non-notarized builds. Clearing quarantine only affects that one bundle — it does
**not** disable Gatekeeper/SIP or make the app trusted. Never run
`sudo spctl --master-disable`.

## Known limitations

- **Not notarized / not Developer ID signed.** The `.app`/`.dmg` are ad-hoc
  signed (see *Personal installation* above). Ad-hoc signing is not equivalent to
  Developer ID + notarization.
- Priority target is macOS Apple Silicon; other targets build the same way by
  passing the corresponding Rust triple to `scripts/build-tauri-sidecar.sh` and
  `tauri build --target`.
- The encryption key currently uses a 0600 file (see above) to avoid ad-hoc
  Keychain prompts; migrate to Keychain once signed with a stable identity.

## WKWebView compatibility fixes (dogfooding)

These were found using the built `.app` (not dev mode) and fixed at the root
cause.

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
  cancelled dialog leaves the dialog open.
- **Clipboard.** `copyText` uses `@tauri-apps/plugin-clipboard-manager` in the
  desktop runtime (custom-protocol webviews can restrict `navigator.clipboard`),
  falling back to `navigator.clipboard` on the web.
- **SQLite file selection.** The connection form gains a desktop-only
  **Browse…** button (native open dialog) beside the database path field; the
  typed path still works.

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
pushes/PRs to **`main`/`tauri-version`** and on manual dispatch. It uploads
per-target artifacts; it does **not** create tags or releases. Distribution type
is always **PERSONAL / NOT NOTARIZED**.

Stages:

1. **checks** (ubuntu): frontend lint + typecheck + tests, Go build/vet/tests,
   and `cargo check --locked`.
2. **build** (matrix): install Go/Node/Rust + the target triple, build the Go
   sidecar for *that* triple via `scripts/build-tauri-sidecar.sh <triple>`, then
   `tauri build --target <triple> --bundles <list> --ci`, then **validate** and
   upload a per-target artifact.

| Matrix | Runner | Target | Bundles |
| --- | --- | --- | --- |
| macos-arm64 | `macos-latest` | `aarch64-apple-darwin` | app, dmg |
| macos-x64 | `macos-latest` | `x86_64-apple-darwin` (cross-compiled) | app, dmg |
| windows-x64 | `windows-2022` | `x86_64-pc-windows-msvc` | nsis, msi |
| linux-x64 | `ubuntu-22.04` | `x86_64-unknown-linux-gnu` | appimage, deb |

The macOS job **fails** if: `Contents/_CodeSignature/CodeResources` is missing,
`codesign --verify --deep --strict` fails, the sidecar is signed with the wrong
arch, `hdiutil verify` fails, or `DataDeck.app.tar.gz.sig` is missing. It needs
the `TAURI_SIGNING_PRIVATE_KEY` repo secret to sign the updater bundle.

## Build & release checklist (avoid regressions)

These are the exact failure modes hit before — follow them on every feature/fix
that touches the desktop build.

**1. Version bump (all of them) — then verify.**
Bump `VERSION`, `backend/internal/version/version.go`,
`frontend/package.json`, `frontend/package-lock.json` (2 spots: root `version`
and `packages[""].version`), `frontend/src/lib/build-info.ts` fallback,
`docker/Dockerfile` (both `ARG VERSION=` lines), `frontend/src-tauri/tauri.conf.json`,
and `frontend/src-tauri/Cargo.toml` (+ refresh `Cargo.lock` via
`cd frontend/src-tauri && cargo check`). Then run:
```bash
bash scripts/check-version.sh   # must print "VERSION CONSISTENCY: OK"
```

**2. macOS signing MUST be set — or the app is "damaged".**
`tauri.conf.json` → `bundle.macOS.signingIdentity: "-"` (ad-hoc) and
`hardenedRuntime: false` must stay. If `signingIdentity` is unset, Tauri skips
bundle signing, `_CodeSignature` is absent, and macOS reports **"DataDeck is
damaged and can't be opened"**. Never ship a `.app` without
`Contents/_CodeSignature/CodeResources`.

**3. Sidecar architecture must match the target.**
Always build it with an explicit triple:
`bash scripts/build-tauri-sidecar.sh <target-triple>` (never a host-arch binary).

**4. Updater signing keypair is permanent.**
The `plugins.updater.pubkey` in `tauri.conf.json` must match the private key at
`~/.tauri/datadeck.key` (also stored as the `TAURI_SIGNING_PRIVATE_KEY` CI
secret). **Never rotate/regenerate** it — existing installs would stop updating.
Never commit the private key. Build with:
```bash
export TAURI_SIGNING_PRIVATE_KEY="$HOME/.tauri/datadeck.key"
```

**5. Verify before shipping (local build).**
```bash
bash scripts/verify-macos-bundle.sh \
  frontend/src-tauri/target/aarch64-apple-darwin/release/bundle
```
This checks `_CodeSignature`, `codesign --verify --deep --strict`, sidecar arch,
`hdiutil verify`, and the updater `.sig`. It must PASS before you publish.

**6. CI runners: use `macos-latest`, not old labels.**
`macos-14`/`macos-13` are retired here — jobs on those labels are **cancelled
with 0 steps** (never get a runner). Keep `macos-latest`. `concurrency.
cancel-in-progress` stays `false` so queued mac jobs aren't dropped.

**7. Keep the Go toolchain patched.**
`release.yml` runs `govulncheck`; stale stdlib (e.g. `go1.26.11`) fails the gate
and blocks the release. Keep `go-version` in every workflow and the
`golang:<ver>-alpine` image in `docker/Dockerfile` on a patched Go.

**8. Publishing a desktop release.**
Publish the DMG + `DataDeck.app.tar.gz` + `.sig` + `latest.json` (from
`scripts/generate-latest-json.mjs`) + checksums. Label the release
**Personal / Not notarized**. Never run `sudo spctl --master-disable`, never
disable SIP, never modify the `.app` after it is signed.

Run the desktop workflow manually: **Actions → Tauri desktop build → Run
workflow** (select `main`).
