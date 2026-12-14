import { beforeEach, describe, expect, it, vi } from "vitest";

import { useUpdateStore } from "@/store/useUpdateStore";

vi.mock("@/lib/runtime", () => ({ isTauriRuntime: () => true }));
vi.mock("@/lib/api/endpoints", () => ({
  checkUpdate: vi.fn(),
  applyUpdate: vi.fn(),
  getHealth: vi.fn(),
}));

const downloadAndInstall = vi.fn();

vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: vi.fn() }));

import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

const fakeUpdate = {
  version: "0.9.3",
  body: "Release notes",
  date: "2026-12-09T00:00:00Z",
  downloadAndInstall,
};

beforeEach(() => {
  vi.clearAllMocks();
  useUpdateStore.setState({
    status: "idle",
    latest: null,
    error: null,
    dialogOpen: false,
    progress: null,
  });
});

describe("useUpdateStore (Tauri updater path)", () => {
  it("check() uses the Tauri updater, not the backend", async () => {
    vi.mocked(check).mockResolvedValue(fakeUpdate as never);
    await useUpdateStore.getState().check();
    expect(check).toHaveBeenCalledTimes(1);
    const state = useUpdateStore.getState();
    expect(state.status).toBe("available");
    expect(state.latest?.latest_version).toBe("0.9.3");
    expect(state.assetUnavailable).toBe(false);
  });

  it("check() is idle when the Tauri updater reports no update", async () => {
    vi.mocked(check).mockResolvedValue(null);
    await useUpdateStore.getState().check();
    expect(useUpdateStore.getState().status).toBe("idle");
    expect(useUpdateStore.getState().latest).toBeNull();
  });

  it("startUpdate() downloads, installs and relaunches", async () => {
    vi.mocked(check).mockResolvedValue(fakeUpdate as never);
    downloadAndInstall.mockImplementation(async (onEvent: (e: unknown) => void) => {
      onEvent({ event: "Started", data: { contentLength: 100 } });
      onEvent({ event: "Progress", data: { chunkLength: 50 } });
      onEvent({ event: "Finished" });
    });
    vi.mocked(relaunch).mockResolvedValue(undefined);

    await useUpdateStore.getState().check();
    await useUpdateStore.getState().startUpdate();

    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(relaunch).toHaveBeenCalledTimes(1);
    expect(useUpdateStore.getState().status).toBe("restarting");
  });

  it("startUpdate() surfaces a plugin error without relaunching", async () => {
    vi.mocked(check).mockResolvedValue(fakeUpdate as never);
    downloadAndInstall.mockRejectedValue(new Error("signature mismatch"));
    await useUpdateStore.getState().check();
    await useUpdateStore.getState().startUpdate();
    expect(relaunch).not.toHaveBeenCalled();
    expect(useUpdateStore.getState().status).toBe("error");
    expect(useUpdateStore.getState().error).toContain("signature mismatch");
  });
});
