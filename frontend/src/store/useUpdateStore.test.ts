import { beforeEach, describe, expect, it, vi } from "vitest";

import { applyUpdate, checkUpdate, getHealth } from "@/lib/api/endpoints";
import { useUpdateStore } from "@/store/useUpdateStore";

vi.mock("@/lib/api/endpoints", () => ({
  checkUpdate: vi.fn(),
  applyUpdate: vi.fn(),
  getHealth: vi.fn(),
}));

const available = {
  current_version: "0.8.9",
  latest_version: "v0.9.0",
  available: true,
  release_notes: "notes",
  published_at: "2026-12-07T00:00:00Z",
  asset_name: "datadeck_0.9.0_darwin_arm64.tar.gz",
  checksum_url: "https://example/SHA256SUMS",
};

beforeEach(() => {
  vi.clearAllMocks();
  useUpdateStore.setState({ status: "idle", latest: null, error: null, dialogOpen: false });
});

describe("useUpdateStore (desktop auto-update path)", () => {
  it("check() queries the backend and marks an available update", async () => {
    vi.mocked(checkUpdate).mockResolvedValue(available);
    await useUpdateStore.getState().check();
    expect(checkUpdate).toHaveBeenCalledTimes(1);
    expect(useUpdateStore.getState().status).toBe("available");
    expect(useUpdateStore.getState().latest?.latest_version).toBe("v0.9.0");
  });

  it("check() stays idle when already up to date", async () => {
    vi.mocked(checkUpdate).mockResolvedValue({ ...available, available: false });
    await useUpdateStore.getState().check();
    expect(useUpdateStore.getState().status).toBe("idle");
    expect(useUpdateStore.getState().latest).toBeNull();
  });

  it("startUpdate() applies the update via the backend then verifies the version", async () => {
    vi.mocked(applyUpdate).mockResolvedValue({
      previous_version: "0.8.9",
      new_version: "0.9.0",
      restart_required: true,
    });
    // Backend reports the new version on the poll → success path.
    vi.mocked(getHealth).mockResolvedValue({ status: "healthy", version: "0.9.0", channel: "release" } as never);

    // jsdom lacks location.reload; stub it so the success branch completes.
    const reload = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, reload },
    });

    useUpdateStore.setState({ status: "available", latest: available });
    await useUpdateStore.getState().startUpdate();

    expect(applyUpdate).toHaveBeenCalledTimes(1);
    const body = vi.mocked(applyUpdate).mock.calls[0][0];
    expect(body.latest_version).toBe("v0.9.0");
    expect(body.asset_url).toContain("datadeck_0.9.0_darwin_arm64.tar.gz");
    expect(getHealth).toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
  });

  it("startUpdate() surfaces an error without claiming success", async () => {
    vi.mocked(applyUpdate).mockRejectedValue(new Error("checksum mismatch"));
    useUpdateStore.setState({ status: "available", latest: available });
    await useUpdateStore.getState().startUpdate();
    expect(useUpdateStore.getState().status).toBe("error");
    expect(useUpdateStore.getState().error).toContain("checksum mismatch");
  });
});
