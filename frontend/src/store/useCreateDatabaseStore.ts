"use client";

import { create } from "zustand";

/** Target for the Create Database dialog: the connection whose server hosts it. */
export interface CreateDatabaseTarget {
  connectionId: string;
  connectionName: string;
  /** Engine id ("postgres" | "mysql"); SQLite is not creatable. */
  engine: string;
}

interface CreateDatabaseStore {
  target: CreateDatabaseTarget | null;
  open: (target: CreateDatabaseTarget) => void;
  close: () => void;
}

export const useCreateDatabaseStore = create<CreateDatabaseStore>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));
