// DataDeck Tauri v2 desktop shell.
//
// Responsibilities (native only — the database logic stays in the Go backend):
//   1. Load/create the credential encryption key in the OS keychain WITHOUT ever
//      rotating an existing key (reuses service "io.datadeck.desktop", the same
//      identity as the prior Swift launcher, so existing credentials keep
//      working).
//   2. Use a per-user application data directory for the metadata SQLite store
//      (never the process working directory).
//   3. Spawn the bundled Go backend as a sidecar on a DYNAMIC loopback port
//      (PORT=0), read the structured "listening" log line to learn the actual
//      endpoint, and expose it to the frontend via the `api_base_url` command.
//   4. Stop the sidecar gracefully when the app exits.

use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use serde::Deserialize;
use tauri::{Manager, RunEvent, State};

const KEYCHAIN_SERVICE: &str = "io.datadeck.desktop";
const KEYCHAIN_ACCOUNT: &str = "encryption-key";

/// Shared state: the resolved API base URL (empty until the sidecar is ready)
/// and the child process handle so we can terminate it on exit.
struct BackendState {
    api_base_url: Mutex<String>,
    child: Mutex<Option<Child>>,
}

/// Backstop: if the app process tears down without going through the event
/// loop's shutdown (e.g. SIGTERM from OS logout), make sure the Go sidecar is
/// not orphaned. Child::kill is best-effort; gracefully-shut paths already
/// cleared the slot, so this is a no-op there.
impl Drop for BackendState {
    fn drop(&mut self) {
        if let Ok(mut slot) = self.child.lock() {
            if let Some(mut child) = slot.take() {
                #[cfg(unix)]
                {
                    let pid = child.id();
                    let _ = Command::new("kill").arg("-TERM").arg(pid.to_string()).status();
                    let _ = child.wait();
                }
                #[cfg(not(unix))]
                {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
        }
    }
}

/// The subset of the backend's structured "listening" log line we need.
#[derive(Deserialize)]
struct ListeningLine {
    msg: String,
    #[serde(default)]
    port: u16,
}

/// One-time migration from the prior Swift launcher's `~/.datadeck/` store.
/// If the desktop data dir has no `datadeck.db` yet but an old one exists, copy
/// it so existing connections/credentials keep working after moving to Tauri.
/// The encryption key is migrated separately (from the Keychain) in
/// `load_or_create_key`, matching the old launcher's storage.
fn migrate_legacy_store(dir: &std::path::Path) {
    let new_db = dir.join("datadeck.db");
    if new_db.exists() {
        return; // already migrated / first-class store present
    }
    let Ok(home) = std::env::var("HOME") else { return };
    let legacy_db = std::path::Path::new(&home).join(".datadeck").join("datadeck.db");
    if legacy_db.exists() {
        if std::fs::copy(&legacy_db, &new_db).is_ok() {
            eprintln!("DataDeck: migrated legacy store from {}", legacy_db.display());
        }
    }
}

/// Load the credential encryption key. Strategy (never rotates an existing key):
///   1. `ENCRYPTION_KEY` env (dev/test override) wins.
///   2. `<app_data_dir>/encryption.key` (0600) is the desktop source of truth.
///   3. On first run, migrate a legacy keychain entry (the prior Swift launcher
///      stored 32 raw bytes under service "io.datadeck.desktop") into the file if
///      present; this runs off the UI path only when no key file exists yet.
///   4. Otherwise generate a new 32-byte key and persist it 0600.
///
/// Using a file avoids macOS keychain authorization prompts that would block the
/// UI on ad-hoc/unsigned builds, while still preserving any existing key by
/// migrating it once.
fn load_or_create_key(dir: &std::path::Path) -> Result<String, String> {
    if let Ok(k) = std::env::var("ENCRYPTION_KEY") {
        if !k.trim().is_empty() {
            return Ok(k.trim().to_string());
        }
    }
    let key_path = dir.join("encryption.key");
    if let Ok(bytes) = std::fs::read(&key_path) {
        return normalize_key(&bytes);
    }
    // First run: try to migrate the legacy keychain key, but bounded so an
    // authorization prompt on an ad-hoc build cannot hang startup.
    if let Some(migrated) = read_legacy_keychain_bounded() {
        let _ = write_key_file(&key_path, migrated.as_bytes());
        return Ok(migrated);
    }
    let generated = generate_key_bytes()?;
    write_key_file(&key_path, &generated)?;
    Ok(hex(&generated))
}

/// Persist raw key bytes to a 0600 file, atomically via a temp file + rename.
fn write_key_file(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("create key dir: {e}"))?;
    }
    let tmp = path.with_extension("key.tmp");
    {
        let mut opts = std::fs::OpenOptions::new();
        opts.create(true).truncate(true).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts.open(&tmp).map_err(|e| format!("open key tmp: {e}"))?;
        f.write_all(bytes).map_err(|e| format!("write key: {e}"))?;
    }
    std::fs::rename(&tmp, path).map_err(|e| format!("rename key: {e}"))?;
    Ok(())
}

/// Accept a raw 32-byte or 64-hex-char key file and return the hex form.
fn normalize_key(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() == 32 {
        return Ok(hex(bytes));
    }
    let trimmed: Vec<u8> = bytes.iter().copied().filter(|b| !b.is_ascii_whitespace()).collect();
    if trimmed.len() == 64 && trimmed.iter().all(|b| b.is_ascii_hexdigit()) {
        return String::from_utf8(trimmed).map_err(|_| "key file invalid".to_string());
    }
    Err(format!("encryption.key has unexpected content (len {})", bytes.len()))
}

/// Best-effort read of the legacy Swift launcher keychain entry (32 raw bytes),
/// bounded to 3s so an ad-hoc/unsigned build's authorization prompt cannot hang
/// startup. If it does not return in time, we fall through to generating a key
/// (only when no key file existed yet).
fn read_legacy_keychain_bounded() -> Option<String> {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let result = keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)
            .ok()
            .and_then(|e| e.get_secret().ok())
            .and_then(|secret| {
                // Accept either the raw 32-byte key or a 64-char hex string (the
                // two historical representations used by prior launchers).
                if secret.len() == 32 {
                    Some(hex(&secret))
                } else if secret.len() == 64 && secret.iter().all(|b| b.is_ascii_hexdigit()) {
                    String::from_utf8(secret).ok()
                } else {
                    None
                }
            });
        let _ = tx.send(result);
    });
    rx.recv_timeout(std::time::Duration::from_secs(5)).ok().flatten()
}

fn hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

/// 32 cryptographically random bytes for the AES-256 credential key.
fn generate_key_bytes() -> Result<[u8; 32], String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| format!("secure random failed: {e}"))?;
    Ok(bytes)
}

/// Spawn a background reader on the child's stdout that finds the "listening"
/// line and reports the bound port, while CONTINUING to drain stdout for the
/// process lifetime. Draining is essential: if we stop reading and drop the pipe,
/// the backend's next stdout write triggers SIGPIPE and the process dies.
fn spawn_stdout_reader(stdout: std::process::ChildStdout, port_tx: std::sync::mpsc::Sender<u16>) {
    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        let mut reported = false;
        // Drain for the whole process lifetime: stopping early would close the
        // pipe and the backend would die on its next stdout write (SIGPIPE).
        for line in reader.lines() {
            let Ok(line) = line else { break };
            if !reported {
                if let Ok(parsed) = serde_json::from_str::<ListeningLine>(&line) {
                    if parsed.msg == "listening" && parsed.port != 0 {
                        let _ = port_tx.send(parsed.port);
                        reported = true;
                    }
                }
            }
        }
    });
}

fn data_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("resolve app data dir: {e}"))
}

fn start_backend(app: &tauri::AppHandle, state: &BackendState) -> Result<(), String> {
    // Resolve the bundled sidecar next to the main executable. Tauri names the
    // sidecar with the target-triple suffix in the bundle; in development the
    // external binary lives under src-tauri/binaries with the same suffix.
    let exe_dir = std::env::current_exe()
        .map_err(|e| format!("current exe: {e}"))?
        .parent()
        .map(|p| p.to_path_buf())
        .ok_or_else(|| "no exe dir".to_string())?;
    let dir = data_dir(app)?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("create data dir: {e}"))?;
    migrate_legacy_store(&dir);
    let key = load_or_create_key(&dir)?;
    let storage = dir.join("datadeck.db");

    // Prefer the sidecar next to the executable; fall back to the dev path.
    let sidecar = find_sidecar(&exe_dir)?;

    let mut cmd = Command::new(&sidecar);
    cmd.env("HOST", "127.0.0.1")
        .env("PORT", "0")
        .env("ENVIRONMENT", "production")
        .env("LOG_LEVEL", "info")
        .env("STORAGE_PATH", &storage)
        .env("ENCRYPTION_KEY", &key)
        .env_remove("ALLOW_REMOTE")
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .current_dir(&dir);

    let mut child = cmd.spawn().map_err(|e| format!("spawn backend: {e}"))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "backend stdout unavailable".to_string())?;
    let (port_tx, port_rx) = std::sync::mpsc::channel::<u16>();
    spawn_stdout_reader(stdout, port_tx);
    let port = port_rx
        .recv_timeout(std::time::Duration::from_secs(20))
        .map_err(|_| "backend did not report a listening port before timeout".to_string())?;
    let base = format!("http://127.0.0.1:{port}");

    if let Ok(mut url) = state.api_base_url.lock() {
        *url = base.clone();
    }
    if let Ok(mut slot) = state.child.lock() {
        *slot = Some(child);
    }
    // Re-attach a stderr-less monitor: if the backend dies, clear the URL so the
    // frontend surfaces the failure instead of hitting a dead endpoint.
    spawn_exit_watcher(base, app.clone());
    Ok(())
}

/// Locate the bundled sidecar: Tauri copies `datadeck-<triple>` into the app
/// bundle; in `cargo run` the file lives in `src-tauri/binaries/`.
fn find_sidecar(exe_dir: &std::path::Path) -> Result<std::path::PathBuf, String> {
    let triple = option_env!("TARGET").unwrap_or("");
    // 1) Next to the executable (bundled .app: Contents/MacOS/datadeck-<triple>).
    if !triple.is_empty() {
        let bundled = exe_dir.join(format!("datadeck-backend-{triple}"));
        if bundled.exists() {
            return Ok(bundled);
        }
    }
    // 2) Dev: src-tauri/binaries/datadeck-<triple> or src-tauri/binaries/datadeck.
    let binaries = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
    if !triple.is_empty() {
        let dev = binaries.join(format!("datadeck-backend-{triple}"));
        if dev.exists() {
            return Ok(dev);
        }
    }
    let plain = binaries.join("datadeck-backend");
    if plain.exists() {
        return Ok(plain);
    }
    // 3) Next to the executable without a triple suffix (defensive).
    let plain_exe = exe_dir.join("datadeck-backend");
    if plain_exe.exists() {
        return Ok(plain_exe);
    }
    Err(format!(
        "backend sidecar not found (looked for datadeck-backend-{triple}); build it with scripts/build-tauri-sidecar.sh"
    ))
}

fn spawn_exit_watcher(base: String, app: tauri::AppHandle) {
    std::thread::spawn(move || {
        // Poll the health endpoint; if it stops responding for a sustained
        // window, clear the URL so the UI reports the backend is unavailable.
        let health = format!("{base}/api/v1/health");
        let mut failures = 0;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(3));
            let ok = ureq_get_ok(&health);
            if ok {
                failures = 0;
                continue;
            }
            failures += 1;
            if failures >= 3 {
                if let Some(state) = app.try_state::<BackendState>() {
                    if let Ok(mut url) = state.api_base_url.lock() {
                        url.clear();
                    }
                }
                return;
            }
        }
    });
}

/// Minimal health probe without adding an HTTP client dependency.
fn ureq_get_ok(url: &str) -> bool {
    use std::io::{Read, Write};
    let Some(rest) = url.strip_prefix("http://") else {
        return false;
    };
    let (host, path) = match rest.split_once('/') {
        Some((h, p)) => (h, format!("/{p}")),
        None => (rest, "/".to_string()),
    };
    let addr = host.parse::<std::net::SocketAddr>();
    let Ok(addr) = addr else {
        // host is host:port already (e.g. 127.0.0.1:58706) — parse succeeds.
        return false;
    };
    let Ok(mut stream) = std::net::TcpStream::connect_timeout(&addr, std::time::Duration::from_secs(1)) else {
        return false;
    };
    let req = format!("GET {path} HTTP/1.0\r\nHost: {host}\r\n\r\n");
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 64];
    match stream.read(&mut buf) {
        Ok(n) => String::from_utf8_lossy(&buf[..n]).starts_with("HTTP/1.0 200") || String::from_utf8_lossy(&buf[..n]).starts_with("HTTP/1.1 200"),
        Err(_) => false,
    }
}

/// Frontend command: returns the sidecar base URL, waiting (bounded) for it to
/// become available so the first request never races startup.
#[tauri::command]
fn api_base_url(state: State<'_, BackendState>) -> Result<String, String> {
    for _ in 0..100 {
        if let Ok(url) = state.api_base_url.lock() {
            if !url.is_empty() {
                return Ok(url.clone());
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    Err("backend not ready".to_string())
}

fn shutdown(state: &BackendState) {
    if let Ok(mut slot) = state.child.lock() {
        if let Some(mut child) = slot.take() {
            // The Go backend handles SIGTERM/SIGINT via its signal context and
            // performs a graceful shutdown (pools closed, storage flushed).
            #[cfg(unix)]
            {
                // Send SIGTERM for graceful shutdown.
                let pid = child.id();
                let _ = Command::new("kill").arg("-TERM").arg(pid.to_string()).status();
                let _ = child.wait();
            }
            #[cfg(not(unix))]
            {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

pub fn run() {
    let state = BackendState {
        api_base_url: Mutex::new(String::new()),
        child: Mutex::new(None),
    };

    let app = tauri::Builder::default()
        // MUST be the first plugin: it lets a second launch detect the running
        // instance and exit early, before .setup() runs — so the second process
        // never starts its own Go sidecar or opens the metadata SQLite store.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            // The first instance received a re-launch attempt. Focus (and
            // restore/shown) its main window. Never start the backend here.
            //
            // argv/cwd from the second launch are intentionally ignored for now;
            // they must not influence storage location or the encryption key.
            // (Future: open-file / deep-link handling can read argv here.)
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        // Whole-app self-update: downloads the signed .app.tar.gz, verifies its
        // signature against the configured pubkey, replaces the bundle and
        // relaunches. The Go backend's own updater only swaps the sidecar and
        // cannot deliver a new frontend, so desktop uses this instead.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![api_base_url])
        .setup(|app| {
            // Install the standard macOS menu (App/File/Edit/View/Window/Help).
            // WKWebView only receives Cmd+C/V/X/A/Z etc. when a native menu binds
            // those accelerators; without this menu, text editing and clipboard
            // shortcuts silently do nothing in the desktop app.
            if let Ok(menu) = tauri::menu::Menu::default(app.handle()) {
                let _ = app.set_menu(menu);
            }
            let handle = app.handle().clone();
            let state = handle.state::<BackendState>();
            if let Err(e) = start_backend(&handle, &state) {
                eprintln!("DataDeck backend failed to start: {e}");
            } else {
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error building DataDeck application");

    app.run(|handle, event| {
        if let RunEvent::ExitRequested { .. } | RunEvent::Exit = event {
            let state = handle.state::<BackendState>();
            shutdown(&state);
        }
    });
}
