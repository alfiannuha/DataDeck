import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { renderWithProviders } from "@/test/render";
import { useAppIconStore } from "@/store/useAppIconStore";
import { APP_ICONS, DEFAULT_APP_ICON_ID } from "@/lib/app-icon";

import { IconSelector } from "./icon-selector";

function reset() {
  window.localStorage.clear();
  useAppIconStore.setState({
    iconId: DEFAULT_APP_ICON_ID,
    icon: APP_ICONS.find((i) => i.id === DEFAULT_APP_ICON_ID)!,
  });
}

beforeEach(reset);

describe("IconSelector", () => {
  it("renders every icon set with a preview image", () => {
    renderWithProviders(<IconSelector />);
    expect(screen.getAllByRole("radio")).toHaveLength(APP_ICONS.length);
    const preview = screen.getByAltText("Blue accent icon preview");
    expect(preview).toBeInTheDocument();
    expect(preview.getAttribute("src")).toContain("/icons/black-blue-accent/");
  });

  it("marks the primary as selected by default", () => {
    renderWithProviders(<IconSelector />);
    expect(screen.getByRole("radio", { name: "Blue accent" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", { name: "Black" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("applies and persists the selected icon", () => {
    renderWithProviders(<IconSelector />);
    fireEvent.click(screen.getByTestId("app-icon-black"));
    expect(useAppIconStore.getState().iconId).toBe("black");
    expect(screen.getByRole("radio", { name: "Black" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const favicon = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
    expect(favicon?.href).toContain("/icons/black/");
  });
});
