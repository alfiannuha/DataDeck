import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { renderWithProviders } from "@/test/render";
import { useUpdateStore } from "@/store/useUpdateStore";
import type { UpdateStatus } from "@/types/api";

import { UpdateDialog } from "./update-dialog";

const release: UpdateStatus = {
  current_version: "0.6.3",
  latest_version: "v0.6.4",
  available: true,
  release_notes: "Fixed things",
  published_at: "2026-12-04T00:00:00Z",
  asset_name: "datadeck_0.6.4_darwin_arm64.tar.gz",
  checksum_url: "https://example/SHA256SUMS",
};

function resetStore(partial: Partial<ReturnType<typeof useUpdateStore.getState>>) {
  useUpdateStore.setState({
    status: "idle",
    latest: null,
    assetUnavailable: false,
    error: null,
    dialogOpen: true,
    ...partial,
  });
}

beforeEach(() => resetStore({}));
afterEach(() => resetStore({}));

describe("UpdateDialog", () => {
  it("shows the dynamic 'Update to <version>' button when an update is available", () => {
    resetStore({ status: "available", latest: release });
    renderWithProviders(<UpdateDialog />);
    expect(screen.getByText("New Update Available!")).toBeInTheDocument();
    const now = screen.getByTestId("update-now");
    expect(now).toHaveTextContent("Update to v0.6.4");
  });

  it("renders release notes as formatted markdown, not raw source", () => {
    resetStore({
      status: "available",
      latest: { ...release, release_notes: "### Fixed\n\n- No more `{48000000000 true}`" },
    });
    renderWithProviders(<UpdateDialog />);
    // Heading + list item are rendered as elements.
    expect(screen.getByRole("heading", { name: "Fixed" })).toBeInTheDocument();
    expect(screen.getByText(/No more/)).toBeInTheDocument();
    // The literal markdown markers must not appear as visible text.
    expect(screen.queryByText(/### Fixed/)).not.toBeInTheDocument();
    expect(screen.getByText("{48000000000 true}").tagName).toBe("CODE");
  });

  it("shows an up-to-date message", () => {
    resetStore({ status: "idle", latest: null });
    renderWithProviders(<UpdateDialog />);
    expect(screen.getByText("You’re Up to Date")).toBeInTheDocument();
  });

  it("shows the installing state without a dismissible action", () => {
    resetStore({ status: "installing", latest: release });
    renderWithProviders(<UpdateDialog />);
    expect(screen.getByText("Installing Update…")).toBeInTheDocument();
    expect(screen.queryByTestId("update-now")).not.toBeInTheDocument();
  });

  it("routes to the release page when no asset is available", () => {
    resetStore({ status: "available", latest: { ...release, asset_name: "" }, assetUnavailable: true });
    renderWithProviders(<UpdateDialog />);
    expect(screen.getByText("Update Unavailable")).toBeInTheDocument();
    expect(screen.getByText("Open Release Page")).toBeInTheDocument();
  });

  it("shows the failure message honestly", () => {
    resetStore({ status: "error", latest: release, error: "checksum mismatch" });
    renderWithProviders(<UpdateDialog />);
    expect(screen.getByText("Update Failed")).toBeInTheDocument();
    expect(screen.getByText("checksum mismatch")).toBeInTheDocument();
  });
});
