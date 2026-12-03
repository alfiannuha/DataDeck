import { describe, expect, it } from "vitest";

import {
  assetFileName,
  checksumAssetName,
  extractChecksum,
  selectAsset,
  type ReleaseAsset,
} from "./github-release";

const assets: ReleaseAsset[] = [
  { name: "datadeck_0.5.2_linux_amd64.tar.gz", browser_download_url: "https://x/l-amd64", size: 1 },
  { name: "datadeck_0.5.2_windows_amd64.zip", browser_download_url: "https://x/w-amd64", size: 1 },
  { name: "DataDeck-0.5.2-macos-arm64.dmg", browser_download_url: "https://x/mac-arm64", size: 1 },
  { name: "checksums.txt", browser_download_url: "https://x/checksums", size: 1 },
  { name: "SHA256SUMS", browser_download_url: "https://x/sums", size: 1 },
];

describe("asset selection", () => {
  it("maps macOS arm64 to the magic .dmg, never a Windows binary", () => {
    const asset = selectAsset(assets, "v0.5.2", { os: "macos", arch: "arm64" });
    expect(asset?.name).toBe("DataDeck-0.5.2-macos-arm64.dmg");
  });

  it("maps linux/windows binaries by arch", () => {
    expect(selectAsset(assets, "0.5.2", { os: "linux", arch: "amd64" })?.name).toBe(
      "datadeck_0.5.2_linux_amd64.tar.gz",
    );
    expect(selectAsset(assets, "0.5.2", { os: "windows", arch: "amd64" })?.name).toBe(
      "datadeck_0.5.2_windows_amd64.zip",
    );
  });

  it("returns null when no matching asset exists", () => {
    expect(selectAsset(assets, "9.9.9", { os: "linux", arch: "arm64" })).toBeNull();
  });

  it("builds expected file names", () => {
    expect(assetFileName("v0.5.2", { os: "macos", arch: "arm64" })).toBe("DataDeck-0.5.2-macos-arm64.dmg");
    expect(assetFileName("0.5.2", { os: "macos", arch: "amd64" })).toBe("datadeck_0.5.2_darwin_amd64.tar.gz");
  });
});

describe("checksum handling", () => {
  it("selects the checksum asset per platform", () => {
    expect(checksumAssetName({ os: "macos", arch: "arm64" })).toBe("checksums.txt");
    expect(checksumAssetName({ os: "linux", arch: "amd64" })).toBe("SHA256SUMS");
  });

  it("extracts the checksum for a named asset", () => {
    const text =
      "aaaabbbbccccddddeeeeffff0000111122223333444455556666777788889999  other.bin\n" +
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  DataDeck-0.5.2-macos-arm64.dmg\n";
    expect(extractChecksum(text, "DataDeck-0.5.2-macos-arm64.dmg")).toBe(
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    );
    expect(extractChecksum(text, "missing.bin")).toBeNull();
  });
});
