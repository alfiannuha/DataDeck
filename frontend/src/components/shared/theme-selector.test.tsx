import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { renderWithProviders } from "@/test/render";
import { useThemeStore } from "@/store/useThemeStore";

import { ThemeSelector } from "./theme-selector";

function resetTheme() {
  window.localStorage.clear();
  useThemeStore.setState({ preference: "system", resolved: "light" });
}

beforeEach(resetTheme);
afterEach(resetTheme);

describe("ThemeSelector", () => {
  it("offers Light, Dark, and System options with System selected by default", () => {
    renderWithProviders(<ThemeSelector />);
    expect(screen.getByRole("radio", { name: "Light" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true");
  });

  it("applies and persists the chosen theme", () => {
    renderWithProviders(<ThemeSelector />);
    fireEvent.click(screen.getByTestId("theme-option-dark"));
    expect(useThemeStore.getState().preference).toBe("dark");
    expect(window.localStorage.getItem("datadeck.theme")).toBe("dark");
    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
  });
});
