import { describe, expect, it } from "vitest";
import { BASE_KQL_SUGGESTIONS } from "../constants/kql";
import { validateKql } from "../utils/kqlUtils";
import { getRelatedColumns } from "../utils/filterUtils";

describe("KQL Suggestions spacing", () => {
  it("does not have extra whitespace inside set parentheses in BASE_KQL_SUGGESTIONS", () => {
    const inSuggestion = BASE_KQL_SUGGESTIONS.find((s) => s.label.startsWith("in ("));
    expect(inSuggestion).toBeDefined();
    expect(inSuggestion?.label).toBe("in (502, 403, 404, 504)");
    expect(inSuggestion?.label).not.toContain("( ");
    expect(inSuggestion?.label).not.toContain(" )");

    const notInSuggestion = BASE_KQL_SUGGESTIONS.find((s) => s.label.startsWith("!in ("));
    expect(notInSuggestion).toBeDefined();
    expect(notInSuggestion?.label).toBe("!in (502, 403, 404, 504)");
    expect(notInSuggestion?.label).not.toContain("( ");
    expect(notInSuggestion?.label).not.toContain(" )");

    const hasSuggestion = BASE_KQL_SUGGESTIONS.find((s) => s.label.startsWith("has ("));
    expect(hasSuggestion).toBeDefined();
    expect(hasSuggestion?.label).toBe("has ('400', '500')");
    expect(hasSuggestion?.label).not.toContain("( ");
    expect(hasSuggestion?.label).not.toContain(" )");
  });

  // Verify suggestion insertion formatting logic matching KqlCodeEditor.tsx
  function simulateInsert(
    query: string,
    prefixStart: number,
    cursorPos: number,
    suggestion: { label: string; type?: string }
  ): string {
    const insertion = suggestion.label;
    const rawBefore = query.slice(0, prefixStart);
    const rawAfter = query.slice(cursorPos);

    const before = rawBefore.replace(/([^\s])[ \t]{2,}$/, "$1 ");
    const needsSpaceBefore = before.length > 0 && !/[ \t\r\n]$/.test(before) && !/[|(\[]$/.test(before);

    const isCompleteValue =
      suggestion.type === "function" ||
      suggestion.type === "keyword" ||
      insertion.endsWith(")") ||
      insertion.endsWith('"') ||
      insertion.endsWith("'") ||
      /^(true|false|null)$/i.test(insertion);

    const startsWithNewline = /^\r?\n/.test(rawAfter);
    const startsWithHorizontalSpace = /^[ \t]/.test(rawAfter);

    let spaceAfter = "";
    let cleanAfter = rawAfter;

    if (startsWithNewline) {
      spaceAfter = isCompleteValue ? "" : " ";
      cleanAfter = rawAfter;
    } else if (startsWithHorizontalSpace) {
      spaceAfter = "";
      cleanAfter = rawAfter.replace(/^[ \t]+/, " ");
    } else {
      if (rawAfter.length === 0) {
        spaceAfter = isCompleteValue ? "" : " ";
      } else {
        spaceAfter = isCompleteValue ? "" : " ";
      }
    }

    const spaceBefore = needsSpaceBefore ? " " : "";
    return before + spaceBefore + insertion + spaceAfter + cleanAfter;
  }

  it("never pulls the below line up when entering where condition (preserves newlines)", () => {
    const query = `AzureDiagnostics
| where Category contains "FrontDoorAccessLog"
| 
| project TimeGenerated, Resource, hostName_s`;

    // Cursor is after "| " on line 3
    const prefixStart = `AzureDiagnostics\n| where Category contains "FrontDoorAccessLog"\n| `.length;
    const cursorPos = prefixStart;

    const result = simulateInsert(query, prefixStart, cursorPos, {
      label: "where",
      type: "command"
    });

    // Line below (| project ...) MUST stay on its own line!
    expect(result).toBe(`AzureDiagnostics
| where Category contains "FrontDoorAccessLog"
| where 
| project TimeGenerated, Resource, hostName_s`);

    expect(result).not.toContain("| where | project");
  });

  it("does not add trailing extra space when selecting ago(24h)", () => {
    const query = "| where TimeGenerated > ";
    const result = simulateInsert(query, query.length, query.length, {
      label: "ago(24h)",
      type: "function"
    });
    expect(result).toBe("| where TimeGenerated > ago(24h)");
    expect(result.endsWith(" ")).toBe(false);
  });

  it("does not add trailing extra space when selecting true/false", () => {
    const query = "| where IsActive == ";
    const result = simulateInsert(query, query.length, query.length, {
      label: "true",
      type: "keyword"
    });
    expect(result).toBe("| where IsActive == true");
    expect(result.endsWith(" ")).toBe(false);
  });

  it("does not add trailing extra space when selecting between (400 .. 599)", () => {
    const query = "| where httpStatusDetails_s ";
    const result = simulateInsert(query, query.length, query.length, {
      label: "between (400 .. 599)",
      type: "operator"
    });
    expect(result).toBe("| where httpStatusDetails_s between (400 .. 599)");
    expect(result.endsWith(" ")).toBe(false);
  });

  it("adds exactly single space after binary operators without duplicate spacing", () => {
    const query = "| where TimeGenerated ";
    const result = simulateInsert(query, query.length, query.length, {
      label: "==",
      type: "operator"
    });
    expect(result).toBe("| where TimeGenerated == ");
  });

  it("does not duplicate spaces if whitespace already exists after cursor", () => {
    const query = "| where TimeGenerated >   | project TimeGenerated";
    const prefixStart = "| where TimeGenerated > ".length;
    const cursorPos = prefixStart;
    const result = simulateInsert(query, prefixStart, cursorPos, {
      label: "ago(1h)",
      type: "function"
    });
    expect(result).toBe("| where TimeGenerated > ago(1h) | project TimeGenerated");
  });

  it("accepts project-away without syntax errors and keeps all joined columns visible", () => {
    const query = `let wafEvents = AzureDiagnostics
| where Category == "FrontDoorWebApplicationFirewallLog"
| where action_s contains "Anomaly"
| project WAF_Time=TimeGenerated, JoinKey=tolower(trackingReference_s), Client_Ip=clientIP_s, host_s, requestUri_s, action_s, ruleName_s, details_msg_s;
let afdAccess = AzureDiagnostics
| where Category == "FrontDoorAccessLog"
| project Access_Time=TimeGenerated, JoinKey=tolower(trackingReference_s), httpStatusDetails_s, httpMethod_s, clientCountry_s, userAgent_s;
wafEvents
| join kind=leftouter afdAccess on JoinKey
| project-away JoinKey, JoinKey1
| order by WAF_Time desc`;

    expect(validateKql(query)).toEqual([]);

    const returnedCols = [
      "WAF_Time",
      "Client_Ip",
      "host_s",
      "requestUri_s",
      "action_s",
      "ruleName_s",
      "details_msg_s",
      "Access_Time",
      "httpStatusDetails_s",
      "httpMethod_s",
      "clientCountry_s",
      "userAgent_s"
    ];
    expect(getRelatedColumns(query, returnedCols)).toEqual(returnedCols);
  });
});
