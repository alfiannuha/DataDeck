"use client";

import { create } from "zustand";

import {
  applyAppIcon,
  getAppIcon,
  readAppIconId,
  writeAppIconId,
  type AppIconId,
  type AppIconSet,
} from "@/lib/app-icon";

interface AppIconStore {
  /** Persisted icon set id. */
  iconId: AppIconId;
  /** Resolved icon set (record) for rendering. */
  icon: AppIconSet;
  setIcon: (id: AppIconId) => void;
}

export const useAppIconStore = create<AppIconStore>((set) => ({
  iconId: getAppIcon(null).id,
  icon: getAppIcon(null),
  setIcon(id) {
    writeAppIconId(id);
    const icon = getAppIcon(id);
    applyAppIcon(icon);
    set({ iconId: icon.id, icon });
  },
}));

/** Hydrate from storage and apply the favicon/apple-touch tags on mount. */
export function initAppIconStore(): void {
  const id = readAppIconId();
  const icon = getAppIcon(id);
  applyAppIcon(icon);
  useAppIconStore.setState({ iconId: icon.id, icon });
}
