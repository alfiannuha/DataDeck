"use client";

import { cn } from "@/lib/utils";
import { useResizableSplit } from "@/hooks/use-resizable-split";

/**
 * Vertically resizable SQL workspace: editor on top (flexible), a drag handle,
 * and the results pane at a persisted pixel height. The divider supports
 * pointer drag (double-click to reset) and keyboard resize via arrow keys for
 * accessibility. Both panes keep their own internal scrolling.
 */
export function EditorResultsSplit({
  editor,
  results,
}: {
  editor: React.ReactNode;
  results: React.ReactNode;
}) {
  const { height, resizing, beginResize, moveResize, endResize, resetHeight } =
    useResizableSplit();

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{editor}</div>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize results panel"
        aria-valuenow={height}
        title="Drag to resize · double-click to reset"
        tabIndex={0}
        data-testid="results-resize-handle"
        className={cn(
          "relative z-10 h-1.5 shrink-0 cursor-row-resize touch-none border-y border-transparent transition-colors hover:bg-accent/40 focus-visible:bg-accent/60 focus-visible:outline-none",
          resizing && "bg-accent/60",
        )}
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture?.(event.pointerId);
          beginResize(event.clientY);
        }}
        onPointerMove={(event) => moveResize(event.clientY)}
        onPointerUp={(event) => {
          event.currentTarget.releasePointerCapture?.(event.pointerId);
          endResize();
        }}
        onPointerCancel={endResize}
        onDoubleClick={resetHeight}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp") {
            event.preventDefault();
            beginResize(0);
            moveResize(24);
            endResize();
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            beginResize(0);
            moveResize(-24);
            endResize();
          }
        }}
      />
      <div
        className="flex shrink-0 flex-col overflow-hidden"
        style={{ height: `${height}px` }}
      >
        {results}
      </div>
    </div>
  );
}
