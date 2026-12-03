import { describe, expect, it } from "vitest";

import {
  formatCellValue,
  isNullValue,
  isJsonType,
  isNumericType,
  jsonPreview,
  jsonViewerValue,
  rawCellValue,
} from "./format-cell";

describe("isNumericType", () => {
  it("recognizes integer and decimal types (case/space tolerant)", () => {
    for (const t of ["integer", "BIGINT", "numeric(10,2)", "decimal", "double precision", "real"]) {
      expect(isNumericType(t)).toBe(true);
    }
  });
  it("rejects non-numeric types", () => {
    for (const t of ["text", "varchar(255)", "timestamp", "bool", "uuid", undefined, ""]) {
      expect(isNumericType(t)).toBe(false);
    }
  });
});

describe("formatCellValue", () => {
  it("renders NULL explicitly", () => {
    expect(formatCellValue(null)).toBe("NULL");
    expect(formatCellValue(undefined)).toBe("NULL");
    expect(isNullValue(null)).toBe(true);
  });

  it("renders booleans and numbers", () => {
    expect(formatCellValue(true)).toBe("true");
    expect(formatCellValue(false)).toBe("false");
    expect(formatCellValue(42)).toBe("42");
  });

  it("preserves BIGINT strings without numeric coercion", () => {
    const bigint = "9007199254740993";
    const formatted = formatCellValue(bigint);
    expect(formatted).toBe(bigint);
    expect(typeof formatted).toBe("string");
  });

  it("renders JSON compactly", () => {
    expect(formatCellValue({ role: "admin" })).toBe('{"role":"admin"}');
    expect(formatCellValue([1, 2, 3])).toBe("[1,2,3]");
  });
});

describe("rawCellValue", () => {
  it("returns empty string for NULL", () => {
    expect(rawCellValue(null)).toBe("");
  });

  it("keeps the exact BIGINT string", () => {
    expect(rawCellValue("9007199254740993")).toBe("9007199254740993");
  });

  it("keeps JSON structure", () => {
    expect(rawCellValue({ a: 1 })).toBe('{"a":1}');
  });
});

describe("JSON classification", () => {
  it("detects JSON column types", () => {
    expect(isJsonType("json")).toBe(true);
    expect(isJsonType("JSONB")).toBe(true);
    expect(isJsonType("varchar")).toBe(false);
    expect(isJsonType(undefined)).toBe(false);
  });

  it("classifies objects and JSON strings as viewable", () => {
    expect(jsonViewerValue({ a: 1 }).isJson).toBe(true);
    expect(jsonViewerValue("[1,2,3]").isJson).toBe(true);
    expect(jsonViewerValue('{"x":true}').isJson).toBe(true);
  });

  it("does not treat plain scalars as JSON", () => {
    expect(jsonViewerValue("hello").isJson).toBe(false);
    expect(jsonViewerValue(42).isJson).toBe(false);
    expect(jsonViewerValue(null).isJson).toBe(false);
  });

  it("keeps invalid JSON-looking strings as non-JSON with raw preserved", () => {
    const result = jsonViewerValue("{not valid");
    expect(result.isJson).toBe(false);
    expect(result.raw).toBe("{not valid");
  });

  it("produces a compact preview with ellipsis", () => {
    const long = { a: "x".repeat(200) };
    const preview = jsonPreview(long, 40);
    expect(preview.length).toBeLessThanOrEqual(40);
    expect(preview.endsWith("…")).toBe(true);
  });
});
