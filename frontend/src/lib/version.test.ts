import { describe, expect, it } from "vitest";

import { compareVersions, isNewer } from "./version";

describe("version comparison", () => {
  it("compares numeric release versions", () => {
    expect(compareVersions("0.5.2", "0.5.1")).toBeGreaterThan(0);
    expect(compareVersions("0.5.1", "0.5.2")).toBeLessThan(0);
    expect(compareVersions("v0.5.2", "0.5.2")).toBe(0);
    expect(compareVersions("1.0.0", "0.9.9")).toBeGreaterThan(0);
  });

  it("treats a release as newer than its prerelease", () => {
    expect(compareVersions("0.5.2", "0.5.2-rc.1")).toBeGreaterThan(0);
    expect(compareVersions("0.5.2-rc.1", "0.5.2")).toBeLessThan(0);
  });

  it("handles isNewer", () => {
    expect(isNewer("0.5.2", "0.5.1")).toBe(true);
    expect(isNewer("0.5.1", "0.5.1")).toBe(false);
    expect(isNewer("0.5.0", "0.5.1")).toBe(false);
  });
});
