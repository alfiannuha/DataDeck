"use client";

import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";

import { useThemeStore } from "@/store/useThemeStore";
import { withThemeTransition } from "@/components/shared/theme-provider";
import type { ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";

const OPTIONS: { value: ThemePreference; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

/**
 * Segmented Light/Dark/System control for the Appearance settings. Reads and
 * writes the theme store so the change is applied and persisted immediately.
 */
export function ThemeSelector() {
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className="grid grid-cols-3 gap-1 rounded-md border border-border bg-background p-1"
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            data-testid={`theme-option-${value}`}
            onClick={() => withThemeTransition(() => setPreference(value))}
            className={cn(
              "flex h-9 items-center justify-center gap-1.5 rounded-sm text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]",
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-panel-raised hover:text-foreground",
            )}
          >
            <Icon size={14} aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
