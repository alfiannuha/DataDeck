"use client";

/**
 * Desktop I/O helpers for the Tauri runtime (v0.7.9 dogfooding fixes).
 *
 * WKWebView does not honor `<a download>` for blob URLs, and clipboard access
 * from a custom-protocol webview can be restricted. These helpers use the
 * official Tauri plugins when running in the desktop app, and fall back to the
 * standard web behavior otherwise. They are the ONLY place that branches on the
 * runtime; feature code calls `saveBlob`/`copyText`.
 */

function isTauri(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__,
  );
}

/** Show a native Save dialog and write the blob's bytes to the chosen path. */
export async function saveBlobDesktop(
  blob: Blob,
  suggestedName: string,
): Promise<boolean> {
  const { save } = await import("@tauri-apps/plugin-dialog");
  const { writeFile } = await import("@tauri-apps/plugin-fs");
  const path = await save({
    defaultPath: suggestedName,
    title: "Save file",
  });
  if (!path) return false; // user cancelled
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await writeFile(path, bytes);
  return true;
}

/** Copy text using the Tauri clipboard plugin (WKWebView-safe). */
export async function copyTextDesktop(text: string): Promise<boolean> {
  const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
  await writeText(text);
  return true;
}

export { isTauri };
