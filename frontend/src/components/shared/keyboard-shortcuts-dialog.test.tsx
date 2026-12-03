import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/test/render";

import { KeyboardShortcutsDialog } from "./keyboard-shortcuts-dialog";

describe("KeyboardShortcutsDialog", () => {
  it("lists the core shortcuts", () => {
    renderWithProviders(<KeyboardShortcutsDialog open onOpenChange={vi.fn()} />);
    expect(screen.getByText("Keyboard Shortcuts")).toBeInTheDocument();
    expect(screen.getByText("SQL Editor")).toBeInTheDocument();
    expect(screen.getByText("Run selection or current statement")).toBeInTheDocument();
    expect(screen.getByText("Save query")).toBeInTheDocument();
    // Mod key is explained.
    expect(screen.getByText(/is Cmd on/)).toBeInTheDocument();
  });

  it("closes via the Done button", () => {
    const onOpenChange = vi.fn();
    renderWithProviders(<KeyboardShortcutsDialog open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
