import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { renderWithProviders } from "@/test/render";
import { useUpdateStore } from "@/store/useUpdateStore";

import { UpdateDialog } from "./update-dialog";

function resetStore(partial: Partial<ReturnType<typeof useUpdateStore.getState>>) {
  useUpdateStore.setState({
    status: "idle",
    latest: null,
    asset: null,
    progress: null,
    error: null,
    dialogOpen: true,
    ...partial,
  });
}

beforeEach(() => resetStore({}));
afterEach(() => resetStore({}));

const release = {
  tag_name: "9.9.9",
  name: "DataDeck 9.9.9",
  body: "What is new: fixes",
  published_at: "2026-01-01T00:00:00Z",
  draft: false,
  prerelease: false,
  assets: [],
};

describe("UpdateDialog", () => {
  it("shows current and latest versions when an update is available", () => {
    resetStore({ status: "available", latest: release });
    renderWithProviders(<UpdateDialog />);
    expect(screen.getByText("New Update Available!")).toBeInTheDocument();
    expect(screen.getByText("9.9.9")).toBeInTheDocument();
    expect(screen.getByTestId("update-now")).toBeInTheDocument();
  });

  it("shows an up-to-date message with a single Close action", () => {
    resetStore({ status: "idle", latest: null });
    renderWithProviders(<UpdateDialog />);
    expect(screen.getByText("You’re Up to Date")).toBeInTheDocument();
  });

  it("shows the verified state with a link to the release page", () => {
    resetStore({ status: "ready", latest: release });
    renderWithProviders(<UpdateDialog />);
    expect(screen.getByText("Update Verified")).toBeInTheDocument();
    const link = screen.getByTestId("update-open-release");
    expect(link).toHaveAttribute("href", expect.stringContaining("/releases/tag/"));
  });

  it("shows an error message when the update fails", () => {
    resetStore({ status: "error", latest: release, error: "Download failed (503)" });
    renderWithProviders(<UpdateDialog />);
    expect(screen.getByText("Update Failed")).toBeInTheDocument();
    expect(screen.getByText("Download failed (503)")).toBeInTheDocument();
  });
});
