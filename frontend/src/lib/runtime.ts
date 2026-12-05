"use client";

import { setApiBaseUrl } from "@/lib/api-client";

/**
 * Runtime environment adapter (v0.7.9 desktop).
 *
 * The same frontend bundle runs in two environments:
 *   - Web/PWA: served by a web server; the API base URL is the build-time
 *     default (or same-origin). Nothing to resolve.
 *   - Tauri desktop: served by the Tauri webview; the Go sidecar binds a dynamic
 *     loopback port and the Tauri shell exposes it via the `api_base_url`
 *     command. We must fetch and apply that URL before any API request fires.
 *
 * Detection uses the Tauri v2 internals marker so we never import Tauri JS APIs
 * into the Web/PWA bundle (they would be undefined there and the extra bundle
 * weight is unnecessary).
 */

interface TauriInternals {
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

function tauriInternals(): TauriInternals | null {
  if (typeof window === "undefined") return null;
  const marker = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals })
    .__TAURI_INTERNALS__;
  return marker && typeof marker.invoke === "function" ? marker : null;
}

export function isTauriRuntime(): boolean {
  return tauriInternals() !== null;
}

/**
 * Resolve and apply the runtime API base URL. Resolves immediately for the web
 * build; for the desktop build it waits for the Tauri shell to report the
 * sidecar's endpoint. Throws if the desktop endpoint cannot be obtained so the
 * UI can show a clear startup failure instead of firing requests at nothing.
 */
export async function initRuntime(): Promise<void> {
  if (!tauriInternals()) return; // Web/PWA: keep the build-time base URL.
  // Load the official Tauri API only in the desktop runtime so the Web/PWA
  // bundle never depends on it at runtime.
  const { invoke } = await import("@tauri-apps/api/core");
  const base = await invoke<string>("api_base_url");
  if (typeof base !== "string" || base.length === 0) {
    throw new Error("Tauri runtime did not provide an API base URL");
  }
  setApiBaseUrl(base);
}
