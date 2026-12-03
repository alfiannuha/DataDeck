"use client";

import { useEffect } from "react";

import { useUpdateStore } from "@/store/useUpdateStore";

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // every six hours

/**
 * Runs the update check on first mount and periodically while the app is open.
 * The store dedupes concurrent checks and swallows network/API failures so the
 * updater never blocks normal use.
 */
export function useUpdateChecker(): void {
  const check = useUpdateStore((state) => state.check);

  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [check]);
}
