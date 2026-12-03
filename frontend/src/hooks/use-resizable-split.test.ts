import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import {
  SPLIT_DEFAULT_HEIGHT,
  SPLIT_HEIGHT_STORAGE_KEY,
  SPLIT_MIN_HEIGHT,
  useResizableSplit,
} from "./use-resizable-split";

beforeEach(() => {
  window.localStorage.clear();
});

describe("useResizableSplit", () => {
  it("defaults to the standard results height", () => {
    const { result } = renderHook(() => useResizableSplit());
    expect(result.current.height).toBe(SPLIT_DEFAULT_HEIGHT);
  });

  it("grows the results pane when dragging the divider up", () => {
    const { result } = renderHook(() => useResizableSplit());
    act(() => result.current.beginResize(500));
    // Pointer moves up 120px → results pane grows by 120.
    act(() => result.current.moveResize(380));
    expect(result.current.height).toBe(SPLIT_DEFAULT_HEIGHT + 120);
    act(() => result.current.endResize());
  });

  it("never collapses below the minimum height", () => {
    const { result } = renderHook(() => useResizableSplit());
    act(() => result.current.beginResize(500));
    act(() => result.current.moveResize(5000));
    expect(result.current.height).toBe(SPLIT_MIN_HEIGHT);
    act(() => result.current.endResize());
  });

  it("persists on release and resets to the default", () => {
    const { result } = renderHook(() => useResizableSplit());
    act(() => result.current.beginResize(500));
    act(() => result.current.moveResize(400)); // +100
    act(() => result.current.endResize());
    expect(window.localStorage.getItem(SPLIT_HEIGHT_STORAGE_KEY)).toBe("460");

    act(() => result.current.resetHeight());
    expect(result.current.height).toBe(SPLIT_DEFAULT_HEIGHT);
    expect(window.localStorage.getItem(SPLIT_HEIGHT_STORAGE_KEY)).toBe(
      String(SPLIT_DEFAULT_HEIGHT),
    );
  });

  it("restores the persisted height on load", async () => {
    window.localStorage.setItem(SPLIT_HEIGHT_STORAGE_KEY, "420");
    const { result } = renderHook(() => useResizableSplit());
    await waitFor(() => expect(result.current.height).toBe(420));
  });
});
