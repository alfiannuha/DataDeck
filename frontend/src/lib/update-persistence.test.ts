import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearReminder,
  getReminder,
  getChangelogPending,
  getLastInstalled,
  reminderDue,
  setChangelogPending,
  setLastInstalled,
  setReminder,
} from "./update-persistence";

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("update reminder persistence", () => {
  it("does not remind again within the same day", () => {
    setReminder("0.5.2");
    expect(reminderDue("0.5.2")).toBe(false);
  });

  it("reminds again the next day for the same version", () => {
    setReminder("0.5.2");
    vi.setSystemTime(new Date("2026-01-02T00:00:01Z"));
    expect(reminderDue("0.5.2")).toBe(true);
  });

  it("replaces the reminder when a newer version appears", () => {
    setReminder("0.5.2");
    expect(reminderDue("0.5.3")).toBe(true);
  });

  it("survives a reload (reads from storage) and clears on update", () => {
    setReminder("0.5.2");
    expect(getReminder()?.version).toBe("0.5.2");
    clearReminder();
    expect(getReminder()).toBeNull();
  });
});

describe("install + changelog state", () => {
  it("persists the last installed version and pending changelog", () => {
    setLastInstalled("0.5.2");
    setChangelogPending("0.5.2");
    expect(getLastInstalled()).toBe("0.5.2");
    expect(getChangelogPending()).toBe("0.5.2");
    setChangelogPending(null);
    expect(getChangelogPending()).toBeNull();
  });
});
