"use client";

/**
 * Last-resort error screen. It renders its own document (outside the root
 * layout / providers), so it cannot rely on the theme store. It still respects
 * the OS appearance via `prefers-color-scheme` so a crash on a light system does
 * not abruptly show a dark screen.
 */
export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <style>{`
          :root{color-scheme:light dark;}
          .dd-error{background:#f6f6f7;color:#18181b;}
          .dd-error button{border-color:#d4d4d8;color:inherit;}
          @media (prefers-color-scheme: dark){
            .dd-error{background:#09090b;color:#fafafa;}
            .dd-error button{border-color:#3f3f46;}
          }
        `}</style>
        <div
          role="alert"
          className="dd-error flex min-h-screen flex-col items-center justify-center gap-3 p-8 text-center"
        >
          <p className="text-sm font-medium">DataDeck failed to start.</p>
          <button
            type="button"
            onClick={reset}
            className="rounded-md border px-3 py-1.5 text-sm"
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
