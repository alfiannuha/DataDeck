"use client";

import { create } from "zustand";

import { BUILD_INFO } from "@/lib/build-info";
import { checkUpdate, applyUpdate, getHealth } from "@/lib/api/endpoints";
import { isTauriRuntime } from "@/lib/runtime";
import type { UpdateStatus } from "@/types/api";
import {
  clearReminder,
  recordCheck,
  reminderDue,
  setLastInstalled,
  setReminder,
} from "@/lib/update-persistence";

export type UpdateStatusKind =
  | "idle"
  | "checking"
  | "available"
  | "installing"
  | "restarting"
  | "error";

interface UpdateStore {
  status: UpdateStatusKind;
  latest: UpdateStatus | null;
  /** True when the release has no asset for this host platform. */
  assetUnavailable: boolean;
  /** Download progress 0..100 while installing on desktop; null when unknown. */
  progress: number | null;
  error: string | null;
  dialogOpen: boolean;
  check: (options?: { manual?: boolean }) => Promise<void>;
  openDialog: () => void;
  closeDialog: () => void;
  remindLater: () => void;
  startUpdate: () => Promise<void>;
  dismissError: () => void;
}

let checking = false;

/**
 * The pending desktop update handle from tauri-plugin-updater. Kept outside the
 * store because the `Update` object is not serializable React state; it is what
 * `downloadAndInstall` runs against after the user confirms.
 */
let pendingDesktopUpdate: DesktopUpdate | null = null;

export const useUpdateStore = create<UpdateStore>((set, get) => ({
  status: "idle",
  latest: null,
  assetUnavailable: false,
  progress: null,
  error: null,
  dialogOpen: false,

  async check(options?: { manual?: boolean }) {
    if (checking || get().status === "installing" || get().status === "restarting") return;
    checking = true;
    set({ status: "checking", error: null });
    try {
      const info = isTauriRuntime() ? await checkDesktop() : await checkUpdate();
      recordCheck(info?.available ? info.latest_version : null);
      if (info?.available) {
        set({
          latest: info,
          assetUnavailable: !info.asset_name && !isTauriRuntime(),
          status: "available",
        });
        if (options?.manual || reminderDue(info.latest_version)) {
          set({ dialogOpen: true });
        }
      } else {
        clearReminder();
        set({ latest: null, assetUnavailable: false, status: "idle" });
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
    if (latest) setReminder(latest.latest_version);
    set({ dialogOpen: false });
  },

  async startUpdate() {
    const info = get().latest;
    if (!info) return;

    // Desktop: replace the whole signed .app via the Tauri updater, then relaunch.
    if (isTauriRuntime()) {
      await applyDesktopUpdate(set, get);
      return;
    }

    if (!info.asset_name) {
      set({ status: "error", error: "No update asset is available for your platform. Use the release page." });
      return;
    }
    set({ status: "installing", error: null });
    try {
      const assetURL = `https://github.com/alfiannuha/DataDeck/releases/download/${info.latest_version}/${info.asset_name}`;
      await applyUpdate({
        latest_version: info.latest_version,
        asset_name: info.asset_name,
        asset_url: assetURL,
        checksum_url: info.checksum_url,
      });
      // The backend replaced the binary and is re-executing the new version. Poll
      // /health until it reports the new version, then reload so this page is
      // served by the new embedded frontend. Only then is success confirmed.
      set({ status: "restarting" });
      const target = normalize(info.latest_version);
      const confirmed = await waitForVersion(target, 30000);
      if (confirmed) {
        setLastInstalled(target);
        clearReminder();
        window.location.reload();
      } else {
        set({
          status: "error",
          error: "The app did not come back on the new version in time. Reload to retry.",
        });
      }
    } catch (cause) {
      set({
        status: "error",
        error: cause instanceof Error ? cause.message : "Update failed.",
      });
    }
  },

  dismissError() {
    set({ error: null, status: get().latest ? "available" : "idle" });
  },
}));

/** The version the app is currently running. */
export const currentVersion = BUILD_INFO.version;

/** Minimal shape of a tauri-plugin-updater `Update` (avoids a static import). */
interface DesktopUpdate {
  version: string;
  body?: string;
  date?: string;
  downloadAndInstall: (
    onEvent: (event: DownloadEvent) => void,
  ) => Promise<void>;
}

interface DownloadEvent {
  event: "Started" | "Progress" | "Finished";
  data?: { contentLength?: number; chunkLength?: number };
}

/**
 * Check for an update via the Tauri updater (reads the release `latest.json`).
 * Returns null when the app is up to date. Reads the version from the plugin,
 * so the desktop path never consults the Go backend's asset resolver.
 */
async function checkDesktop(): Promise<UpdateStatus | null> {
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = (await check()) as DesktopUpdate | null;
  if (!update) {
    pendingDesktopUpdate = null;
    return null;
  }
  pendingDesktopUpdate = update;
  return {
    current_version: currentVersion,
    latest_version: update.version,
    available: true,
    release_notes: update.body ?? "",
    published_at: update.date ?? "",
    asset_name: "",
    checksum_url: "",
  };
}

/**
 * Download, verify (signature against the configured pubkey) and install the
 * whole app bundle, then relaunch onto the new version. Desktop only.
 */
async function applyDesktopUpdate(
  set: (partial: Partial<UpdateStore>) => void,
  get: () => UpdateStore,
): Promise<void> {
  const update = pendingDesktopUpdate;
  const latest = get().latest;
  if (!update) {
    set({ status: "error", error: "No pending desktop update. Check again." });
    return;
  }
  set({ status: "installing", progress: 0, error: null });
  try {
    let total = 0;
    let downloaded = 0;
    await update.downloadAndInstall((event) => {
      if (event.event === "Started") {
        total = event.data?.contentLength ?? 0;
      } else if (event.event === "Progress") {
        downloaded += event.data?.chunkLength ?? 0;
        if (total > 0) {
          set({ progress: Math.min(100, Math.round((downloaded / total) * 100)) });
        }
      }
    });
    // Record success before relaunch: the process is replaced and this code may
    // not run again.
    if (latest) {
      setLastInstalled(normalize(latest.latest_version));
      clearReminder();
    }
    set({ status: "restarting", progress: null });
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (cause) {
    set({
      status: "error",
      progress: null,
      error: cause instanceof Error ? cause.message : "Update failed.",
    });
  }
}

/** Strip a leading "v" for comparisons. */
function normalize(version: string): string {
  return version.replace(/^v/i, "");
}

/**
 * Poll the backend /health until it reports the target version (the new binary
 * is serving). Returns false on timeout. This is how success is confirmed — the
 * update is never marked complete on the strength of the download alone. Used by
 * the web/server path only; desktop relaunches the whole app instead.
 */
async function waitForVersion(target: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const health = await getHealth();
      if (health?.version && normalize(health.version) === target) return true;
    } catch {
      // Backend still restarting; keep polling.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}
