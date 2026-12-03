"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Resizable editor↔results split (PRF v0.6.2). Tracks the results pane height
 * in pixels (drag the horizontal divider up/down; double-click to reset),
 * persists to localStorage, and clamps so neither pane collapses. Pointer
 * handling lives in the component for setPointerCapture; this hook exposes
 * coordinate-driven methods that are easy to test.
 */
export const SPLIT_DEFAULT_HEIGHT = 360;
export const SPLIT_MIN_HEIGHT = 120;
export const SPLIT_MIN_EDITOR = 160;
export const SPLIT_HEIGHT_STORAGE_KEY = "datadeck.resultPaneHeight";

function readStoredHeight(): number {
  if (typeof window === "undefined") return SPLIT_DEFAULT_HEIGHT;
  try {
    const raw = window.localStorage.getItem(SPLIT_HEIGHT_STORAGE_KEY);
    const value = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(value) && value >= SPLIT_MIN_HEIGHT
      ? Math.round(value)
      : SPLIT_DEFAULT_HEIGHT;
  } catch {
    return SPLIT_DEFAULT_HEIGHT;
  }
}

function persistHeight(height: number) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SPLIT_HEIGHT_STORAGE_KEY, String(height));
  } catch {
    /* storage disabled: height still works for this session */
  }
}

export function useResizableSplit() {
  const [height, setHeightState] = useState(SPLIT_DEFAULT_HEIGHT);
  const [resizing, setResizing] = useState(false);
  const heightRef = useRef(SPLIT_DEFAULT_HEIGHT);
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);

  const apply = useCallback((next: number) => {
    const clamped = Math.max(SPLIT_MIN_HEIGHT, Math.round(next));
    heightRef.current = clamped;
    setHeightState(clamped);
  }, []);

  useEffect(() => {
    apply(readStoredHeight());
  }, [apply]);

  useEffect(
    () => () => {
      if (typeof document !== "undefined") document.body.style.userSelect = "";
    },
    [],
  );

  // Dragging the divider: moving up grows the results pane (height increases as
  // clientY decreases), so we subtract the delta.
  const beginResize = useCallback((clientY: number) => {
    drag.current = { startY: clientY, startHeight: heightRef.current };
    setResizing(true);
    if (typeof document !== "undefined") document.body.style.userSelect = "none";
  }, []);

  const moveResize = useCallback(
    (clientY: number) => {
      if (!drag.current) return;
      apply(drag.current.startHeight + (drag.current.startY - clientY));
    },
    [apply],
  );

  const endResize = useCallback(() => {
    if (!drag.current) return;
    drag.current = null;
    setResizing(false);
    if (typeof document !== "undefined") document.body.style.userSelect = "";
    persistHeight(heightRef.current);
  }, []);

  const resetHeight = useCallback(() => {
    apply(SPLIT_DEFAULT_HEIGHT);
    persistHeight(SPLIT_DEFAULT_HEIGHT);
  }, [apply]);

  return { height, resizing, beginResize, moveResize, endResize, resetHeight };
}
