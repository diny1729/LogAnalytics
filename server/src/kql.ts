import crypto from "node:crypto";
import type { FilterSelection, ParsedFilter } from "./types.js";

const blockedCommands = /(?:^|;)\s*\.(create|delete|drop|alter|set|ingest|execute|replace|clear)\b/im;
const predicateRegex =
  /^\s*([A-Za-z_][\w.]*)\s*(==|!=|>=|<=|>|<|contains|has|startswith|endswith|in)\s*(.+?)\s*$/i;

export function assertSafeKql(query: string, maxLength: number): void {
  if (query.length > maxLength) {
    throw new Error(`Query is too long. Maximum length is ${maxLength} characters.`);
  }

  if (blockedCommands.test(query)) {
    throw new Error("Operational KQL commands are blocked by this application.");
  }
}

export function parseFilters(query: string): ParsedFilter[] {
  const filters: ParsedFilter[] = [];
  const whereClauses = extractWhereClauses(query);

  for (const clause of whereClauses) {
    const whereBody = clause.body;
    const whereStart = clause.start;
    const parts = splitTopLevelAnd(whereBody);

    for (const part of parts) {
      const expression = part.text.trim();
      if (!expression) continue;

      const predicate = expression.match(predicateRegex);
      if (!predicate) continue;

      filters.push({
        id: stableFilterId(expression, whereStart + part.start),
        field: predicate[1],
        operator: predicate[2].toLowerCase(),
        value: predicate[3].trim(),
        expression,
        enabled: true,
        start: whereStart + part.start,
        end: whereStart + part.end
      });
    }
  }

  return filters;
}

export function applyFilterSelections(query: string, selections: FilterSelection[] = []): string {
  const disabled = new Set(selections.filter((filter) => !filter.enabled).map((filter) => filter.id));
  if (disabled.size === 0) return query;

  const filters = parseFilters(query).filter((filter) => disabled.has(filter.id));
  if (filters.length === 0) return query;

  let nextQuery = query;
  for (const filter of filters.sort((a, b) => b.start - a.start)) {
    nextQuery = removeExpressionAt(nextQuery, filter.start, filter.end);
  }

  return cleanupWhereClauses(nextQuery);
}

function extractWhereClauses(query: string): Array<{ body: string; start: number }> {
  const clauses: Array<{ body: string; start: number }> = [];
  let depth = 0;
  let quote: string | null = null;

  for (let i = 0; i < query.length; i += 1) {
    const char = query[i];
    if (quote) {
      if (char === quote && query[i - 1] !== "\\") quote = null;
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }

    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);

    if (depth === 0 && char === "|") {
      const whereMatch = query.slice(i + 1).match(/^\s*where\s+/i);
      if (whereMatch) {
        const bodyStart = i + 1 + whereMatch[0].length;
        let end = bodyStart;
        let innerDepth = 0;
        let innerQuote: string | null = null;

        while (end < query.length) {
          const c = query[end];
          if (innerQuote) {
            if (c === innerQuote && query[end - 1] !== "\\") innerQuote = null;
          } else if (c === "'" || c === '"') {
            innerQuote = c;
          } else if (c === "(") {
            innerDepth += 1;
          } else if (c === ")") {
            innerDepth = Math.max(0, innerDepth - 1);
          } else if (innerDepth === 0 && c === "|") {
            break;
          }
          end += 1;
        }

        clauses.push({
          body: query.slice(bodyStart, end),
          start: bodyStart
        });
        i = end - 1;
      }
    }
  }

  return clauses;
}

function splitTopLevelAnd(input: string): Array<{ text: string; start: number; end: number }> {
  const parts: Array<{ text: string; start: number; end: number }> = [];
  let start = 0;
  let depth = 0;
  let quote: string | null = null;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quote) {
      if (char === quote && input[index - 1] !== "\\") quote = null;
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }

    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);

    const maybeAnd = input.slice(index, index + 3);
    const before = input[index - 1];
    const after = input[index + 3];
    if (
      depth === 0 &&
      maybeAnd.toLowerCase() === "and" &&
      isBoundary(before) &&
      isBoundary(after)
    ) {
      parts.push({ text: input.slice(start, index), start, end: index });
      start = index + 3;
      index += 2;
    }
  }

  parts.push({ text: input.slice(start), start, end: input.length });
  return parts;
}

function removeExpressionAt(query: string, start: number, end: number): string {
  let removeStart = start;
  let removeEnd = end;
  const before = query.slice(0, start);
  const after = query.slice(end);

  const trailingAnd = after.match(/^\s+and\s+/i);
  if (trailingAnd) {
    removeEnd += trailingAnd[0].length;
  } else {
    const leadingAnd = before.match(/\s+and\s+$/i);
    if (leadingAnd) removeStart -= leadingAnd[0].length;
  }

  return `${query.slice(0, removeStart)}${query.slice(removeEnd)}`;
}

function cleanupWhereClauses(query: string): string {
  return query
    .replace(/\|\s*where\s*(?=\||$)/gi, "")
    .replace(/\|\s*where\s*\n\s*(?=\|)/gi, "")
    .replace(/[ \t]+$/gm, "")
    .trim();
}

function stableFilterId(expression: string, offset: number): string {
  return crypto.createHash("sha256").update(`${offset}:${expression}`).digest("hex").slice(0, 16);
}

function isBoundary(value: string | undefined): boolean {
  return value === undefined || !/[A-Za-z0-9_]/.test(value);
}

export function ensureQueryRowLimit(query: string, maxRows: number): string {
  if (!maxRows || maxRows <= 0) return query;

  let formattedQuery = query;
  const lines = formattedQuery.split("\n");

  // Check if there is an existing take or limit clause (e.g., | take 5000 or | limit 1000)
  let takeIndex = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^\s*\|\s*(take|limit)\s+\d+\s*(;)?\s*(\/\/.*)?$/i.test(lines[i].trim())) {
      takeIndex = i;
      break;
    }
  }

  if (takeIndex !== -1) {
    const existingMatch = lines[takeIndex].match(/\|\s*(take|limit)\s+(\d+)/i);
    const existingLimit = existingMatch ? Number.parseInt(existingMatch[2], 10) : NaN;
    if (!Number.isNaN(existingLimit) && existingLimit > maxRows) {
      lines[takeIndex] = lines[takeIndex].replace(
        /\|\s*(take|limit)\s+\d+/i,
        `| take ${maxRows}`
      );
      formattedQuery = lines.join("\n");
    }
  } else {
    // Check if there is a render clause (e.g. | render barchart)
    // In KQL, render must be the final operator in the pipeline
    const renderIndex = lines.findIndex((l) =>
      /^\s*\|\s*render\b/i.test(l.trim())
    );

    if (renderIndex !== -1) {
      lines.splice(renderIndex, 0, `| take ${maxRows}`);
      formattedQuery = lines.join("\n");
    } else {
      // Find the last non-empty, non-comment line
      let lastActiveIdx = -1;
      for (let i = lines.length - 1; i >= 0; i--) {
        const trimmed = lines[i].trim();
        if (trimmed && !trimmed.startsWith("//")) {
          lastActiveIdx = i;
          break;
        }
      }

      if (lastActiveIdx !== -1) {
        const lastLine = lines[lastActiveIdx];
        if (lastLine.trim().endsWith(";")) {
          lines[lastActiveIdx] = lastLine.replace(/;\s*$/, "");
          lines.splice(lastActiveIdx + 1, 0, `| take ${maxRows};`);
        } else {
          lines.splice(lastActiveIdx + 1, 0, `| take ${maxRows}`);
        }
        formattedQuery = lines.join("\n");
      } else {
        formattedQuery = `${query}\n| take ${maxRows}`;
      }
    }
  }

  // Prepend KQL truncation settings if maxRows > 5000 so Azure Log Analytics API returns the full result set
  if (maxRows > 5000 && !/^\s*set\s+truncationmaxrecords\b/im.test(formattedQuery)) {
    const truncationCap = Math.max(maxRows, 50000);
    formattedQuery = `set truncationmaxrecords = ${truncationCap};\nset notruncation;\n${formattedQuery}`;
  }

  return formattedQuery;
}

