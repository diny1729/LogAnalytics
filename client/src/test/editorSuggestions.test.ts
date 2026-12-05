import { describe, expect, it } from "vitest";
import { BASE_KQL_SUGGESTIONS } from "../constants/kql";
import { validateKql, buildQueryBriefLines, updateQueryTimespan, updateQueryDynamicFilter, updateQueryConditionOption } from "../utils/kqlUtils";
import { PRESETS } from "../constants/presets";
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

  it("builds a 3-4 line dynamic human-readable KQL comment brief for presets and filters", () => {
    const afdPreset = PRESETS.find((p) => p.id === "afd-access")!;
    const query = `AzureDiagnostics
| where Category contains "FrontDoorAccessLog"
| where TimeGenerated > ago(24h)
| where Resource == "my-afd-01"
| project TimeGenerated, Resource, hostName_s, httpStatusDetails_s`;

    const brief = buildQueryBriefLines(query, afdPreset);
    expect(brief.length).toBeGreaterThanOrEqual(3);
    expect(brief.length).toBeLessThanOrEqual(4);
    expect(brief[0]).toContain("// What it shows: AFD Access Log");
    expect(brief[1]).toContain("Time: last 24h");
    expect(brief[1]).toContain('Resource == "my-afd-01"');
    expect(brief[2]).toContain("// Result output: 4 columns (TimeGenerated, Resource, hostName_s, httpStatusDetails_s)");
  });

  it("inserts and updates TimeGenerated right after Category filters in AFD Anomaly Allowed let blocks", () => {
    const anomalyPreset = PRESETS.find((p) => p.id === "anamoly-allowed")!;
    const with7d = updateQueryTimespan(anomalyPreset.baseQuery, "P7D", "", "");
    expect(with7d).toContain('| where Category == "FrontDoorWebApplicationFirewallLog"\n| where TimeGenerated > ago(7d)');
    expect(with7d).toContain('| where Category == "FrontDoorAccessLog"\n| where TimeGenerated > ago(7d)');
    expect(with7d).not.toMatch(/join kind=leftouter afdAccess on JoinKey\s*\|\s*where TimeGenerated/i);

    const updatedTo2h = updateQueryTimespan(with7d, "PT2H", "", "");
    expect(updatedTo2h).toContain('| where Category == "FrontDoorWebApplicationFirewallLog"\n| where TimeGenerated > ago(2h)');
    expect(updatedTo2h).toContain('| where Category == "FrontDoorAccessLog"\n| where TimeGenerated > ago(2h)');
    expect(updatedTo2h).not.toContain("ago(7d)");
  });

  it("applies dynamic and condition filters once after Resource or Category in AFD Firewall Log and AFD Anomaly Allowed", () => {
    const afdFw = PRESETS.find((p) => p.id === "afd-firewall")!;
    const fwRes = afdFw.dynamicFilters!.find((f) => f.field === "Resource")!;
    const fwHost = afdFw.dynamicFilters!.find((f) => f.field === "host_s")!;
    const fwRuleOpt = afdFw.options.find((o) => o.label === "ruleName_s")!;
    const fwCountryOpt = afdFw.options.find((o) => o.label === "Country")!;

    let fwQuery = updateQueryDynamicFilter(afdFw.baseQuery, "Resource", fwRes, [], ["my-afd"]);
    expect(fwQuery).toMatch(/\|\s*where Category =~ "FrontDoorWebApplicationFirewallLog"\s*\|\s*where Resource == "my-afd"/);
    expect(fwQuery.match(/where Resource == "my-afd"/g)?.length).toBe(1);

    fwQuery = updateQueryDynamicFilter(fwQuery, "host_s", fwHost, [], ["api.example.com"]);
    expect(fwQuery).toMatch(/\|\s*where Resource == "my-afd"\s*\|\s*where host_s == "api\.example\.com"/);
    expect(fwQuery.match(/where host_s == "api\.example\.com"/g)?.length).toBe(1);

    fwQuery = updateQueryConditionOption(fwQuery, fwRuleOpt, true, "==", "DefaultRuleSet");
    expect(fwQuery).toMatch(/\|\s*where Resource == "my-afd"\s*\|\s*where ruleName_s == "DefaultRuleSet"/);
    expect(fwQuery.match(/where ruleName_s == "DefaultRuleSet"/g)?.length).toBe(1);

    // Joined/aliased columns stay in main pipeline after join
    fwQuery = updateQueryConditionOption(fwQuery, fwCountryOpt, true, "==", "US");
    expect(fwQuery).toMatch(/join kind=leftouter accessLogs on trackingReference_s\s*\|\s*where Country == "US"/);

    const anomaly = PRESETS.find((p) => p.id === "anamoly-allowed")!;
    const anomRes = anomaly.dynamicFilters!.find((f) => f.field === "Resource")!;
    const anomHost = anomaly.dynamicFilters!.find((f) => f.field === "host_s")!;
    const anomUriOpt = anomaly.options.find((o) => o.label === "requestUri_s")!;

    let anomQuery = updateQueryDynamicFilter(anomaly.baseQuery, "host_s", anomHost, [], ["app.example.com"]);
    expect(anomQuery).toMatch(/\|\s*where Category == "FrontDoorWebApplicationFirewallLog"\s*\|\s*where host_s == "app\.example\.com"/);
    expect(anomQuery.match(/where host_s == "app\.example\.com"/g)?.length).toBe(1);

    anomQuery = updateQueryDynamicFilter(anomQuery, "Resource", anomRes, [], ["anom-afd"]);
    expect(anomQuery).toMatch(/\|\s*where Category == "FrontDoorWebApplicationFirewallLog"\s*\|\s*where Resource == "anom-afd"/);

    anomQuery = updateQueryConditionOption(anomQuery, anomUriOpt, true, "contains", "/login");
    expect(anomQuery).toMatch(/\|\s*where Resource == "anom-afd"\s*\|\s*where requestUri_s contains "\/login"/);
    expect(anomQuery.match(/where requestUri_s contains "\/login"/g)?.length).toBe(1);
  });
});
