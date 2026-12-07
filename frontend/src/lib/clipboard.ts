/**
 * Copy text to the clipboard. Returns false when the Clipboard API is
 * unavailable (e.g. insecure context or unsupported environment) instead of
 * throwing, so callers can decide on fallback UX.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    // Desktop (WKWebView): navigator.clipboard is unreliable under the custom
    // protocol; prefer the native clipboard plugin.
    const { isTauri, copyTextDesktop } = await import("@/lib/desktop-io");
    if (isTauri()) {
      try {
        return await copyTextDesktop(text);
      } catch {
        /* fall through to the web API below */
      }
    }
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.clipboard?.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
