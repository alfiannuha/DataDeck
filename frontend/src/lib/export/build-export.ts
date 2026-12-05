import type { QueryResult } from "@/types/api";

import { buildExportFilename, type ExportFormat } from "./filename";
import { csvCellValue, csvEscape, disambiguateColumns, guardFormulaExport, jsonCellValue } from "./values";

export type { ExportFormat };

export interface ExportArtifact {
  filename: string;
  mime: string;
  content: string;
  /** True when the source result was itself truncated by the backend. */
  truncated: boolean;
  rowCount: number;
  columnCount: number;
}

const MIME: Record<ExportFormat, string> = {
  csv: "text/csv;charset=utf-8",
  json: "application/json;charset=utf-8",
};

function toCsv(columns: string[], rows: unknown[][]): string {
  const lines: string[] = [columns.map(csvEscape).join(",")];
  for (const row of rows) {
    lines.push(
      columns
        .map((_, index) =>
          csvEscape(guardFormulaExport(csvCellValue(row[index]))),
        )
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

function toJson(columns: string[], rows: unknown[][]): string {
  const objects = rows.map((row) => {
    const record: Record<string, unknown> = {};
    columns.forEach((name, index) => {
      record[name] = jsonCellValue(row[index]);
    });
    return record;
  });
  return JSON.stringify(objects);
}

/**
 * Build an export artifact from the current result set. This is a pure function
 * over `QueryResult`: it never re-executes SQL and never scrapes the DOM.
 *
 * A result flagged `truncated` produces a partial export; the flag is carried
 * through so the UI can warn the user.
 */
export function buildExport(
  result: QueryResult,
  {
    format,
    connectionName,
    timestamp = new Date(),
  }: {
    format: ExportFormat;
    connectionName?: string | null;
    timestamp?: Date;
  },
): ExportArtifact {
  const columns = disambiguateColumns(result.columns);
  const rows = (result.rows ?? []) as unknown[][];
  const content = format === "csv" ? toCsv(columns, rows) : toJson(columns, rows);

  return {
    filename: buildExportFilename({ connectionName, format, timestamp }),
    mime: MIME[format],
    content,
    truncated: Boolean(result.truncated),
    rowCount: rows.length,
    columnCount: columns.length,
  };
}

/**
 * Save a Blob under the given filename. In the Web/PWA this triggers a browser
 * download; in the Tauri desktop runtime it opens a native Save dialog and writes
 * to the chosen path (WKWebView does not honor `<a download>`). Returns whether
 * the file was saved (false on user cancel or empty runtime).
 */
export async function downloadBlob(blob: Blob, filename: string): Promise<boolean> {
  if (typeof document === "undefined") return false;
  const { isTauri, saveBlobDesktop } = await import("@/lib/desktop-io");
  if (isTauri()) {
    try {
      return await saveBlobDesktop(blob, filename);
    } catch (error) {
      console.error("save failed", error);
      return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}

/**
 * Save an export artifact under its filename. Kept separate from the serializers
 * so the export layer stays testable without a DOM.
 */
export async function downloadExport(artifact: ExportArtifact): Promise<boolean> {
  return downloadBlob(
    new Blob([artifact.content], { type: artifact.mime }),
    artifact.filename,
  );
}
