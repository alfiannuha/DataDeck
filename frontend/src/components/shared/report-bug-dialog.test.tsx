import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/test/render";

import { ReportBugDialog } from "./report-bug-dialog";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ReportBugDialog", () => {
  it("Cancel closes without opening a browser window", () => {
    const onOpenChange = vi.fn();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    renderWithProviders(<ReportBugDialog open onOpenChange={onOpenChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("Report Now opens the official GitHub new-issue URL and closes", () => {
    const onOpenChange = vi.fn();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    renderWithProviders(<ReportBugDialog open onOpenChange={onOpenChange} />);

    fireEvent.click(screen.getByTestId("report-bug-now"));

    expect(openSpy).toHaveBeenCalledTimes(1);
    const url = String(openSpy.mock.calls[0][0]);
    expect(url.startsWith("https://github.com/alfiannuha/DataDeck/issues/new?")).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
