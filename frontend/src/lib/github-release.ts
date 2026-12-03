import { LATEST_RELEASE_API_URL } from "@/lib/app-config";

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export interface ReleaseInfo {
  tag_name: string;
  name: string | null;
  body: string | null;
  published_at: string;
  draft: boolean;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

export interface Platform {
  os: "macos" | "linux" | "windows" | "unknown";
  arch: "arm64" | "amd64" | "unknown";
}

/** Best-effort platform detection (jsdom/tests override via explicit args). */
export function detectPlatform(): Platform {
  const ua = navigator.userAgent ?? "";
  const platform = (navigator.platform ?? "").toLowerCase();
  let os: Platform["os"] = "unknown";
  if (/mac/i.test(ua) || /mac/i.test(platform)) os = "macos";
  else if (/win/i.test(ua) || /win/i.test(platform)) os = "windows";
  else if (/linux/i.test(ua) || /linux/i.test(platform)) os = "linux";
  let arch: Platform["arch"] = "unknown";
  if (/arm64|aarch64/i.test(ua) || /arm/i.test(platform)) arch = "arm64";
  else if (/x86_64|amd64|x64|win64/i.test(ua)) arch = "amd64";
  else if (/intel|x86/i.test(platform)) arch = "amd64";
  return { os, arch };
}

/** Pick the release asset for the given OS/arch and version (macOS gets the .dmg). */
export function selectAsset(
  assets: ReleaseAsset[],
  version: string,
  platform: Platform,
): ReleaseAsset | null {
  const wanted = assetFileName(version, platform);
  return assets.find((asset) => asset.name === wanted) ?? null;
}

export function assetFileName(version: string, platform: Platform): string {
  const tag = version.replace(/^v/i, "");
  switch (platform.os) {
    case "macos":
      return platform.arch === "amd64"
        ? `datadeck_${tag}_darwin_amd64.tar.gz`
        : `DataDeck-${tag}-macos-arm64.dmg`;
    case "linux":
      return `datadeck_${tag}_linux_${platform.arch === "arm64" ? "arm64" : "amd64"}.tar.gz`;
    case "windows":
      return `datadeck_${tag}_windows_amd64.zip`;
    default:
      return "";
  }
}

/** The checksum asset name holding the selected asset's hash. */
export function checksumAssetName(platform: Platform): string | null {
  // macOS app artifacts are covered by checksums.txt (dmg + zip); the platform
  // matrix binaries by SHA256SUMS.
  if (platform.os === "macos" && platform.arch !== "amd64") return "checksums.txt";
  if (platform.os !== "unknown") return "SHA256SUMS";
  return null;
}

/** Extract the sha256 for `assetName` from a checksum file body. */
export function extractChecksum(checksumText: string, assetName: string): string | null {
  for (const line of checksumText.split(/\r?\n/)) {
    const match = line.trim().match(/^([0-9a-fA-F]{64})\s+(.+)$/);
    if (match && match[2].trim() === assetName) return match[1].toLowerCase();
  }
  return null;
}

export interface LatestReleaseResult {
  latest: ReleaseInfo | null;
  /** null = no newer stable release; reason when the check could not be used. */
  reason?: string;
}

/** Fetch the latest non-draft release. Accepts prerelease only for the rc channel. */
export async function fetchLatestRelease(options?: {
  signal?: AbortSignal;
  channel?: string;
}): Promise<ReleaseInfo | null> {
  const response = await fetch(LATEST_RELEASE_API_URL, {
    headers: { Accept: "application/vnd.github+json" },
    signal: options?.signal,
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`GitHub releases API returned ${response.status}`);
  }
  const release = (await response.json()) as ReleaseInfo;
  if (release.draft) return null;
  if (release.prerelease && options?.channel !== "rc") return null;
  return release;
}
