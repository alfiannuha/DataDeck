package middleware

import "strings"

// isTauriOrigin reports whether an Origin belongs to the Tauri desktop webview.
//
// Tauri v2 serves the embedded frontend from platform-specific origins:
//   - macOS:            tauri://localhost
//   - Linux:            tauri://localhost
//   - Windows/Android:  http://tauri.localhost (and https://tauri.localhost)
//
// These are the desktop app itself, not a third-party website, so they are
// treated as trusted in addition to the configured allowlist. The configured
// allowlist still governs any other cross-origin caller.
func isTauriOrigin(origin string) bool {
	trimmed := strings.ToLower(strings.TrimSpace(origin))
	if trimmed == "" {
		return false
	}
	return strings.HasPrefix(trimmed, "tauri://localhost") ||
		strings.HasPrefix(trimmed, "http://tauri.localhost") ||
		strings.HasPrefix(trimmed, "https://tauri.localhost")
}
