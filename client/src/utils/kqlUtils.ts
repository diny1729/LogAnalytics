import type { PresetOption, PresetQuery, KqlSyntaxError } from "../types";
import { PRESETS, CUSTOM_PRESET } from "../constants/presets";
import { VALID_KQL_OPERATORS } from "../constants/kql";
import { buildOptionClause, findLastLetIndex } from "./filterUtils";
export { findLastLetIndex };

export function findMatchingPreset(queryText: string): PresetQuery {
  const clean = (queryText || "").trim();
  if (!clean) return CUSTOM_PRESET;

  for (const preset of PRESETS) {
    if (preset.id === "custom") continue;

    if (preset.id === "afd-firewall" && /AzureDiagnostics/i.test(clean) && /FrontDoorWebApplicationFirewallLog/i.test(clean)) {
      return preset;
    }
    if (preset.id === "afd-access" && /AzureDiagnostics/i.test(clean) && /FrontDoorAccessLog/i.test(clean) && !/FrontDoorWebApplicationFirewallLog/i.test(clean)) {
      return preset;
    }
    if (preset.id === "azfw-network" && /AzureDiagnostics/i.test(clean) && /NetworkRule/i.test(clean)) {
      return preset;
    }
    if (preset.id === "azfw-application" && /AzureDiagnostics/i.test(clean) && /AZFWApplicationRule/i.test(clean)) {
      return preset;
    }
    if (preset.id === "app-gateway" && /AzureDiagnostics/i.test(clean) && /ApplicationGatewayAccessLog/i.test(clean)) {
      return preset;
    }
    if (preset.id === "keyvault-audit-log" && /AzureDiagnostics/i.test(clean) && /AuditEvent/i.test(clean)) {
      return preset;
    }
    if (preset.id === "automation-job-logs" && /AzureDiagnostics/i.test(clean) && /JobLogs/i.test(clean)) {
      return preset;
    }
    if (preset.id === "nsg-logs" && /AzureDiagnostics/i.test(clean) && /NetworkSecurity/i.test(clean)) {
      return preset;
    }
    if (preset.id === "storage-file" && /^StorageFileLogs\b/im.test(clean)) {
      return preset;
    }
    if (preset.id === "storage-blob" && /^StorageBlobLogs\b/im.test(clean)) {
      return preset;
    }
    if (preset.id === "kube-events" && /^KubeEvents\b/im.test(clean)) {
      return preset;
    }
    if (preset.id === "email-delivery-status" && /^ACSEmailDeliveryStatusOperations\b/im.test(clean)) {
      return preset;
    }
    if (preset.id === "appservice-http-logs" && /^AppServiceHTTPLogs\b/im.test(clean)) {
      return preset;
    }
    if (preset.id === "wvd-connections" && /^WVDConnections\b/im.test(clean)) {
      return preset;
    }
    if (preset.id === "datatype-log-usage" && /^Usage\b/im.test(clean)) {
      return preset;
    }
    if (preset.id === "sms-incoming-operations" && /^ACSSMSIncomingOperations\b/im.test(clean)) {
      return preset;
    }
    if (preset.id === "adf-pipeline-logs" && /AzureDiagnostics/i.test(clean) && /FACTORIES/i.test(clean)) {
      return preset;
    }
  }

  return CUSTOM_PRESET;
}

export function getTimespanKql(value: string, start?: string, end?: string): string {
  switch (value) {
    case "PT1H": return "| where TimeGenerated > ago(1h)";
    case "PT2H": return "| where TimeGenerated > ago(2h)";
    case "PT4H": return "| where TimeGenerated > ago(4h)";
    case "PT6H": return "| where TimeGenerated > ago(6h)";
    case "PT24H": return "| where TimeGenerated > ago(24h)";
    case "P7D": return "| where TimeGenerated > ago(7d)";
    case "CUSTOM": 
      if (start && end) {
        return `| where TimeGenerated between (datetime(${start}) .. datetime(${end}))`;
      }
      return "| where TimeGenerated > ago(24h)";
    default: return "| where TimeGenerated > ago(24h)";
  }
}

export function escapeRegex(str: string): string {
  return (str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function validateKql(query: string): KqlSyntaxError[] {
  if (!query || typeof query !== "string") return [];
  const errors: KqlSyntaxError[] = [];

  const queryWithoutVerbatimDouble = query.replace(/@"(?:[^"])*"/g, (match) => '"__STR__"' + "\n".repeat(match.split("\n").length - 1));
  const queryWithoutVerbatimSingle = queryWithoutVerbatimDouble.replace(/@'(?:[^'])*'/g, (match) => "'__STR__'" + "\n".repeat(match.split("\n").length - 1));
  const queryWithPlaceholderStrings = queryWithoutVerbatimSingle
    .replace(/"(?:[^"\\\n]|\\.)*"/g, '"__STR__"')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, "'__STR__'");

  const queryWithoutCaseBlocks = queryWithPlaceholderStrings.replace(/extend\s+[a-zA-Z0-9_]+\s*=\s*case\s*\([\s\S]*?\n\)/gi, (match) => {
    const lineCount = match.split("\n").length - 1;
    return "extend _skipped = 1" + "\n".repeat(lineCount);
  });

  const rawLines = query.split("\n");
  const processedLines = queryWithoutCaseBlocks.split("\n");
  let totalOpenParen = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const lineNum = i + 1;
    const originalLine = rawLines[i] ?? "";
    let rawLine = processedLines[i] ?? "";

    const commentIdx = originalLine.indexOf("//");
    if (commentIdx >= 0) {
      rawLine = rawLine.slice(0, commentIdx);
    }
    const trimmed = (rawLine ?? "").trim();
    if (!trimmed) continue;

    const withoutValidPlaceholders = (rawLine ?? "").replace(/"__STR__"/g, "").replace(/'__STR__'/g, "");
    if (withoutValidPlaceholders.includes('"')) {
      errors.push({ line: lineNum, message: `Unclosed double quote (") on line ${lineNum}` });
    }
    if (withoutValidPlaceholders.includes("'")) {
      errors.push({ line: lineNum, message: `Unclosed single quote (') on line ${lineNum}` });
    }

    for (let j = 0; j < withoutValidPlaceholders.length; j++) {
      if (withoutValidPlaceholders[j] === "(") totalOpenParen++;
      if (withoutValidPlaceholders[j] === ")") totalOpenParen--;
    }

    if (trimmed.startsWith("|")) {
      const pipeContent = trimmed.slice(1).trim();
      if (!pipeContent) {
        errors.push({ line: lineNum, message: `Empty pipe operator '|' on line ${lineNum}` });
      } else {
        const firstWord = (pipeContent.split(/\s+/)[0] ?? "").toLowerCase();
        if (firstWord && !VALID_KQL_OPERATORS.has(firstWord) && !pipeContent.startsWith("//")) {
          errors.push({ line: lineNum, message: `Unknown KQL operator '${firstWord}' on line ${lineNum}` });
        }
        if (firstWord === "where") {
          const restOfWhere = pipeContent.slice(5).trim();
          if (!restOfWhere) {
            errors.push({ line: lineNum, message: `'where' clause requires a condition on line ${lineNum}` });
          } else {
            if (/\b[a-zA-Z0-9_]+\s*=(?![=~])\s*[^=~]/.test(rawLine)) {
              errors.push({ line: lineNum, message: `Invalid assignment '=' in 'where' clause on line ${lineNum}. Use '==' for equality comparison.` });
            }

            if (/\b(?:!?in~?)\s*\(\s*\)/i.test(rawLine)) {
              errors.push({ line: lineNum, message: `Empty set 'in ()' on line ${lineNum}: specify at least one value` });
            } else if (/\b(?:!?in~?)\s*$/i.test(rawLine)) {
              errors.push({ line: lineNum, message: `'in' operator requires value set '(val1, val2)' on line ${lineNum}` });
            }

            if (/\b(?:!?has(?:_any|_all|_cs)?)\s*\(\s*\)/i.test(rawLine)) {
              errors.push({ line: lineNum, message: `Empty arguments in 'has ()' on line ${lineNum}` });
            } else if (/\b(?:!?has(?:_any|_all|_cs)?)\s*$/i.test(rawLine)) {
              errors.push({ line: lineNum, message: `'has' operator requires search term or set on line ${lineNum}` });
            }
          }
        }
        if (firstWord === "project" && pipeContent.split(/\s+/).length === 1) {
          let hasContinuation = false;
          for (let nextIdx = i + 1; nextIdx < rawLines.length; nextIdx++) {
            const t = (rawLines[nextIdx] ?? "").trim();
            if (!t || t.startsWith("//")) continue;
            if (!t.startsWith("|") && !t.startsWith("let ")) {
              hasContinuation = true;
            }
            break;
          }
          if (!hasContinuation) {
            errors.push({ line: lineNum, message: `'project' clause requires column names on line ${lineNum}` });
          }
        }
        if (firstWord === "extend" && pipeContent.split(/\s+/).length === 1) {
          let hasContinuation = false;
          for (let nextIdx = i + 1; nextIdx < rawLines.length; nextIdx++) {
            const t = (rawLines[nextIdx] ?? "").trim();
            if (!t || t.startsWith("//")) continue;
            if (!t.startsWith("|") && !t.startsWith("let ")) {
              hasContinuation = true;
            }
            break;
          }
          if (!hasContinuation) {
            errors.push({ line: lineNum, message: `'extend' clause requires an assignment on line ${lineNum}` });
          }
        }
      }
    }

    if (trimmed.endsWith("|")) {
      errors.push({ line: lineNum, message: `Trailing pipe operator '|' on line ${lineNum}` });
    }
  }

  const whereClauses = (queryWithPlaceholderStrings ?? "").split(/\n\|\s*/);
  for (const clause of whereClauses) {
    if (/^\s*where\b/i.test(clause)) {
      const betweenMatches = [...clause.matchAll(/\b(!?between)\b/gi)];
      for (const m of betweenMatches) {
        const afterBetween = (clause.slice((m.index ?? 0) + m[0].length) ?? "").trim();
        if (!afterBetween || afterBetween === "(") {
          errors.push({ line: 1, message: `'between' operator requires range '(min .. max)'` });
        } else if (!afterBetween.includes("..")) {
          errors.push({ line: 1, message: `Invalid 'between' range syntax. Expected: between (min .. max)` });
        }
      }
    }
  }

  if (totalOpenParen > 0) {
    errors.push({ line: rawLines.length, message: `Unbalanced parenthesis: Missing closing ')'` });
  } else if (totalOpenParen < 0) {
    errors.push({ line: 1, message: `Unbalanced parenthesis: Extra closing ')'` });
  }

  return errors;
}

export function healCorruptedWafBlocksQuery(query: string): string {
  if (!query || !query.includes("let wafBlocks")) return query;

  const wafIdx = query.indexOf("let wafBlocks");
  const accessIdx = query.indexOf("let accessLogs");
  if (wafIdx !== -1 && accessIdx !== -1 && accessIdx > wafIdx) {
    const between = query.slice(wafIdx, accessIdx);
    const trimmedBetween = between.trim();
    if (!trimmedBetween.endsWith(";") || between.includes("Country") || between.includes("| project \n")) {
      const existingActionMatch = between.match(/\|\s*where\s+action_s\s+[^\n;]+/i);
      const actionClause = existingActionMatch ? existingActionMatch[0].trim() : '| where action_s =~ "Block"';
      const canonicalWaf = `let wafBlocks = AzureDiagnostics\n    | where Category =~ "FrontDoorWebApplicationFirewallLog"\n    ${actionClause}\n    | project TimeGenerated, Resource, host_s, action_s, ruleName_s, requestUri_s, Client_IP = clientIP_s, trackingReference_s, socketIP_s, details_data_s, details_matches_s, details_msg_s;\n`;
      return query.slice(0, wafIdx) + canonicalWaf + query.slice(accessIdx);
    }
  }
  return query;
}

function findFirstLetEndIndex(preamble: string[]): number {
  let inLet = false;
  for (let i = 0; i < preamble.length; i++) {
    const trimmed = (preamble[i] ?? "").trim();
    if (!inLet && /^let\s+\w+\s*=/i.test(trimmed)) {
      inLet = true;
    }
    if (inLet && trimmed.endsWith(";")) {
      return i;
    }
  }
  return preamble.length - 1;
}

function canFilterInFirstLetBlock(firstLetLines: string[], field: string): boolean {
  if (!field) return false;
  const projIdx = firstLetLines.findIndex((l) => /^\s*\|\s*project\b/i.test(l));
  if (projIdx === -1) return true;
  const projParts: string[] = [];
  for (let i = projIdx; i < firstLetLines.length; i++) {
    const line = firstLetLines[i];
    if (i > projIdx && /^\s*\|/.test(line)) break;
    projParts.push(line);
    if (line.trim().endsWith(";")) break;
  }
  const projClause = projParts.join(" ").replace(/^\s*\|\s*project\s+/i, "").replace(/;\s*$/, "");
  const cols = projClause.split(",").map((c) => c.trim()).filter(Boolean);
  const fieldLower = field.toLowerCase();
  return cols.some((col) => !col.includes("=") && col.toLowerCase() === fieldLower);
}

function insertIntoFirstLetAfterResourceOrCategory(
  preamble: string[],
  clause: string,
  field: string
): string[] | null {
  if (preamble.length === 0) return null;
  const firstLetEndIdx = findFirstLetEndIndex(preamble);
  const firstLetLines = preamble.slice(0, firstLetEndIdx + 1);
  if (!canFilterInFirstLetBlock(firstLetLines, field)) return null;

  const isResourceField = field.toLowerCase() === "resource";
  const resIdx = !isResourceField
    ? firstLetLines.findIndex((l) => /^\s*\|\s*where\s+Resource\b/i.test(l))
    : -1;
  const catIdx = firstLetLines.findIndex((l) => /^\s*\|\s*where\s+Category\b/i.test(l));
  const anchorIdx = resIdx !== -1 ? resIdx : catIdx;
  if (anchorIdx === -1) return null;

  const indent = preamble[anchorIdx].match(/^(\s*)/)?.[1] ?? "";
  const updated = [...preamble];
  updated.splice(anchorIdx + 1, 0, `${indent}${clause}`);
  return updated;
}

export function updateQueryConditionOption(
  query: string,
  opt: PresetOption,
  enabled: boolean,
  currentOp?: string,
  currentVal?: string,
  previousOp?: string,
  previousVal?: string
): string {
  const currentClause = buildOptionClause(opt, currentOp, currentVal);
  const previousClause =
    previousOp !== undefined || previousVal !== undefined
      ? buildOptionClause(opt, previousOp, previousVal)
      : currentClause;

  const lines = (query || "").split("\n");
  const fieldMatch = opt.clause ? opt.clause.match(/\|\s*where\s+([^\s=!<~>]+)/i) : null;
  const field = fieldMatch ? (fieldMatch[1] ?? "").trim() : (opt.label ? (opt.label.split(" ")[0] ?? "").trim() : "");

  const isMatch = (line: string) => {
    const trimmed = (line ?? "").trim();
    if (trimmed === (currentClause || "").trim() || trimmed === (previousClause || "").trim() || trimmed === (opt.clause || "").trim()) {
      return true;
    }
    if (field && new RegExp(`^\\|?\\s*where\\s*\\(?\\s*${escapeRegex(field)}(?:\\b|\\s|$|[=!<~>\\(])`, "i").test(trimmed)) {
      return true;
    }
    return false;
  };

  const lastLetIdx = findLastLetIndex(lines);
  const preamble = lastLetIdx >= 0 ? lines.slice(0, lastLetIdx + 1) : [];
  const mainLines = lastLetIdx >= 0 ? lines.slice(lastLetIdx + 1) : [...lines];

  if (!enabled) {
    const filteredPreamble = preamble.filter((l) => !isMatch(l));
    const filteredMain = mainLines.filter((l) => !isMatch(l));
    return [...filteredPreamble, ...filteredMain].join("\n");
  }

  const preambleMatchIdx = preamble.findIndex((l) => isMatch(l));
  if (preambleMatchIdx !== -1) {
    const indent = preamble[preambleMatchIdx].match(/^(\s*)/)?.[1] ?? "";
    preamble[preambleMatchIdx] = `${indent}${currentClause}`;
    return [...preamble, ...mainLines].join("\n");
  }

  const matchIdx = mainLines.findIndex((l) => isMatch(l));
  if (matchIdx !== -1) {
    mainLines[matchIdx] = currentClause;
    return [...preamble, ...mainLines].join("\n");
  }

  const updatedPreamble = insertIntoFirstLetAfterResourceOrCategory(preamble, currentClause, field);
  if (updatedPreamble) {
    return [...updatedPreamble, ...mainLines].join("\n");
  }

  let insertIdx = -1;
  for (let i = 0; i < mainLines.length; i++) {
    if (/^\s*\|\s*(project|summarize|order\s+by|sort\s+by|take|limit|render|top)\b/i.test(mainLines[i])) {
      insertIdx = i;
      break;
    }
  }

  if (insertIdx !== -1) {
    mainLines.splice(insertIdx, 0, currentClause);
  } else {
    mainLines.push(currentClause);
  }

  return [...preamble, ...mainLines].join("\n");
}

export function selectAllPresetOptionsInQuery(
  query: string,
  preset: PresetQuery,
  ops: Record<string, string>,
  vals: Record<string, string>
): string {
  let updatedQuery = query;
  for (const opt of preset.options) {
    updatedQuery = updateQueryConditionOption(updatedQuery, opt, true, ops[opt.label], vals[opt.label]);
  }
  return updatedQuery;
}

export function clearAllPresetOptionsInQuery(
  query: string,
  preset: PresetQuery,
  ops: Record<string, string>,
  vals: Record<string, string>
): string {
  let updatedQuery = query;
  for (const opt of preset.options) {
    updatedQuery = updateQueryConditionOption(updatedQuery, opt, false, ops[opt.label], vals[opt.label]);
  }
  return updatedQuery;
}

export function updateQueryDynamicFilter(
  query: string,
  field: string,
  filterObj: { field: string; clauseTemplate: (val: string | string[]) => string } | undefined,
  prevSelected: string[] | undefined,
  nextSelected: string[] | undefined
): string {
  const prevClause = prevSelected && prevSelected.length > 0 && filterObj ? (filterObj.clauseTemplate(prevSelected) ?? "").trim() : "";
  const nextClause = nextSelected && nextSelected.length > 0 && filterObj ? (filterObj.clauseTemplate(nextSelected) ?? "").trim() : "";

  const lines = (query || "").split("\n");
  const isMatch = (line: string) => {
    const trimmed = (line ?? "").trim();
    if (prevClause && trimmed === prevClause) return true;
    if (new RegExp(`^\\|\\s*where\\s+${escapeRegex(field)}\\s+in\\s*\\(`, "i").test(trimmed)) return true;
    if (new RegExp(`^\\|\\s*where\\s+${escapeRegex(field)}\\s*(=~?|==)\\s*`, "i").test(trimmed)) return true;
    return false;
  };

  const lastLetIdx = findLastLetIndex(lines);
  const preamble = lastLetIdx >= 0 ? lines.slice(0, lastLetIdx + 1) : [];
  const mainLines = lastLetIdx >= 0 ? lines.slice(lastLetIdx + 1) : [...lines];

  if (!nextClause) {
    const filteredPreamble = preamble.filter((l) => !isMatch(l));
    const filteredMain = mainLines.filter((l) => !isMatch(l));
    return [...filteredPreamble, ...filteredMain].join("\n");
  }

  const preambleMatchIdx = preamble.findIndex((l) => isMatch(l));
  if (preambleMatchIdx !== -1) {
    const indent = preamble[preambleMatchIdx].match(/^(\s*)/)?.[1] ?? "";
    preamble[preambleMatchIdx] = `${indent}${nextClause}`;
    return [...preamble, ...mainLines].join("\n");
  }

  const matchIdx = mainLines.findIndex((l) => isMatch(l));
  if (matchIdx !== -1) {
    mainLines[matchIdx] = nextClause;
    return [...preamble, ...mainLines].join("\n");
  }

  const updatedPreamble = insertIntoFirstLetAfterResourceOrCategory(preamble, nextClause, field);
  if (updatedPreamble) {
    return [...updatedPreamble, ...mainLines].join("\n");
  }

  let terminalIdx = -1;
  for (let i = 0; i < mainLines.length; i++) {
    if (/^\s*\|\s*(project|summarize|order\s+by|sort\s+by|take|limit|render|top)\b/i.test(mainLines[i])) {
      terminalIdx = i;
      break;
    }
  }

  if (terminalIdx !== -1) {
    mainLines.splice(terminalIdx, 0, nextClause);
  } else {
    mainLines.push(nextClause);
  }
  return [...preamble, ...mainLines].join("\n");
}

export function updateQueryProjectColumns(
  query: string,
  preset: PresetQuery,
  selectedCols: Set<string>
): string {
  const cleanQuery = healCorruptedWafBlocksQuery(query || "");

  const activeProject = preset.projectColumns
    .filter((c) => selectedCols.has(c))
    .map((c) => preset.columnExpressions?.[c] || c);

  const newProjectLine = activeProject.length > 0
    ? preset.multilineProject
      ? `| project \n    ${activeProject.join(", \n    ")}`
      : `| project ${activeProject.join(", ")}`
    : "";

  const lines = cleanQuery.split("\n");
  const lastLetIdx = findLastLetIndex(lines);

  const preamble = lastLetIdx >= 0 ? lines.slice(0, lastLetIdx + 1) : [];
  const mainLines = lastLetIdx >= 0 ? lines.slice(lastLetIdx + 1) : [...lines];

  let projectStartIdx = -1;
  for (let i = mainLines.length - 1; i >= 0; i--) {
    if (/^\s*\|\s*project\b/i.test(mainLines[i])) {
      projectStartIdx = i;
      break;
    }
  }

  if (projectStartIdx !== -1) {
    let projectEndIdx = projectStartIdx;
    for (let i = projectStartIdx + 1; i < mainLines.length; i++) {
      const trimmed = mainLines[i].trim();
      if (trimmed.startsWith("|") || trimmed.startsWith("let ") || trimmed.endsWith(";")) {
        break;
      }
      projectEndIdx = i;
    }

    if (newProjectLine) {
      mainLines.splice(projectStartIdx, projectEndIdx - projectStartIdx + 1, newProjectLine);
    } else {
      mainLines.splice(projectStartIdx, projectEndIdx - projectStartIdx + 1);
    }
    return [...preamble, ...mainLines].join("\n");
  }

  if (newProjectLine) {
    let renderIdx = -1;
    for (let i = 0; i < mainLines.length; i++) {
      if (/^\s*\|\s*render\b/i.test(mainLines[i])) {
        renderIdx = i;
        break;
      }
    }
    if (renderIdx !== -1) {
      mainLines.splice(renderIdx, 0, newProjectLine);
    } else {
      mainLines.push(newProjectLine);
    }
  }

  return [...preamble, ...mainLines].join("\n");
}

export function getPresetTable(preset: PresetQuery): string {
  if (!preset || !preset.baseQuery) return "LogTable";
  const line = (preset.baseQuery.split("\n")[0] ?? "").trim();
  return (line.split("|")[0] ?? "").trim() || "LogTable";
}

export function getPresetDesc(preset: PresetQuery): string {
  if (!preset) return "";
  return `${(preset.projectColumns || []).length} projected columns · ${(preset.options || []).length} filter options`;
}

export function generateQuery(
  preset: PresetQuery,
  conditionOptions: Set<string>,
  projectCols: Set<string>,
  dynamicVals: Record<string, string[]>,
  ops: Record<string, string> = {},
  vals: Record<string, string> = {}
): string {
  const activeProject = (preset.projectColumns || [])
    .filter((c) => projectCols.has(c))
    .map((c) => preset.columnExpressions?.[c] || c);

  const projectLine = activeProject.length > 0
    ? preset.multilineProject
      ? `| project \n    ${activeProject.join(", \n    ")}`
      : `| project ${activeProject.join(", ")}`
    : "";

  const dynamicClauses =
    preset.dynamicFilters
      ?.map((f) => {
        const selected = dynamicVals[f.field];
        if (!selected || selected.length === 0) return null;
        return f.clauseTemplate(selected);
      })
      .filter(Boolean) || [];

  const conditionClauses = (preset.options || [])
    .filter((o) => conditionOptions.has(o.label) || conditionOptions.has(o.clause))
    .map((o) => buildOptionClause(o, ops[o.label], vals[o.label]));

  return [
    preset.baseQuery || "",
    ...dynamicClauses,
    ...conditionClauses,
    projectLine
  ]
    .filter(Boolean)
    .join("\n");
}

export function updateQueryTimespan(newQuery: string, tsValue: string, start: string, end: string): string {
  const kqlClause = getTimespanKql(tsValue, start, end);
  if (!newQuery) return kqlClause;

  const lines = newQuery.split("\n");
  const lastLetIdx = findLastLetIndex(lines);
  const preamble = lastLetIdx >= 0 ? lines.slice(0, lastLetIdx + 1) : [];
  const mainLines = lastLetIdx >= 0 ? lines.slice(lastLetIdx + 1) : [...lines];

  const regex = /\|\s*where\s+TimeGenerated\s+(>|between)[^\n]+/i;

  // If `let` blocks already have a TimeGenerated filter, update all of them in place
  if (preamble.length > 0 && preamble.some((l) => regex.test(l))) {
    const updatedPreamble = preamble.map((l) =>
      regex.test(l) ? l.replace(regex, kqlClause) : l
    );
    return [...updatedPreamble, ...mainLines].join("\n");
  }

  const matchIdx = mainLines.findIndex((l) => regex.test(l));
  if (matchIdx !== -1) {
    mainLines[matchIdx] = mainLines[matchIdx].replace(regex, kqlClause);
    return [...preamble, ...mainLines].join("\n");
  }

  // For `let` preamble queries (e.g. AFD Anomaly Allowed), insert TimeGenerated right after `| where Category ...`
  if (preamble.length > 0 && preamble.some((l) => /^\s*\|\s*where\s+Category\b/i.test(l))) {
    const updatedPreamble: string[] = [];
    for (const l of preamble) {
      updatedPreamble.push(l);
      if (/^\s*\|\s*where\s+Category\b/i.test(l)) {
        const indent = l.match(/^(\s*)/)?.[1] ?? "";
        updatedPreamble.push(`${indent}${kqlClause}`);
      }
    }
    return [...updatedPreamble, ...mainLines].join("\n");
  }

  let terminalIdx = -1;
  for (let i = 0; i < mainLines.length; i++) {
    if (/^\s*\|\s*(project|summarize|order\s+by|sort\s+by|take|limit|render|top)\b/i.test(mainLines[i])) {
      terminalIdx = i;
      break;
    }
  }
  if (terminalIdx !== -1) {
    mainLines.splice(terminalIdx, 0, kqlClause);
    return [...preamble, ...mainLines].join("\n");
  }

  if (mainLines.length > 0 && mainLines[0].trim() && !mainLines[0].trim().startsWith("|")) {
    mainLines.splice(1, 0, kqlClause);
    return [...preamble, ...mainLines].join("\n");
  }

  mainLines.push(kqlClause);
  return [...preamble, ...mainLines].join("\n");
}

/**
 * Generates a concise 3-4 line human-readable comment brief explaining what the current
 * preset/query is filtering on and what the result output will show.
 */
export function buildQueryBriefLines(query: string, activePreset?: PresetQuery | null): string[] {
  const raw = (query || "").trim();
  const activeLines = raw
    .split("\n")
    .map((line) => {
      const idx = line.indexOf("//");
      return (idx >= 0 ? line.slice(0, idx) : line).trim();
    })
    .filter(Boolean);

  const lines: string[] = [];

  // 1. Source / Preset description
  if (activePreset && activePreset.id !== "custom") {
    lines.push(`// What it shows: ${activePreset.name} — ${activePreset.description}`);
  } else {
    const firstNonLet = activeLines.find((l) => !/^let\s+/i.test(l) && !l.startsWith("|") && !l.startsWith("set "));
    const tableName = firstNonLet ? firstNonLet.split(/\s+/)[0] : "Log Analytics";
    lines.push(`// What it shows: Custom query results from ${tableName}`);
  }

  // 2. Dynamic summary of active `| where` filters
  const whereClauses: string[] = [];
  for (const l of activeLines) {
    const m = l.match(/^\|\s*where\s+(.+?);?$/i);
    if (m && m[1]) {
      let expr = m[1].trim();
      const agoMatch = expr.match(/^(?:TimeGenerated|timestamp)\s*>=?\s*ago\(([^)]+)\)$/i);
      if (agoMatch) {
        expr = `Time: last ${agoMatch[1]}`;
      }
      whereClauses.push(expr);
    }
  }
  if (whereClauses.length > 0) {
    const shown = whereClauses.slice(0, 4).join("  |  ");
    const extra = whereClauses.length > 4 ? `  (+${whereClauses.length - 4} more)` : "";
    lines.push(`// Applied filters: ${shown}${extra}`);
  } else {
    lines.push("// Applied filters: None (all records in selected timespan)");
  }

  // 3. Join / Parsing context (optional 3rd line when applicable)
  const fullActive = activeLines.join("\n");
  if (/\|\s*join\b/i.test(fullActive)) {
    lines.push("// Correlation: Joins multiple log streams together to enrich each row.");
  } else if (/\|\s*union\b/i.test(fullActive)) {
    lines.push("// Correlation: Combines rows across multiple log sources.");
  } else if (/\|\s*extend\b/i.test(fullActive)) {
    lines.push("// Parsing: Extracts and computes additional fields from raw log entries.");
  }

  // 4. Expected output shape (summary vs projected columns vs full rows)
  const lastLetIdx = findLastLetIndex(activeLines);
  const mainBody = (lastLetIdx >= 0 ? activeLines.slice(lastLetIdx + 1) : activeLines).join("\n");
  const hasOrder = /\|\s*(order|sort)\s+by\b/i.test(mainBody);
  const summarizeMatch = mainBody.match(/\|\s*summarize\s+([^|\n]+)/i);

  if (summarizeMatch && summarizeMatch[1]) {
    lines.push(`// Result output: Aggregated summary (${summarizeMatch[1].trim()})${hasOrder ? ", ordered" : ""}.`);
  } else {
    const projMatches = [...mainBody.matchAll(/\|\s*project\s+([^|]+)/gi)];
    if (projMatches.length > 0) {
      const lastProj = (projMatches[projMatches.length - 1]?.[1] ?? "").trim();
      const colNames = lastProj
        .split(",")
        .map((c) => c.trim().split("=")[0].trim())
        .filter(Boolean);
      const preview = colNames.slice(0, 6).join(", ");
      const more = colNames.length > 6 ? `, +${colNames.length - 6} more` : "";
      lines.push(`// Result output: ${colNames.length} columns (${preview}${more})${hasOrder ? ", sorted" : ""}.`);
    } else {
      lines.push(`// Result output: Matching log rows with all returned columns${hasOrder ? ", sorted" : ""}.`);
    }
  }

  return lines;
}
