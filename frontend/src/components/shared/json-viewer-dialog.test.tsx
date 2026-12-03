import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/test/render";
import * as clipboard from "@/lib/clipboard";
import { useToastStore } from "@/store/useToastStore";

import { JsonViewerDialog } from "./json-viewer-dialog";

vi.mock("@/lib/clipboard", () => ({ copyText: vi.fn().mockResolvedValue(true) }));

const onOpenChange = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  useToastStore.setState({ toasts: [] });
});

describe("JsonViewerDialog", () => {
  it("renders nothing when payload is null", () => {
    renderWithProviders(<JsonViewerDialog payload={null} onOpenChange={onOpenChange} />);
    expect(screen.queryByTestId("json-viewer-dialog")).not.toBeInTheDocument();
  });

  it("pretty-prints a JSON object with keys and values", () => {
    renderWithProviders(
      <JsonViewerDialog
        payload={{ value: { name: "DataDeck", n: 1, ok: true, none: null }, raw: "" }}
        onOpenChange={onOpenChange}
      />,
    );
    const content = screen.getByTestId("json-viewer-content");
    expect(content.textContent).toContain('"name"');
    expect(content.textContent).toContain("DataDeck");
    // Pretty print adds newlines/indentation.
    expect(content.textContent).toContain("\n");
  });

  it("toggles compact vs pretty", () => {
    renderWithProviders(
      <JsonViewerDialog
        payload={{ value: { a: 1, b: 2 }, raw: "" }}
        onOpenChange={onOpenChange}
      />,
    );
    const before = screen.getByTestId("json-viewer-content").textContent ?? "";
    expect(before).toContain("\n");
    fireEvent.click(screen.getByTestId("json-viewer-toggle-compact"));
    const after = screen.getByTestId("json-viewer-content").textContent ?? "";
    expect(after).not.toContain("\n");
  });

  it("copies valid JSON", () => {
    renderWithProviders(
      <JsonViewerDialog payload={{ value: { a: 1 }, raw: "" }} onOpenChange={onOpenChange} />,
    );
    fireEvent.click(screen.getByTestId("json-viewer-copy"));
    expect(clipboard.copyText).toHaveBeenCalledWith(JSON.stringify({ a: 1 }, null, 2));
  });

  it("shows raw value with Copy Raw for invalid JSON", () => {
    renderWithProviders(
      <JsonViewerDialog payload={{ value: null, raw: "{broken json" }} onOpenChange={onOpenChange} />,
    );
    expect(screen.getByTestId("json-viewer-invalid")).toBeInTheDocument();
    expect(screen.getByTestId("json-viewer-content").textContent).toContain("{broken json");
    fireEvent.click(screen.getByTestId("json-viewer-copy"));
    expect(clipboard.copyText).toHaveBeenCalledWith("{broken json");
  });
});
