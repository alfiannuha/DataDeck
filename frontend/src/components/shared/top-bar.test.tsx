import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/test/render";
import { BUILD_INFO } from "@/lib/build-info";
import { listConnections } from "@/lib/api/endpoints";
import { useUpdateStore } from "@/store/useUpdateStore";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";

import { TopBar } from "./top-bar";

vi.mock("@/lib/api/endpoints", () => ({
  listConnections: vi.fn().mockResolvedValue([]),
  getQueryHistory: vi.fn(),
  listSavedQueries: vi.fn(),
  checkUpdate: vi.fn().mockResolvedValue({
    current_version: "0.8.9",
    latest_version: "v0.8.9",
    available: false,
    release_notes: "",
    published_at: "",
    asset_name: "",
    checksum_url: "",
  }),
  applyUpdate: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  useUpdateStore.setState({
    status: "idle",
    latest: null,
    dialogOpen: false,
    error: null,
  });
  useWorkspaceStore.setState({
    tabs: [
      { kind: "query", id: "t1", title: "Query 1", sql: "", connectionId: null, database: null, dirty: false },
    ],
    activeTabId: "t1",
  });
});

describe("TopBar (desktop)", () => {
  it("has no web/PWA install or service-worker update affordances", () => {
    renderWithProviders(<TopBar />);
    expect(
      screen.queryByRole("button", { name: "Install DataDeck" }),
    ).not.toBeInTheDocument();
    // The old SW "Update available" control is gone; only the app-updater badge
    // ("Update to vX") may appear when a new release exists.
    expect(
      screen.queryByRole("button", { name: "Update available" }),
    ).not.toBeInTheDocument();
  });

  it("shows the canonical application version", () => {
    renderWithProviders(<TopBar />);
    const version = screen.getByTestId("app-version");
    expect(version).toHaveTextContent(`v${BUILD_INFO.version}`);
    expect(version).toHaveAttribute("title", expect.stringContaining("development"));
  });

  it("shows the app-updater badge when a release is available", () => {
    useUpdateStore.setState({
      status: "available",
      latest: {
        current_version: "0.8.9",
        latest_version: "v0.9.0",
        available: true,
        release_notes: "",
        published_at: "",
        asset_name: "x",
        checksum_url: "",
      },
    });
    renderWithProviders(<TopBar />);
    expect(screen.getByTestId("update-badge")).toHaveTextContent("Update to v0.9.0");
  });

  it("shows an environment badge bound to the active tab", async () => {
    vi.mocked(listConnections).mockResolvedValue([
      { id: "c1", name: "CCM DEV", driver: "postgres" },
    ] as never);
    useWorkspaceStore.setState({
      tabs: [
        { kind: "query", id: "t1", title: "Q", sql: "", connectionId: "c1", database: "alpha", dirty: false },
      ],
      activeTabId: "t1",
    });
    renderWithProviders(<TopBar />);
    await waitFor(() =>
      expect(screen.getByTestId("env-badge")).toHaveTextContent("CCM DEV / alpha"),
    );
    const badge = screen.getByTestId("env-badge");
    expect(badge).toHaveTextContent("alpha");
    expect(badge).toHaveTextContent("postgres");
  });
});
