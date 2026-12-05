import type { FilterOperator, PresetOption, ValueTypeFilter } from "../types";

export const VALUE_FILTER_OPERATORS: ReadonlyArray<{ value: FilterOperator; label: string }> = [
  { value: "contains", label: "Contains" },
  { value: "==", label: "Equals (==)" },
  { value: "startswith", label: "Starts With" },
  { value: "endswith", label: "Ends With" },
  { value: "!contains", label: "Not Contains" },
  { value: "!=", label: "Not Equals (!=)" }
];

export const COMPARISON_FILTER_OPERATORS: ReadonlyArray<{ value: FilterOperator; label: string }> = [
  { value: "<", label: "< (Less Than)" },
  { value: "<=", label: "<= (Less or Equal)" },
  { value: ">", label: "> (Greater Than)" },
  { value: ">=", label: ">= (Greater or Equal)" }
];

export const VALUE_TYPE_OPTIONS: ReadonlyArray<{ value: ValueTypeFilter; label: string }> = [
  { value: "all", label: "All Types" },
  { value: "integer", label: "Integer" },
  { value: "float", label: "Float" },
  { value: "ip", label: "IP Address" },
  { value: "alphanumeric", label: "Alphanumeric" },
  { value: "alphabetic", label: "Alphabetic" }
];

const IPV4_OCTET_PATTERN = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const IPV4_REGEX = new RegExp(`^${IPV4_OCTET_PATTERN}(?:\\.${IPV4_OCTET_PATTERN}){3}$`);
const HEXTET_REGEX = /^[0-9a-fA-F]{1,4}$/;
const INTEGER_REGEX = /^[+-]?\d+$/;
const FLOAT_REGEX = /^[+-]?(?:\d+\.\d+|\.\d+)(?:[eE][+-]?\d+)?$/;
const ALPHANUMERIC_REGEX = /^[a-zA-Z0-9]+$/;
const ALPHABETIC_REGEX = /^\p{L}+$/u;

export function isIntegerValue(val: string): boolean {
  return INTEGER_REGEX.test(val.trim());
}

export function isFloatValue(val: string): boolean {
  return FLOAT_REGEX.test(val.trim());
}

export function isValidIPv4(val: string): boolean {
  return IPV4_REGEX.test(val.trim());
}

export function isValidIPv6(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed || !trimmed.includes(":")) return false;

  const zoneParts = trimmed.split("%");
  if (zoneParts.length > 2) return false;
  if (zoneParts.length === 2 && !/^[a-zA-Z0-9._-]+$/.test(zoneParts[1])) return false;

  const addr = zoneParts[0];
  const doubleColonParts = addr.split("::");
  if (doubleColonParts.length > 2) return false;

  const hasCompression = doubleColonParts.length === 2;
  const leftRaw = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
  const rightRaw = hasCompression && doubleColonParts[1] ? doubleColonParts[1].split(":") : [];

  let embeddedIpv4Groups = 0;
  if (hasCompression) {
    if (leftRaw.some((g) => g.includes("."))) return false;
    const lastRight = rightRaw[rightRaw.length - 1];
    if (lastRight && lastRight.includes(".")) {
      if (!isValidIPv4(lastRight)) return false;
      rightRaw.pop();
      embeddedIpv4Groups = 2;
    }
    if (rightRaw.some((g) => g.includes("."))) return false;
  } else {
    const lastLeft = leftRaw[leftRaw.length - 1];
    if (lastLeft && lastLeft.includes(".")) {
      if (!isValidIPv4(lastLeft)) return false;
      leftRaw.pop();
      embeddedIpv4Groups = 2;
    }
    if (leftRaw.some((g) => g.includes("."))) return false;
  }

  const allHextets = [...leftRaw, ...rightRaw];
  if (!allHextets.every((g) => HEXTET_REGEX.test(g))) return false;

  const totalGroups = allHextets.length + embeddedIpv4Groups;
  return hasCompression ? totalGroups < 8 : totalGroups === 8;
}

function isValidPort(portStr: string): boolean {
  if (!/^\d{1,5}$/.test(portStr)) return false;
  const port = Number(portStr);
  return port >= 0 && port <= 65535;
}

export function isIpAddressValue(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (isValidIPv4(trimmed) || isValidIPv6(trimmed)) return true;

  // Handle [IPv6]:port
  const bracketMatch = trimmed.match(/^\[([^\]]+)\]:(\d{1,5})$/);
  if (bracketMatch) {
    return isValidIPv6(bracketMatch[1]) && isValidPort(bracketMatch[2]);
  }

  // Handle IPv4:port
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx > 0 && colonIdx === trimmed.lastIndexOf(":")) {
    const hostPart = trimmed.slice(0, colonIdx);
    const portPart = trimmed.slice(colonIdx + 1);
    if (isValidIPv4(hostPart) && isValidPort(portPart)) return true;
  }

  // Handle CIDR notation (IPv4/0-32 or IPv6/0-128)
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx > 0 && slashIdx === trimmed.lastIndexOf("/")) {
    const ipPart = trimmed.slice(0, slashIdx);
    const prefixPart = trimmed.slice(slashIdx + 1);
    if (!/^\d{1,3}$/.test(prefixPart)) return false;
    const prefix = Number(prefixPart);
    if (isValidIPv4(ipPart) && prefix >= 0 && prefix <= 32) return true;
    if (isValidIPv6(ipPart) && prefix >= 0 && prefix <= 128) return true;
  }

  return false;
}

export function isAlphanumericValue(val: string): boolean {
  return ALPHANUMERIC_REGEX.test(val.trim());
}

export function isAlphabeticValue(val: string): boolean {
  return ALPHABETIC_REGEX.test(val.trim());
}

const VALUE_TYPE_VALIDATORS: Record<Exclude<ValueTypeFilter, "all">, (val: string) => boolean> = {
  integer: isIntegerValue,
  float: isFloatValue,
  ip: isIpAddressValue,
  alphanumeric: isAlphanumericValue,
  alphabetic: isAlphabeticValue
};

export function matchesValueType(valStr: unknown, valueType: ValueTypeFilter): boolean {
  if (valueType === "all") return true;
  const val = String(valStr ?? "");
  return VALUE_TYPE_VALIDATORS[valueType](val);
}

export function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];

    if (quote) {
      if (char === quote && input[i - 1] !== "\\") {
        quote = null;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }

    if (char === "(" || char === "[" || char === "{") {
      depth++;
    } else if (char === ")" || char === "]" || char === "}") {
      depth = Math.max(0, depth - 1);
    } else if (char === "," && depth === 0) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }

  parts.push(input.slice(start));
  return parts;
}

export function parseProjectedColumnNames(projectClause: string): string[] {
  return splitTopLevelCommas(projectClause)
    .map((item) => {
      const parts = (item ?? "").trim().split("=");
      return (parts[0] ?? "").trim();
    })
    .filter(Boolean);
}

export function formatFilterClause(field: string, val: string | string[]): string {
  if (Array.isArray(val)) {
    if (val.length === 0) return "";
    if (val.length === 1) return `| where ${field} == "${val[0]}"`;
    return `| where ${field} in (${val.map((v) => `"${v}"`).join(", ")})`;
  }
  return val ? `| where ${field} == "${val}"` : "";
}

export function computeDynamicFilterValues(
  dynamicFilters: { field: string; label?: string }[],
  rows: Record<string, string>[],
  selected: Record<string, string[]>
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (let i = 0; i < dynamicFilters.length; i++) {
    const filter = dynamicFilters[i];
    const hasOwnSelection = (selected[filter.field] || []).length > 0;
    let matchingRows = rows;

    for (let j = 0; j < dynamicFilters.length; j++) {
      if (j === i) continue;
      const otherFilter = dynamicFilters[j];
      const selectedVals = selected[otherFilter.field];
      if (selectedVals && selectedVals.length > 0) {
        if (j > i && hasOwnSelection) {
          continue;
        }
        matchingRows = matchingRows.filter((row) => selectedVals.includes(row[otherFilter.field]));
      }
    }
    const distinctVals = Array.from(new Set(matchingRows.map((r) => r[filter.field]).filter(Boolean)));
    distinctVals.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
    result[filter.field] = distinctVals;
  }
  return result;
}

export function findLastLetIndex(lines: string[]): number {
  let inLet = false;
  let lastLetIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").replace(/\/\/.*$/, "").trim();
    if (!inLet && /^\s*let\s+\w+\s*=/i.test(trimmed)) {
      inLet = true;
    }
    if (inLet && trimmed.endsWith(";")) {
      lastLetIdx = i;
      inLet = false;
    }
  }
  return lastLetIdx;
}

export function getRelatedColumns(
  queryText: string = "",
  tableColumns: string[] = [],
  presetProjectCols?: Set<string>
): string[] {
  if (!tableColumns || tableColumns.length === 0) return [];

  const text = queryText || "";
  // Strip single-line KQL comments (lines starting with // or inline //)
  const strippedLines = text.split("\n").map((line) => {
    const commentIdx = line.indexOf("//");
    return commentIdx >= 0 ? line.slice(0, commentIdx) : line;
  });
  // Only inspect the main query body after any `let ...;` statements so inner `| project` clauses don't hide joined columns
  const lastLetIdx = findLastLetIndex(strippedLines);
  const activeCode = (lastLetIdx >= 0 ? strippedLines.slice(lastLetIdx + 1) : strippedLines).join("\n");

  // 1. Check for | summarize clause
  const summarizeMatch = activeCode.match(/\|\s*summarize\s+([^|]+)/i);
  if (summarizeMatch) {
    return tableColumns;
  }

  const includeDynamicCustomDimensions = (cols: string[]) => {
    const hasCd = cols.some((c) => c.toLowerCase() === "customdimensions" || c.toLowerCase() === "properties");
    if (!hasCd) return cols;
    const existing = new Set(cols);
    const dynamicCdCols = tableColumns.filter(
      (c) => (c.startsWith("customDimensions.") || c.startsWith("Properties.")) && !existing.has(c)
    );
    return dynamicCdCols.length > 0 ? [...cols, ...dynamicCdCols] : cols;
  };

  // 2. Check for | project clause (take the last active | project clause)
  const projectMatches = [...activeCode.matchAll(/\|\s*project\s+([^|]+)/gi)];
  if (projectMatches.length > 0) {
    const lastProjectClause = (projectMatches[projectMatches.length - 1]?.[1] ?? "").trim();
    const projectedNames = parseProjectedColumnNames(lastProjectClause);

    const projectedSet = new Set(projectedNames.map((n) => n.toLowerCase()));
    const matched = tableColumns.filter((col) => projectedSet.has((col ?? "").toLowerCase()));
    if (matched.length > 0) {
      return includeDynamicCustomDimensions(matched);
    }
  }

  // 3. Check presetProjectCols if present
  if (presetProjectCols && presetProjectCols.size > 0) {
    const matched = tableColumns.filter((col) => presetProjectCols.has(col));
    if (matched.length > 0) {
      return includeDynamicCustomDimensions(matched);
    }
  }

  // 4. Default fallback: all columns returned
  return tableColumns;
}

export function matchesValueOperator(valStr: unknown, op: FilterOperator, searchStr: unknown): boolean {
  const searchTerm = String(searchStr ?? "").trim();
  if (!searchTerm) return true;

  const val = String(valStr ?? "");
  const valTrimmedLower = val.trim().toLowerCase();
  const valLower = val.toLowerCase();
  const searchLower = searchTerm.toLowerCase();

  if (op === "contains") {
    return valLower.includes(searchLower);
  }
  if (op === "!contains") {
    return !valLower.includes(searchLower);
  }
  if (op === "==") {
    return valTrimmedLower === searchLower;
  }
  if (op === "!=") {
    return valTrimmedLower !== searchLower;
  }
  if (op === "startswith") {
    return valTrimmedLower.startsWith(searchLower);
  }
  if (op === "endswith") {
    return valTrimmedLower.endsWith(searchLower);
  }

  // Numeric or Date Comparison operators: <, <=, >, >=
  const numVal = Number(val);
  const numTarget = Number(searchTerm);
  const isValNum = val.trim() !== "" && !isNaN(numVal);
  const isTargetNum = !isNaN(numTarget);

  if (isValNum && isTargetNum) {
    if (op === "<") return numVal < numTarget;
    if (op === "<=") return numVal <= numTarget;
    if (op === ">") return numVal > numTarget;
    if (op === ">=") return numVal >= numTarget;
  }

  const dateVal = new Date(val).getTime();
  const dateTarget = new Date(searchTerm).getTime();
  const isValDate = !isNaN(dateVal) && (val.includes("-") || val.includes(":"));
  const isTargetDate = !isNaN(dateTarget);

  if (isValDate && isTargetDate) {
    if (op === "<") return dateVal < dateTarget;
    if (op === "<=") return dateVal <= dateTarget;
    if (op === ">") return dateVal > dateTarget;
    if (op === ">=") return dateVal >= dateTarget;
  }

  // Fallback to string locale comparison
  const cmp = val.localeCompare(searchTerm, undefined, { numeric: true, sensitivity: "base" });
  if (op === "<") return cmp < 0;
  if (op === "<=") return cmp <= 0;
  if (op === ">") return cmp > 0;
  if (op === ">=") return cmp >= 0;

  return false;
}

export function filterValuesByCriteria(
  values: string[],
  search: string,
  op: FilterOperator,
  valueType: ValueTypeFilter = "all"
): string[] {
  return values.filter(
    (val) => matchesValueType(val, valueType) && matchesValueOperator(val, op, search)
  );
}

export function evaluateFilterCondition(
  rawVal: unknown,
  selectedSet: Set<string>,
  op: FilterOperator
): boolean {
  if (!selectedSet || selectedSet.size === 0) return true;
  const strVal = rawVal === null || rawVal === undefined ? "" : String(rawVal);

  if (op === "==" || op === "contains") {
    return selectedSet.has(strVal);
  }
  if (op === "!=" || op === "!contains") {
    return !selectedSet.has(strVal);
  }

  // Comparison and prefix/suffix operators: startswith, endswith, <, <=, >, >=
  return Array.from(selectedSet).some((targetStr) =>
    matchesValueOperator(strVal, op, targetStr)
  );
}

export function isNumericFieldOrOp(field: string, op: string, val: string): boolean {
  if (["<", "<=", ">", ">="].includes(op)) return true;
  const isNumericName = /(_d|_i|_long|_real|_b|_count|_port|Port|Latency|Status|Size|Length|Duration|TimeTaken)$/i.test(field || "") || /^timeTaken/i.test(field || "");
  if (isNumericName) return true;
  const trimmed = (val || "").trim();
  if (trimmed !== "" && !isNaN(Number(trimmed)) && !trimmed.startsWith("0x")) return true;
  return false;
}

export function buildOptionClause(opt: PresetOption, customOp?: string, customVal?: string): string {
  if (!opt || !opt.clause) return "";
  let defaultValMatch = opt.clause.match(/"([^"]*)"/)?.[1];
  if (opt.clause.includes("between")) {
    const betweenMatch = opt.clause.match(/between\s*\(([^)]+)\)/i);
    if (betweenMatch) {
      defaultValMatch = betweenMatch[1];
    }
  } else if (opt.clause.match(/\b(!?in)\s*\(([^)]+)\)/i)) {
    const inMatch = opt.clause.match(/\b(!?in)\s*\(([^)]+)\)/i);
    if (inMatch) {
      defaultValMatch = inMatch[2];
    }
  } else if (opt.clause.match(/\b(!?has)\s*\(([^)]+)\)/i)) {
    const hasMatch = opt.clause.match(/\b(!?has)\s*\(([^)]+)\)/i);
    if (hasMatch) {
      defaultValMatch = hasMatch[2];
    }
  } else {
    const unquotedNumMatch = opt.clause.match(/(==|!=|>=|>|<=|<)\s*([0-9.]+)/);
    if (unquotedNumMatch) {
      defaultValMatch = unquotedNumMatch[2];
    }
  }

  const defaultOp = opt.clause.includes("!contains")
    ? "!contains"
    : opt.clause.includes("contains")
    ? "contains"
    : opt.clause.includes("!in")
    ? "!in"
    : opt.clause.includes("in")
    ? "in"
    : opt.clause.includes("!has")
    ? "!has"
    : opt.clause.includes("has")
    ? "has"
    : opt.clause.includes("between")
    ? "between"
    : opt.clause.includes(">=")
    ? ">="
    : opt.clause.includes(">")
    ? ">"
    : opt.clause.includes("<=")
    ? "<="
    : opt.clause.includes("<")
    ? "<"
    : opt.clause.includes("!=")
    ? "!="
    : "==";

  const fieldMatch = opt.clause.match(/\|\s*where\s+([^\s=!<]+)/i);
  const field = fieldMatch ? (fieldMatch[1] ?? "").trim() : (opt.label ? (opt.label.split(" ")[0] ?? "").trim() : "");

  const op = customOp || defaultOp;
  const rawVal = customVal !== undefined ? customVal : (defaultValMatch ?? "");

  const formatMultiItems = (items: string[]): string =>
    items
      .map((item) => {
        if ((item.startsWith('"') && item.endsWith('"')) || (item.startsWith("'") && item.endsWith("'"))) {
          return item;
        }
        return isNumericFieldOrOp(field, op, item) ? item : `"${item}"`;
      })
      .join(", ");

  if (op === "between") {
    const cleanedVal = (rawVal || "").replace(/^\(|\)$/g, "").trim();
    return `| where ${field} between (${cleanedVal || "400 .. 599"})`;
  }
  if (op === "in" || op === "!in") {
    const trimmedVal = (rawVal || "").trim();
    if (trimmedVal.startsWith("(") && trimmedVal.endsWith(")")) {
      return `| where ${field} ${op} ${trimmedVal}`;
    }
    if (!trimmedVal) {
      return `| where ${field} ${op} (502,403,404,504)`;
    }
    const items = splitTopLevelCommas(trimmedVal).map((v) => v.trim()).filter(Boolean);
    return `| where ${field} ${op} (${formatMultiItems(items)})`;
  }
  if (op === "has" || op === "!has") {
    const trimmedVal = (rawVal || "").trim();
    if (trimmedVal.startsWith("(") && trimmedVal.endsWith(")")) {
      return `| where ${field} ${op} ${trimmedVal}`;
    }
    if (!trimmedVal) {
      return `| where ${field} ${op} ('400','500')`;
    }
    const items = splitTopLevelCommas(trimmedVal).map((v) => v.trim()).filter(Boolean);
    return `| where ${field} ${op} (${formatMultiItems(items)})`;
  }

  const multiVals = rawVal.includes(",")
    ? splitTopLevelCommas(rawVal).map((v) => v.trim()).filter(Boolean)
    : [];

  if (op === "!contains") {
    if (multiVals.length > 1) {
      return `| where ${multiVals.map((v) => `${field} !contains "${v}"`).join(" and ")}`;
    }
    return `| where ${field} !contains "${multiVals.length === 1 ? multiVals[0] : rawVal}"`;
  }
  if (op === "contains") {
    if (multiVals.length > 1) {
      return `| where ${multiVals.map((v) => `${field} contains "${v}"`).join(" or ")}`;
    }
    return `| where ${field} contains "${multiVals.length === 1 ? multiVals[0] : rawVal}"`;
  }
  if (op === "==" && multiVals.length > 1) {
    return `| where ${field} in (${formatMultiItems(multiVals)})`;
  }
  if (op === "!=" && multiVals.length > 1) {
    return `| where ${field} !in (${formatMultiItems(multiVals)})`;
  }

  const singleVal = multiVals.length === 1 ? multiVals[0] : rawVal;
  const isNumeric = isNumericFieldOrOp(field, op, singleVal);
  if (isNumeric) {
    const numericVal = (singleVal || "").trim() !== "" ? (singleVal || "").trim() : "0";
    return `| where ${field} ${op} ${numericVal}`;
  }

  return `| where ${field} ${op} "${singleVal}"`;
}
