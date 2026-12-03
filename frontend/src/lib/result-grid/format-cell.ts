/**
 * Result-cell value rendering.
 *
 * Values arrive from the backend already JSON-safe (BIGINT as string, BYTEA as
 * base64, JSON embedded). We only format for display; we never coerce BIGINT
 * strings back to numbers.
 */

// Cache compact JSON per value object so repeated renders (scroll/virtualize)
// do not re-stringify the same JSON cell.
const jsonCache = new WeakMap<object, string>();

export function isNullValue(value: unknown): boolean {
  return value === null || value === undefined;
}

const NUMERIC_TYPES = new Set([
  "smallint", "integer", "int", "int2", "int4", "int8", "bigint",
  "serial", "bigserial", "smallserial", "mediumint", "tinyint",
  "decimal", "numeric", "real", "double", "double precision", "float",
  "float4", "float8", "money",
]);

/** True for integer/decimal/numeric column types (right-aligned for scanning). */
export function isNumericType(dataType: string | undefined): boolean {
  const base = (dataType ?? "").toLowerCase().trim().split(/[ (]/)[0];
  return NUMERIC_TYPES.has(base);
}

/** True when the column's declared type is JSON/JSONB (PostgreSQL/MySQL). */
export function isJsonType(dataType: string | undefined): boolean {
  const base = (dataType ?? "").toLowerCase().trim().split(/[ (]/)[0];
  return base === "json" || base === "jsonb";
}

const JSON_CONTAINER = /^[[{]/;

/**
 * Classify a cell as JSON for the viewer. A value is viewable JSON when either
 * the column type is JSON/JSONB, or the string/object content parses as JSON
 * and looks like an object/array. Scalars (plain numbers, text) are not treated
 * as JSON to avoid misclassifying ordinary values.
 */
export function jsonViewerValue(value: unknown): {
  isJson: boolean;
  parsed: unknown;
  raw: string;
} {
  if (isNullValue(value)) return { isJson: false, parsed: null, raw: "" };
  if (typeof value === "object") {
    const raw =
      jsonCache.get(value as object) ?? JSON.stringify(value);
    jsonCache.set(value as object, raw);
    return { isJson: true, parsed: value, raw };
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (JSON_CONTAINER.test(trimmed)) {
      try {
        return { isJson: true, parsed: JSON.parse(trimmed), raw: value };
      } catch {
        return { isJson: false, parsed: null, raw: value };
      }
    }
  }
  return { isJson: false, parsed: null, raw: rawCellValue(value) };
}

/** Compact one-line preview for a JSON cell (truncation is display-only). */
export function jsonPreview(value: unknown, maxLength = 120): string {
  const text = typeof value === "string" ? value : formatCellValue(value);
  const compact = text.replace(/\s+/g, " ");
  return compact.length > maxLength ? `${compact.slice(0, maxLength - 1)}…` : compact;
}


/** Display text for a cell. NULL renders as an explicit marker. */
export function formatCellValue(value: unknown): string {
  if (isNullValue(value)) return "NULL";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (typeof value === "object") {
    const cached = jsonCache.get(value as object);
    if (cached !== undefined) return cached;
    const text = JSON.stringify(value);
    jsonCache.set(value as object, text);
    return text;
  }
  return String(value);
}

/** Raw value for clipboard: preserves BIGINT precision and JSON structure. */
export function rawCellValue(value: unknown): string {
  if (isNullValue(value)) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
