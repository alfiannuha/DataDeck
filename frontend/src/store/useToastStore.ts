"use client";

import { create } from "zustand";

/**
 * Lightweight global toast store (PRF v0.6.2). For cross-cutting feedback that
 * is not tied to a single panel (exports, saved-query actions, clipboard on the
 * grid). Panel-scoped, contextual status (table-data, schema explorer) stays
 * inline. Toasts auto-dismiss; a small max keeps the stack bounded.
 */
export type ToastKind = "success" | "error" | "info";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

export const TOAST_MAX = 4;
export const TOAST_DURATION_MS = 4000;

interface ToastStore {
  toasts: Toast[];
  push: (kind: ToastKind, message: string) => number;
  dismiss: (id: number) => void;
  clear: () => void;
}

let nextId = 1;

export const useToastStore = create<ToastStore>((set, get) => ({
  toasts: [],

  push(kind, message) {
    const id = nextId++;
    set((state) => {
      const next = [...state.toasts, { id, kind, message }];
      return { toasts: next.slice(-TOAST_MAX) };
    });
    // Auto-dismiss; harmless if already removed.
    if (typeof window !== "undefined") {
      window.setTimeout(() => get().dismiss(id), TOAST_DURATION_MS);
    }
    return id;
  },

  dismiss(id) {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },

  clear() {
    set({ toasts: [] });
  },
}));

/** Convenience helpers usable from non-React code (event handlers). */
export const toast = {
  success: (message: string) => useToastStore.getState().push("success", message),
  error: (message: string) => useToastStore.getState().push("error", message),
  info: (message: string) => useToastStore.getState().push("info", message),
};
