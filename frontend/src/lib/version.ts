/**
 * Minimal semantic-version comparison for the updater (PRF v0.5.2). Handles
 * `MAJOR.MINOR.PATCH` and optional `-prerelease`. Returns negative / 0 / positive
 * like strcmp(a, b).
 */
export function compareVersions(a: string, b: string): number {
  const [coreA, preA] = splitVersion(a);
  const [coreB, preB] = splitVersion(b);
  const partsA = coreA.map((n) => Number.parseInt(n, 10) || 0);
  const partsB = coreB.map((n) => Number.parseInt(n, 10) || 0);
  const length = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < length; i++) {
    const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (!preA && !preB) return 0;
  if (!preA) return 1; // release > prerelease
  if (!preB) return -1;
  return preA.localeCompare(preB);
}

function splitVersion(version: string): [string[], string | undefined] {
  const trimmed = version.trim().replace(/^v/i, "");
  const index = trimmed.search(/[-+]/);
  if (index < 0) return [trimmed.split("."), undefined];
  return [trimmed.slice(0, index).split("."), trimmed.slice(index + 1).toLowerCase()];
}

/** True when `a` is a newer release than `b`. */
export function isNewer(a: string, b: string): boolean {
  return compareVersions(a, b) > 0;
}
