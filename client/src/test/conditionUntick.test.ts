import { describe, expect, it } from "vitest";
import { updateQueryConditionOption, clearAllPresetOptionsInQuery } from "../utils/kqlUtils";
import { buildOptionClause } from "../utils/filterUtils";
import { PRESETS } from "../constants/presets";

describe("updateQueryConditionOption un-tick behavior", () => {
  const afdAccess = PRESETS.find((p) => p.id === "afd-access")!;
  const requestUriOpt = afdAccess.options.find((o) => o.label === "requestUri_s")!;
  const httpStatusOpt = afdAccess.options.find((o) => o.label === "httpStatusDetails_s")!;
  const socketIpOpt = afdAccess.options.find((o) => o.label === "socketIp_s")!;

  const afdFirewall = PRESETS.find((p) => p.id === "afd-firewall")!;
  const actionOpt = afdFirewall.options.find((o) => o.label === "action_s")!;

  it("removes condition when un-ticked with a custom value", () => {
    const baseQuery = `AzureDiagnostics
| where Category contains "FrontDoorAccessLog"
| project TimeGenerated, Resource, hostName_s, requestUri_s`;

    // 1. User adds condition with value "ergd"
    const queryWithFilter = updateQueryConditionOption(
      baseQuery,
      requestUriOpt,
      true,
      "contains",
      "ergd"
    );
    expect(queryWithFilter).toContain('| where requestUri_s contains "ergd"');

    // 2. User un-ticks condition
    const queryAfterUntick = updateQueryConditionOption(
      queryWithFilter,
      requestUriOpt,
      false,
      "contains",
      "ergd"
    );
    expect(queryAfterUntick).not.toContain("requestUri_s contains");
    expect(queryAfterUntick).not.toContain("ergd");
    expect(queryAfterUntick).toContain("requestUri_s"); // still in project line
  });

  it("removes condition when un-ticked with an empty value", () => {
    const baseQuery = `AzureDiagnostics
| where Category contains "FrontDoorAccessLog"
| project TimeGenerated, Resource, hostName_s, requestUri_s`;

    // 1. User checks httpStatusDetails_s without entering value
    const queryWithEmptyFilter = updateQueryConditionOption(
      baseQuery,
      httpStatusOpt,
      true,
      "==",
      ""
    );
    expect(queryWithEmptyFilter).toContain('| where httpStatusDetails_s == ""');

    // 2. User un-ticks condition
    const queryAfterUntick = updateQueryConditionOption(
      queryWithEmptyFilter,
      httpStatusOpt,
      false,
      "==",
      ""
    );
    expect(queryAfterUntick).not.toContain("where httpStatusDetails_s");
  });

  it("removes condition when query ends with a semicolon or has trailing semicolon", () => {
    const queryWithSemicolon = `AzureDiagnostics
| where Category contains "FrontDoorAccessLog"
| where requestUri_s contains "ergd"
| project TimeGenerated, Resource, hostName_s, requestUri_s;`;

    const queryAfterUntick = updateQueryConditionOption(
      queryWithSemicolon,
      requestUriOpt,
      false,
      "contains",
      "ergd"
    );
    expect(queryAfterUntick).not.toContain("requestUri_s contains");
    expect(queryAfterUntick).not.toContain("ergd");
  });

  it("removes condition when query has empty value like socketIp_s == ''", () => {
    const queryWithEmpty = `AzureDiagnostics
| where Category contains "FrontDoorAccessLog"
| where socketIp_s == ""
| project TimeGenerated, Resource, hostName_s, socketIp_s;`;

    const queryAfterUntick = updateQueryConditionOption(
      queryWithEmpty,
      socketIpOpt,
      false,
      "==",
      ""
    );
    expect(queryAfterUntick).not.toContain("where socketIp_s");
    expect(queryAfterUntick).toContain("socketIp_s;"); // still in project line
  });

  it("removes condition inside let preamble statements (e.g. action_s in wafBlocks)", () => {
    const wafQuery = `let wafBlocks = AzureDiagnostics
    | where Category =~ "FrontDoorWebApplicationFirewallLog"
    | where action_s =~ "Block"
    | project TimeGenerated, Resource, host_s, action_s;
let accessLogs = AzureDiagnostics
    | where Category =~ "FrontDoorAccessLog";
wafBlocks
| join kind=leftouter accessLogs on trackingReference_s`;

    const queryAfterUntick = updateQueryConditionOption(
      wafQuery,
      actionOpt,
      false,
      "=~",
      "Block"
    );
    expect(queryAfterUntick).not.toContain("where action_s");
    expect(queryAfterUntick).toContain("let wafBlocks");
    expect(queryAfterUntick).toContain("let accessLogs");
    expect(queryAfterUntick).toContain("host_s, action_s;"); // still in project line
  });

  it("clearAllPresetOptionsInQuery removes all option conditions from query", () => {
    const queryWithMultiple = `AzureDiagnostics
| where Category contains "FrontDoorAccessLog"
| where requestUri_s contains "ergd"
| where socketIp_s == ""
| where httpStatusDetails_s == "200"
| project TimeGenerated, Resource, hostName_s, requestUri_s;`;

    const clearedQuery = clearAllPresetOptionsInQuery(
      queryWithMultiple,
      afdAccess,
      { requestUri_s: "contains", socketIp_s: "==", httpStatusDetails_s: "==" },
      { requestUri_s: "ergd", socketIp_s: "", httpStatusDetails_s: "200" }
    );

    expect(clearedQuery).not.toContain("where requestUri_s");
    expect(clearedQuery).not.toContain("where socketIp_s");
    expect(clearedQuery).not.toContain("where httpStatusDetails_s");
    expect(clearedQuery).toContain('Category contains "FrontDoorAccessLog"');
    expect(clearedQuery).toContain("project TimeGenerated, Resource, hostName_s, requestUri_s;");
  });

  it("formats comma-separated multi-values in Filter Conditions into valid KQL", () => {
    const clientIpOpt = afdFirewall.options.find((o) => o.label === "Client_IP")!;
    const uriOpt = afdFirewall.options.find((o) => o.label === "requestUri_s")!;

    expect(buildOptionClause(clientIpOpt, "==", "134.3.4.5,10.20.20.1")).toBe(
      '| where Client_IP in ("134.3.4.5", "10.20.20.1")'
    );
    expect(buildOptionClause(clientIpOpt, "!=", "134.3.4.5, 10.20.20.1")).toBe(
      '| where Client_IP !in ("134.3.4.5", "10.20.20.1")'
    );
    expect(buildOptionClause(clientIpOpt, "in", "134.3.4.5,10.20.20.1")).toBe(
      '| where Client_IP in ("134.3.4.5", "10.20.20.1")'
    );
    expect(buildOptionClause(uriOpt, "contains", "/api/v1, /health")).toBe(
      '| where requestUri_s contains "/api/v1" or requestUri_s contains "/health"'
    );
    expect(buildOptionClause(uriOpt, "!contains", "/api/v1, /health")).toBe(
      '| where requestUri_s !contains "/api/v1" and requestUri_s !contains "/health"'
    );
  });
});
