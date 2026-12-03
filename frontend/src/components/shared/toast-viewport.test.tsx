import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/test/render";
import { TOAST_MAX, toast, useToastStore } from "@/store/useToastStore";

import { ToastViewport } from "./toast-viewport";

beforeEach(() => {
  useToastStore.setState({ toasts: [] });
  vi.useRealTimers();
});

describe("ToastViewport", () => {
  it("renders nothing when there are no toasts", () => {
    const { container } = renderWithProviders(<ToastViewport />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows a success toast and dismisses it", () => {
    renderWithProviders(<ToastViewport />);
    act(() => toast.success("Saved"));
    expect(screen.getByTestId("toast")).toHaveTextContent("Saved");
    expect(screen.getByTestId("toast")).toHaveAttribute("data-kind", "success");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(screen.queryByTestId("toast")).not.toBeInTheDocument();
  });

  it("uses role=alert for errors and role=status otherwise", () => {
    renderWithProviders(<ToastViewport />);
    act(() => {
      toast.error("Boom");
      toast.info("FYI");
    });
    const toasts = screen.getAllByTestId("toast");
    expect(toasts[0]).toHaveAttribute("role", "alert");
    expect(toasts[1]).toHaveAttribute("role", "status");
  });

  it("caps the stack at TOAST_MAX", () => {
    act(() => {
      for (let i = 0; i < TOAST_MAX + 3; i++) toast.info(`t${i}`);
    });
    expect(useToastStore.getState().toasts).toHaveLength(TOAST_MAX);
  });

  it("auto-dismisses after the timeout", () => {
    vi.useFakeTimers();
    renderWithProviders(<ToastViewport />);
    act(() => toast.success("bye"));
    expect(useToastStore.getState().toasts).toHaveLength(1);
    act(() => vi.advanceTimersByTime(4100));
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });
});
