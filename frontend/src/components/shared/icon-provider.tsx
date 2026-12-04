"use client";

import { useEffect } from "react";

import { initAppIconStore } from "@/store/useAppIconStore";

/**
 * Applies the persisted app icon (favicon / apple-touch) on mount so the chosen
 * icon is active across reloads. The PWA manifest icons stay at the build-time
 * default (browsers cache the installed manifest icon); the in-tab favicon is
 * what updates live. Renders nothing.
 */
export function IconProvider() {
  useEffect(() => {
    initAppIconStore();
  }, []);
  return null;
}
