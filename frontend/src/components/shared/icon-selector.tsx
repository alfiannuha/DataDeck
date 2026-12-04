"use client";

import Image from "next/image";
import { Check } from "lucide-react";

import { APP_ICONS } from "@/lib/app-icon";
import { useAppIconStore } from "@/store/useAppIconStore";
import { cn } from "@/lib/utils";

/**
 * App icon picker (v0.6.6). Renders every set in APP_ICONS with a live preview
 * and marks the active one. Adding a new set to APP_ICONS makes it appear here
 * automatically.
 */
export function IconSelector() {
  const iconId = useAppIconStore((state) => state.iconId);
  const setIcon = useAppIconStore((state) => state.setIcon);

  return (
    <div
      role="radiogroup"
      aria-label="App icon"
      data-testid="icon-selector"
      className="grid grid-cols-2 gap-2 sm:grid-cols-3"
    >
      {APP_ICONS.map((icon) => {
        const active = icon.id === iconId;
        return (
          <button
            key={icon.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={icon.label}
            data-testid={`app-icon-${icon.id}`}
            onClick={() => setIcon(icon.id)}
            className={cn(
              "group flex flex-col items-center gap-2 rounded-md border p-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]",
              active
                ? "border-primary bg-primary/10"
                : "border-border hover:bg-panel-raised",
            )}
          >
            <span className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg bg-muted">
              <Image
                src={icon.preview}
                alt={`${icon.label} icon preview`}
                width={64}
                height={64}
                className="h-16 w-16 object-contain"
                unoptimized
              />
              {active ? (
                <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Check size={10} aria-hidden="true" />
                </span>
              ) : null}
            </span>
            <span className="text-xs font-medium text-foreground">{icon.label}</span>
            <span className="text-[11px] leading-tight text-muted-foreground">
              {icon.description}
            </span>
          </button>
        );
      })}
    </div>
  );
}
