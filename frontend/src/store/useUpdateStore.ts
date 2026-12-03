"use client";

import { create } from "zustand";

import { BUILD_INFO } from "@/lib/build-info";
import {
  checksumAssetName,
  detectPlatform,
  extractChecksum,
  fetchLatestRelease,
  selectAsset,
  type ReleaseAsset,
  type ReleaseInfo,
} from "@/lib/github-release";
import { isNewer } from "@/lib/version";
import {
  clearReminder,
  getChangelogPending,
  recordCheck,
  reminderDue,
  setReminder,
} from "@/lib/update-persistence";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "verifying"
  | "ready"
  | "error";

interface UpdateStore {
  status: UpdateStatus;
  latest: ReleaseInfo | null;
  asset: ReleaseAsset | null;
  progress: { received: number; total: number } | null;
  error: string | null;
  dialogOpen: boolean;
  /** True when there is a never-seen changelog for a just-installed version. */
  check: (options?: { manual?: boolean }) => Promise<void>;
  openDialog: () => void;
  closeDialog: () => void;
  remindLater: () => void;
  startUpdate: () => Promise<void>;
  dismissError: () => void;
}

let checking = false;

export const useUpdateStore = create<UpdateStore>((set, get) => ({
  status: "idle",
  latest: null,
  asset: null,
  progress: null,
  error: null,
  dialogOpen: false,

  async check(options?: { manual?: boolean }) {
    if (checking || get().status === "downloading" || get().status === "verifying") return;
    checking = true;
    set({ status: "checking", error: null });
    try {
      const latest = await fetchLatestRelease({ channel: BUILD_INFO.channel });
      recordCheck(latest?.tag_name ?? null);
      if (latest && isNewer(latest.tag_name, BUILD_INFO.version)) {
        set({ latest, status: "available" });
        // Reminder gate applies to automatic checks; a manual check always opens
        // the dialog so the user gets explicit feedback.
        if (options?.manual || reminderDue(latest.tag_name)) {
          set({ dialogOpen: true });
        }
      } else {
        clearReminder();
        set({ latest: null, status: "idle" });
        if (options?.manual) set({ dialogOpen: true });
      }
    } catch {
      // Offline / rate-limited / unavailable: never disrupt the app.
      set({ status: "idle", error: null });
    } finally {
      checking = false;
    }
  },

  openDialog() {
    set({ dialogOpen: true });
  },

  closeDialog() {
    set({ dialogOpen: false });
  },

  remindLater() {
    const latest = get().latest;
    if (latest) setReminder(latest.tag_name);
    set({ dialogOpen: false });
  },

  async startUpdate() {
    const latest = get().latest;
    if (!latest) return;
    const platform = detectPlatform();
    const asset = selectAsset(latest.assets, latest.tag_name, platform);
    if (!asset) {
      set({ status: "error", error: `No update asset is available for ${platform.os}/${platform.arch}.` });
      return;
    }
    set({ status: "downloading", asset, progress: null, error: null });
    try {
      const checksumName = checksumAssetName(platform);
      let checksum: string | null = null;
      if (checksumName) {
        const checksumAsset = latest.assets.find((a) => a.name === checksumName);
        if (checksumAsset) {
          const checksumResponse = await fetch(checksumAsset.browser_download_url, { cache: "no-store" });
          if (checksumResponse.ok) {
            checksum = extractChecksum(await checksumResponse.text(), asset.name);
          }
        }
      }

      const received = await downloadWithProgress(asset.browser_download_url, asset.size, (receivedBytes, total) =>
        set({ progress: { received: receivedBytes, total } }),
      );

      set({ status: "verifying" });
      const digest = await sha256Hex(received);
      if (checksum && digest !== checksum) {
        set({ status: "error", error: "Checksum verification failed. The update was not applied." });
        return;
      }

      // The asset downloads and verifies, but DataDeck does not replace its own
      // running binary in place (unsafe across platforms). It stays "ready" and
      // the user finishes via the official release page. We do NOT mark this as
      // installed, so no changelog is claimed for an update that did not apply.
      set({ status: "ready", progress: null });
    } catch (cause) {
      set({
        status: "error",
        error: cause instanceof Error ? cause.message : "Update failed.",
      });
    }
  },

  dismissError() {
    set({ error: null, status: "available" });
  },
}));

/** Stream a URL to a Blob while reporting byte progress. */
async function downloadWithProgress(
  url: string,
  total: number,
  onProgress: (received: number, total: number) => void,
): Promise<Blob> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  const expectedTotal = total > 0 ? total : Number(response.headers.get("content-length")) || 0;
  if (!response.body) {
    const blob = await response.blob();
    onProgress(blob.size, expectedTotal || blob.size);
    return blob;
  }
  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.length;
      onProgress(received, expectedTotal);
    }
  }
  return new Blob(chunks);
}

/** SHA-256 (hex) of a Blob via Web Crypto. */
export async function sha256Hex(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** A changelog is pending when a newer version was just installed but not seen. */
export function pendingChangelogVersion(): string | null {
  return getChangelogPending();
}
