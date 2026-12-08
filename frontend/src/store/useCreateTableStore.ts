"use client";

import { create } from "zustand";

/** Target for the manual Create Table dialog. */
export interface CreateTableTarget {
  connectionId: string;
  connectionName: string;
  database: string | null;
  schema: string | null;
  engine: string;
}

interface CreateTableStore {
  target: CreateTableTarget | null;
  open: (target: CreateTableTarget) => void;
  close: () => void;
}

export const useCreateTableStore = create<CreateTableStore>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));
