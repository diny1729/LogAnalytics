import { describe, it, expect } from "vitest";
import { computeDynamicFilterValues } from "../utils/filterUtils";

describe("computeDynamicFilterValues cascading logic", () => {
  const dynamicFilters = [
    { label: "AFD Resource Name", field: "Resource" },
    { label: "DNS Name (host_s)", field: "host_s" },
    { label: "Action (action_s)", field: "action_s" }
  ];

  const rows = [
    { Resource: "afd-prod", host_s: "prod.contoso.com", action_s: "Block" },
    { Resource: "afd-prod", host_s: "prod.contoso.com", action_s: "Allow" },
    { Resource: "afd-prod", host_s: "api.contoso.com", action_s: "Block" },
    { Resource: "afd-dev", host_s: "dev.contoso.com", action_s: "Block" },
    { Resource: "afd-qa", host_s: "qa.contoso.com", action_s: "Redirect" }
  ];

  it("shows all DNS names when no AFD is selected", () => {
    const selected = {};
    const computed = computeDynamicFilterValues(dynamicFilters, rows, selected);

    expect(computed.Resource).toEqual(["afd-dev", "afd-prod", "afd-qa"]);
    expect(computed.host_s).toEqual(["api.contoso.com", "dev.contoso.com", "prod.contoso.com", "qa.contoso.com"]);
    expect(computed.action_s).toEqual(["Allow", "Block", "Redirect"]);
  });

  it("shows ONLY DNS names specific to afd-prod when afd-prod is selected", () => {
    const selected = { Resource: ["afd-prod"] };
    const computed = computeDynamicFilterValues(dynamicFilters, rows, selected);

    // Parent AFD dropdown still allows switching to any AFD
    expect(computed.Resource).toEqual(["afd-dev", "afd-prod", "afd-qa"]);
    // DNS names are restricted specifically to afd-prod!
    expect(computed.host_s).toEqual(["api.contoso.com", "prod.contoso.com"]);
    expect(computed.host_s).not.toContain("dev.contoso.com");
    expect(computed.host_s).not.toContain("qa.contoso.com");
    // Action is restricted to afd-prod
    expect(computed.action_s).toEqual(["Allow", "Block"]);
  });

  it("shows ONLY DNS names specific to afd-dev when afd-dev is selected", () => {
    const selected = { Resource: ["afd-dev"] };
    const computed = computeDynamicFilterValues(dynamicFilters, rows, selected);

    expect(computed.host_s).toEqual(["dev.contoso.com"]);
    expect(computed.action_s).toEqual(["Block"]);
  });

  it("shows DNS names for both afd-dev and afd-qa when both are selected", () => {
    const selected = { Resource: ["afd-dev", "afd-qa"] };
    const computed = computeDynamicFilterValues(dynamicFilters, rows, selected);

    expect(computed.host_s).toEqual(["dev.contoso.com", "qa.contoso.com"]);
    expect(computed.host_s).not.toContain("prod.contoso.com");
  });

  it("filters actions by both AFD and DNS Name when both are selected", () => {
    const selected = {
      Resource: ["afd-prod"],
      host_s: ["api.contoso.com"]
    };
    const computed = computeDynamicFilterValues(dynamicFilters, rows, selected);

    // Parent AFD dropdown stays open so user can switch AFD
    expect(computed.Resource).toEqual(["afd-dev", "afd-prod", "afd-qa"]);
    // Action only has "Block" for api.contoso.com
    expect(computed.action_s).toEqual(["Block"]);
  });

  it("filters parent AFD when DNS Name is selected first without an AFD selection", () => {
    const selected = {
      host_s: ["qa.contoso.com"]
    };
    const computed = computeDynamicFilterValues(dynamicFilters, rows, selected);

    // Since user selected qa.contoso.com and hasn't picked an AFD yet, AFD is narrowed to afd-qa
    expect(computed.Resource).toEqual(["afd-qa"]);
  });
});
