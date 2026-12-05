import type { QueryTable } from "../types";

export type TimezoneMode = "local" | "utc" | "ist";

export function formatCell(value: unknown, timezone: TimezoneMode | boolean = "local"): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  const str = String(value).trim();

  // Check if string looks like an ISO date/timestamp (e.g., 2026-07-16T02:18:57Z or with milliseconds/offsets)
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/i.test(str)) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const mode: TimezoneMode =
        timezone === true ? "local" : timezone === false ? "utc" : timezone;
      if (mode === "ist") {
        return d.toLocaleString(undefined, { timeZone: "Asia/Kolkata" });
      }
      if (mode === "utc") {
        return d.toLocaleString(undefined, { timeZone: "UTC" });
      }
      return d.toLocaleString();
    }
  }
  return str;
}

export function csvEscape(value: string): string {
  if (!/[",\n]/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

export function toCsv(
  columns: QueryTable["columns"],
  rows: unknown[][],
  timezone: TimezoneMode | boolean = "local"
): string {
  const header = columns.map((column) => csvEscape(column.name)).join(",");
  const body = rows
    .map((row) => row.map((cell) => csvEscape(formatCell(cell, timezone))).join(","))
    .join("\n");
  return `${header}\n${body}`;
}

export function formatIso(year: number, month: number, day: number, hour: number, min: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month + 1)}-${pad(day)}T${pad(hour)}:${pad(min)}`;
}

/**
 * Dynamically expands JSON keys from a `customDimensions` column into `customDimensions.<key>` columns
 * so app-specific custom dimensions appear as first-class filterable/sortable columns in the result table.
 */
export function expandCustomDimensionsTable(rawTable: QueryTable): QueryTable {
  if (!rawTable || !Array.isArray(rawTable.columns) || !Array.isArray(rawTable.rows)) {
    return rawTable;
  }

  const cdIdx = rawTable.columns.findIndex(
    (c) => c.name.toLowerCase() === "customdimensions" || c.name.toLowerCase() === "properties"
  );
  if (cdIdx < 0 || rawTable.rows.length === 0) {
    return rawTable;
  }
  const cdColName = rawTable.columns[cdIdx].name;

  const parsedRows: Array<Record<string, unknown> | null> = new Array(rawTable.rows.length).fill(null);
  const keySet = new Set<string>();
  const existingNames = new Set(rawTable.columns.map((c) => c.name));

  for (let rIdx = 0; rIdx < rawTable.rows.length; rIdx++) {
    const cell = rawTable.rows[rIdx]?.[cdIdx];
    if (cell === null || cell === undefined || cell === "") continue;
    let obj: unknown = cell;
    if (typeof cell === "string") {
      const trimmed = cell.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        obj = JSON.parse(trimmed);
      } catch {
        continue;
      }
    }
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      const rec = obj as Record<string, unknown>;
      parsedRows[rIdx] = rec;
      for (const k of Object.keys(rec)) {
        if (!existingNames.has(`${cdColName}.${k}`)) {
          keySet.add(k);
        }
      }
    }
  }

  if (keySet.size === 0) {
    return rawTable;
  }

  const sortedKeys = Array.from(keySet).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  const extraCols = sortedKeys.map((k) => ({ name: `${cdColName}.${k}`, type: "string" }));
  const nextRows = rawTable.rows.map((row, rIdx) => {
    const parsed = parsedRows[rIdx];
    const extras = sortedKeys.map((k) => {
      if (!parsed || !(k in parsed) || parsed[k] === null || parsed[k] === undefined) return "";
      const v = parsed[k];
      return typeof v === "object" ? JSON.stringify(v) : String(v);
    });
    return [...row, ...extras];
  });

  return {
    ...rawTable,
    columns: [...rawTable.columns, ...extraCols],
    rows: nextRows
  };
}
