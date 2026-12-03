/**
 * Local persistence for the in-app updater (PRF v0.5.2). Uses localStorage so
 * reminder / last-installed / pending-changelog survive restarts without
 * touching the embedded metadata database or user connection data.
 */
const KEYS = {
  reminder: "datadeck.update.reminder",
  lastInstalled: "datadeck.update.lastInstalled",
  changelogPending: "datadeck.update.changelogPending",
  lastCheckedAt: "datadeck.update.lastCheckedAt",
  latestAvailable: "datadeck.update.latestAvailable",
} as const;

const REMINDER_DELAY_MS = 24 * 60 * 60 * 1000; // one day

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore storage errors */
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export interface Reminder {
  version: string;
  nextAt: number;
}

export function getReminder(): Reminder | null {
  const raw = read(KEYS.reminder);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Reminder;
    return typeof parsed.version === "string" && typeof parsed.nextAt === "number"
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/** Remember to remind again the next day for this version. */
export function setReminder(version: string): void {
  write(KEYS.reminder, JSON.stringify({ version, nextAt: Date.now() + REMINDER_DELAY_MS }));
}

/** True when it is time to remind again for a still-available version. */
export function reminderDue(version: string): boolean {
  const reminder = getReminder();
  if (!reminder) return true;
  if (reminder.version !== version) return true; // a newer version replaces the reminder
  return Date.now() >= reminder.nextAt;
}

export function clearReminder(): void {
  remove(KEYS.reminder);
}

export function getLastInstalled(): string | null {
  return read(KEYS.lastInstalled);
}

export function setLastInstalled(version: string): void {
  write(KEYS.lastInstalled, version);
}

export function getChangelogPending(): string | null {
  return read(KEYS.changelogPending);
}

export function setChangelogPending(version: string | null): void {
  if (version === null) remove(KEYS.changelogPending);
  else write(KEYS.changelogPending, version);
}

export function recordCheck(latestVersion: string | null): void {
  write(KEYS.lastCheckedAt, String(Date.now()));
  if (latestVersion) write(KEYS.latestAvailable, latestVersion);
}

export function getLastCheckedAt(): number | null {
  const raw = read(KEYS.lastCheckedAt);
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) ? value : null;
}

export function getLatestAvailable(): string | null {
  return read(KEYS.latestAvailable);
}
