"use client";

import { Keyboard } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface Shortcut {
  keys: string[];
  action: string;
}

const GROUPS: { title: string; items: Shortcut[] }[] = [
  {
    title: "SQL Editor",
    items: [
      { keys: ["Mod", "Enter"], action: "Run selection or current statement" },
      { keys: ["Mod", "S"], action: "Save query" },
    ],
  },
  {
    title: "Tables & Rows",
    items: [
      { keys: ["Enter"], action: "Save an inline row edit" },
      { keys: ["Esc"], action: "Cancel an inline row edit" },
      { keys: ["Enter", "Space"], action: "Copy the focused cell" },
    ],
  },
  {
    title: "Navigation & Menus",
    items: [
      { keys: ["Shift", "F10"], action: "Open a context menu" },
      { keys: ["Menu"], action: "Open a context menu" },
      { keys: ["Esc"], action: "Close dialogs and menus" },
    ],
  },
  {
    title: "Panels",
    items: [
      { keys: ["Arrow Up", "Arrow Down"], action: "Resize the results panel (focused divider)" },
      { keys: ["Tab"], action: "Move focus forward" },
    ],
  },
];

/**
 * Discoverable keyboard-shortcut reference (PRF v0.6.2 accessibility). Mirrors
 * the handlers in the editor, grid and menus. "Mod" = Cmd on macOS, Ctrl
 * elsewhere.
 */
export function KeyboardShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-labelledby="shortcuts-title"
        data-testid="shortcuts-dialog"
        className="max-w-md"
      >
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Keyboard size={18} className="text-primary" aria-hidden="true" />
            <DialogTitle id="shortcuts-title">Keyboard Shortcuts</DialogTitle>
          </div>
          <DialogDescription>
            <span className="font-medium text-foreground">Mod</span> is Cmd on
            macOS and Ctrl on Windows/Linux.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {GROUPS.map((group) => (
            <section key={group.title} className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {group.title}
              </h3>
              <dl className="flex flex-col gap-1">
                {group.items.map((item, index) => (
                  <div
                    key={`${item.action}-${index}`}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <dt className="text-muted-foreground">{item.action}</dt>
                    <dd className="flex shrink-0 items-center gap-1">
                      {item.keys.map((key) => (
                        <kbd
                          key={key}
                          className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground"
                        >
                          {key}
                        </kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
