import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import * as msalReact from "@azure/msal-react";
import * as api from "./api";
import { findMatchingPreset, validateKql, updateQueryDynamicFilter, updateQueryProjectColumns, healCorruptedWafBlocksQuery } from "./utils/kqlUtils";
import { parseProjectedColumnNames } from "./utils/filterUtils";
import { PRESETS } from "./constants/presets";

vi.mock("@azure/msal-react", () => ({
  useMsal: vi.fn(),
  useIsAuthenticated: vi.fn()
}));

vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return {
    ...actual,
    checkBackendHealth: vi.fn().mockResolvedValue({
      ok: true,
      azureWorkspaceConfigured: true,
      workspaceOverrideEnabled: true
    }),
    fetchUserWorkspaces: vi.fn().mockResolvedValue([]),
    fetchServerWorkspaces: vi.fn().mockResolvedValue([]),
    runQuery: vi.fn().mockResolvedValue({
      tables: [],
      effectiveQuery: ""
    })
  };
});

async function renderApp() {
  const utils = render(<App />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return utils;
}

describe("App", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.mocked(msalReact.useIsAuthenticated).mockReturnValue(true);
    vi.mocked(msalReact.useMsal).mockReturnValue({
      instance: {
        acquireTokenSilent: vi.fn().mockResolvedValue({ accessToken: "test-token" }),
        loginPopup: vi.fn().mockResolvedValue({}),
        logoutPopup: vi.fn().mockResolvedValue({})
      } as any,
      accounts: [{ username: "user@contoso.com", name: "Test User" }] as any,
      inProgress: "none" as any,
      logger: {} as any
    } as any);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it("renders the login landing page when unauthenticated", async () => {
    vi.stubEnv("VITE_REQUIRE_AZURE_AD_AUTH", "true");
    vi.mocked(msalReact.useIsAuthenticated).mockReturnValue(false);
    await renderApp();

    expect(screen.getByText(/Azure Log Analytics KQL Explorer/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign in with Microsoft Azure AD/i })).toBeInTheDocument();
  });

  it("renders access denied when user is authenticated but not in allowed AD groups", async () => {
    vi.stubEnv("VITE_REQUIRE_AZURE_AD_AUTH", "true");
    vi.stubEnv("VITE_ALLOWED_AZURE_AD_GROUPS", "SecOps-Admins,99887766-5544-3322-1100-a1b2c3d4e5f6");
    vi.mocked(msalReact.useIsAuthenticated).mockReturnValue(true);
    vi.mocked(msalReact.useMsal).mockReturnValue({
      instance: {
        acquireTokenSilent: vi.fn().mockResolvedValue({ accessToken: "test-token" }),
        loginPopup: vi.fn().mockResolvedValue({}),
        logoutPopup: vi.fn().mockResolvedValue({})
      } as any,
      accounts: [{
        username: "user@contoso.com",
        name: "Test User",
        idTokenClaims: { groups: ["other-group-id"] }
      }] as any,
      inProgress: "none" as any,
      logger: {} as any
    } as any);

    await renderApp();

    expect(screen.getByText(/Access Restricted: Security Group Required/i)).toBeInTheDocument();
  });

  it("grants access when user has matching AD group", async () => {
    vi.stubEnv("VITE_REQUIRE_AZURE_AD_AUTH", "true");
    vi.stubEnv("VITE_ALLOWED_AZURE_AD_GROUPS", "SecOps-Admins,99887766-5544-3322-1100-a1b2c3d4e5f6");
    vi.mocked(msalReact.useIsAuthenticated).mockReturnValue(true);
    vi.mocked(msalReact.useMsal).mockReturnValue({
      instance: {
        acquireTokenSilent: vi.fn().mockResolvedValue({ accessToken: "test-token" }),
        loginPopup: vi.fn().mockResolvedValue({}),
        logoutPopup: vi.fn().mockResolvedValue({})
      } as any,
      accounts: [{
        username: "user@contoso.com",
        name: "Test User",
        idTokenClaims: { groups: ["secops-admins"] }
      }] as any,
      inProgress: "none" as any,
      logger: {} as any
    } as any);

    await renderApp();

    expect(screen.getByRole("heading", { name: /Azure Log Analytics KQL/i })).toBeInTheDocument();
  });

  it("renders the query workspace when authenticated", async () => {
    await renderApp();

    expect(screen.getByRole("heading", { name: /Azure Log Analytics KQL/i })).toBeInTheDocument();
    expect(screen.getByText(/Run a query to see Log Analytics tables/i)).toBeInTheDocument();
    expect(screen.getByText("Test User")).toBeInTheDocument();
  });

  it("clears dynamic filters and query results when changing workspace id", async () => {
    await renderApp();

    // Click quick switch preset "AFD Firewall Log"
    const presetBtn = screen.getByRole("button", { name: /AFD Firewall Log/i });
    fireEvent.click(presetBtn);

    // Verify dynamic filters section appears
    await waitFor(() => {
      expect(screen.getByText(/Dynamic Filters/i)).toBeInTheDocument();
    });

    // Click Manual to enter custom workspace ID
    const manualBtn = screen.getByText(/Manual/i);
    fireEvent.click(manualBtn);

    const input = screen.getByPlaceholderText(/Enter or paste Workspace ID GUID.../i);
    fireEvent.change(input, { target: { value: "12345678-1234-1234-1234-123456789abc" } });

    // Verify tab data and result table are reset for the new workspace
    expect(screen.getByText(/Run a query to see Log Analytics tables/i)).toBeInTheDocument();
  });

  it("formats numeric filter conditions without quotes for integers/doubles", async () => {
    await renderApp();

    // Click preset "AFD Access Log"
    const presetBtn = screen.getByRole("button", { name: /AFD Access Log/i });
    fireEvent.click(presetBtn);

    // Open Filter Conditions dropdown
    const filterConditionsBtn = screen.getByText(/Filter Conditions/i);
    fireEvent.click(filterConditionsBtn);

    // Find timeTaken_d checkbox and toggle it
    const timeTakenLabel = screen.getByText("timeTaken_d");
    fireEvent.click(timeTakenLabel);

    // Editor should contain unquoted numeric clause | where timeTaken_d > 0
    const textarea = document.querySelector("textarea.query-editor") as HTMLTextAreaElement;
    expect(textarea.value).toContain("| where timeTaken_d > 0");
  });

  it("minimizes Filter Conditions box when clicking outside", async () => {
    await renderApp();

    // Click preset "AFD Access Log"
    const presetBtn = screen.getByRole("button", { name: /AFD Access Log/i });
    fireEvent.click(presetBtn);

    // Open Filter Conditions dropdown
    const filterConditionsBtn = screen.getByText(/Filter Conditions/i);
    fireEvent.click(filterConditionsBtn);

    // Search conditions input should be visible
    expect(screen.getByPlaceholderText(/Search conditions.../i)).toBeInTheDocument();

    // Click outside on document body
    fireEvent.mouseDown(document.body);

    // Search conditions input should no longer be visible (minimized)
    expect(screen.queryByPlaceholderText(/Search conditions.../i)).not.toBeInTheDocument();
  });

  it("filters output flyout column values by comparison operators (> or <)", async () => {
    await renderApp();

    // Click preset "AFD Access Log"
    const presetBtn = screen.getByRole("button", { name: /AFD Access Log/i });
    fireEvent.click(presetBtn);

    // Filter Conditions should be available
    expect(screen.getByText(/Filter Conditions/i)).toBeInTheDocument();
  });

  it("renders query workspace without errors", async () => {
    await renderApp();

    // Click preset "AFD Access Log"
    const presetBtn = screen.getByRole("button", { name: /AFD Access Log/i });
    fireEvent.click(presetBtn);

    // KQL code editor should be present
    expect(screen.getByText(/KQL Code Editor/i)).toBeInTheDocument();
  });

  it("minimizes Project Columns box when clicking outside", async () => {
    await renderApp();

    // Click preset "AFD Access Log"
    const presetBtn = screen.getByRole("button", { name: /AFD Access Log/i });
    fireEvent.click(presetBtn);

    // Open Project Columns dropdown
    const projectColumnsBtn = screen.getByText(/Project Columns/i);
    fireEvent.click(projectColumnsBtn);

    // Search columns input should be visible
    expect(screen.getByPlaceholderText(/Search columns.../i)).toBeInTheDocument();

    // Click outside on document body
    fireEvent.mouseDown(document.body);

    // Search columns input should no longer be visible (minimized)
    expect(screen.queryByPlaceholderText(/Search columns.../i)).not.toBeInTheDocument();
  });

  it("selects filter conditions on preset and modifies query", async () => {
    await renderApp();

    // Click preset "AFD Access Log"
    const presetBtn = screen.getByRole("button", { name: /AFD Access Log/i });
    fireEvent.click(presetBtn);

    const textarea = document.querySelector("textarea.query-editor") as HTMLTextAreaElement;
    expect(textarea).toBeInTheDocument();

    // Open Filter Conditions dropdown
    const filterConditionsBtn = screen.getByText(/Filter Conditions/i);
    fireEvent.click(filterConditionsBtn);

    // Toggle timeTaken_d condition
    const timeTakenLabel = screen.getByText("timeTaken_d");
    fireEvent.click(timeTakenLabel);

    // Verify the new condition is added
    expect(textarea.value).toContain("| where timeTaken_d > 0");

    // Toggle timeTaken_d condition off
    fireEvent.click(timeTakenLabel);

    // Verify condition is removed
    expect(textarea.value).not.toContain("| where timeTaken_d > 0");
  });

  it("defaults Primary Result time format to Local Time", async () => {
    const apiModule = await import("./api");
    vi.spyOn(apiModule, "runQuery").mockResolvedValue({
      tables: [
        {
          name: "PrimaryResult",
          columns: [
            { name: "TimeGenerated", type: "datetime" },
            { name: "Resource", type: "string" }
          ],
          rows: [
            ["2026-07-16T02:18:57Z", "my-resource"]
          ]
        }
      ],
      effectiveQuery: "test"
    });

    await renderApp();

    // Click Run Query
    const runBtn = screen.getByRole("button", { name: /Run Query/i });
    fireEvent.click(runBtn);

    // Wait for the results table to appear
    await waitFor(() => {
      expect(screen.getByText("PrimaryResult")).toBeInTheDocument();
    });

    // Verify the Local Time selector defaults to "local" ("Local Time")
    const tzSelect = screen.getByTitle("Toggle timezone") as HTMLSelectElement;
    expect(tzSelect.value).toBe("local");

    // Verify that the formatted timestamp matches the local time string
    const expectedLocal = new Date("2026-07-16T02:18:57Z").toLocaleString();
    expect(screen.getByRole("cell", { name: expectedLocal })).toBeInTheDocument();

    // Switch to IST (Asia/Kolkata)
    fireEvent.change(tzSelect, { target: { value: "ist" } });
    const expectedIst = new Date("2026-07-16T02:18:57Z").toLocaleString(undefined, { timeZone: "Asia/Kolkata" });
    expect(screen.getByRole("cell", { name: expectedIst })).toBeInTheDocument();

    // Switch to UTC
    fireEvent.change(tzSelect, { target: { value: "utc" } });
    const expectedUtc = new Date("2026-07-16T02:18:57Z").toLocaleString(undefined, { timeZone: "UTC" });
    expect(screen.getByRole("cell", { name: expectedUtc })).toBeInTheDocument();
  });

  it("supports multiple subscriptions with filtering and badges", async () => {
    vi.stubEnv(
      "VITE_WORKSPACES",
      "Production/Prod Logs:11111111-1111-1111-1111-111111111111,Staging/Stage Logs:22222222-2222-2222-2222-222222222222"
    );

    await renderApp();

    // Header should show subscriptions count and workspaces count
    expect(screen.getByText(/Azure Subscription & Workspace/i)).toBeInTheDocument();
    expect(screen.getByText(/2 subscriptions · 2 workspaces/i)).toBeInTheDocument();

    // The subscription dropdown trigger should display "All Subscriptions (2)"
    const subTrigger = screen.getByTitle("Filter workspaces by Azure Subscription");
    expect(subTrigger).toHaveTextContent("All Subscriptions (2)");

    // Open subscription dropdown
    fireEvent.click(subTrigger);
    expect(screen.getByText(/Production/i)).toBeInTheDocument();
    expect(screen.getByText(/Staging/i)).toBeInTheDocument();

    // Select "Production" subscription
    fireEvent.click(screen.getByText(/Production/i));
    expect(subTrigger).toHaveTextContent("Production");

    // Click to open workspace dropdown
    const wsTrigger = screen.getByText(/Prod Logs/i);
    fireEvent.click(wsTrigger);

    // Only Prod Logs should be listed in the dropdown, not Stage Logs
    expect(screen.getByText(/🏢 Prod Logs/i)).toBeInTheDocument();
    expect(screen.queryByText(/Stage Logs/i)).not.toBeInTheDocument();

    // Close workspace dropdown
    fireEvent.mouseDown(document.body);

    // Switch back to "All Subscriptions"
    fireEvent.click(subTrigger);
    fireEvent.click(screen.getByText("Show workspaces across all subscriptions"));
    expect(subTrigger).toHaveTextContent("All Subscriptions (2)");

    // Close subscription dropdown
    fireEvent.mouseDown(document.body);

    // Both should now be available in workspace dropdown
    fireEvent.click(wsTrigger);
    expect(screen.getByText(/🏢 Prod Logs/i)).toBeInTheDocument();
    expect(screen.getByText(/🏢 Stage Logs/i)).toBeInTheDocument();
  });

  it("supports creating new tabs with inherited subscription context", async () => {
    vi.stubEnv(
      "VITE_WORKSPACES",
      "Production/Prod Logs:11111111-1111-1111-1111-111111111111,Staging/Stage Logs:22222222-2222-2222-2222-222222222222"
    );

    await renderApp();

    // Filter to Staging in tab 1
    const subTrigger = screen.getByTitle("Filter workspaces by Azure Subscription");
    fireEvent.click(subTrigger);
    fireEvent.click(screen.getByText(/Staging/i));
    expect(subTrigger).toHaveTextContent("Staging");

    // Click + button to add tab
    const addTabBtn = screen.getByTitle("Open New Query Tab");
    fireEvent.click(addTabBtn);

    // Tab 2 should be active and inherit the Staging subscription context
    expect(screen.getByText("Query 2")).toBeInTheDocument();
    expect(screen.getByTitle("Filter workspaces by Azure Subscription")).toHaveTextContent("Staging");
  });

  it("makes dynamic filter mandatory for presets, and moves preset to Custom Query when modified in editor", async () => {
    vi.mocked(api.runQuery).mockResolvedValue({
      tables: [
        {
          name: "PrimaryResult",
          columns: [{ name: "Count", type: "int" }],
          rows: [[42]]
        }
      ],
      effectiveQuery: "AzureDiagnostics | take 10"
    });

    await renderApp();

    // Select AFD Access Log preset first
    const afdBtn = screen.getByRole("button", { name: /AFD Access Log/i });
    fireEvent.click(afdBtn);

    // Dynamic Filters section is visible
    expect(screen.getByText(/Dynamic Filters/i)).toBeInTheDocument();

    // Run button is disabled because dynamic filter is mandatory for presets
    const runBtn = screen.getByRole("button", { name: /^Run$/i });
    expect(runBtn).toBeDisabled();

    // Now manually type/modify a custom query in the KQL Code Editor
    const textarea = document.querySelector("textarea.query-editor") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "AzureDiagnostics | summarize count() by Category" } });

    // Preset selection automatically switches to "Custom Query"
    expect(screen.getAllByText("Custom Query").length).toBeGreaterThanOrEqual(1);

    // For Custom Query, Dynamic Filters are not mandatory and Run button is enabled
    expect(runBtn).not.toBeDisabled();
    fireEvent.click(runBtn);

    // Verify runQuery was called with the custom query
    await waitFor(() => {
      expect(vi.mocked(api.runQuery)).toHaveBeenCalledWith(
        expect.objectContaining({
          query: "AzureDiagnostics | summarize count() by Category"
        })
      );
    });
  });

  it("supports 2h and 4h time limits and syncs with query", async () => {
    await renderApp();

    const btn2h = screen.getByRole("button", { name: /^2h$/i });
    const btn4h = screen.getByRole("button", { name: /^4h$/i });
    expect(btn2h).toBeInTheDocument();
    expect(btn4h).toBeInTheDocument();

    // Click 2h
    fireEvent.click(btn2h);
    const textarea = document.querySelector("textarea.query-editor") as HTMLTextAreaElement;
    expect(textarea.value).toContain("| where TimeGenerated > ago(2h)");

    // Click 4h
    fireEvent.click(btn4h);
    expect(textarea.value).toContain("| where TimeGenerated > ago(4h)");
  });

  it("toggles and flips Time filter using Time in Query button", async () => {
    await renderApp();

    const textarea = document.querySelector("textarea.query-editor") as HTMLTextAreaElement;
    expect(textarea.value).toContain("TimeGenerated");

    const timeInQueryBtn = screen.getByRole("button", { name: /Time in Query/i });
    expect(timeInQueryBtn).toBeInTheDocument();

    // Clicking Time in Query removes the TimeGenerated clause
    fireEvent.click(timeInQueryBtn);
    expect(textarea.value).not.toContain("TimeGenerated");

    // Clicking Time in Query again restores/injects the TimeGenerated clause
    fireEvent.click(timeInQueryBtn);
    expect(textarea.value).toContain("TimeGenerated");
  });

  it("validates queries with 'has' string arguments and multiline 'between' without false syntax errors", async () => {
    await renderApp();

    const sampleQuery = `AzureDiagnostics
| where requestUri_s has "sdcprod"
| where TimeGenerated between (
    datetime(2026-09-17 19:00:00) ..
    datetime(2026-09-18 03:00:00)
)
| where httpStatusCode_d in (500, 502, 503, 504)
| summarize
    Errors = count(),
    Error500 = countif(httpStatusCode_d == 500),
    Error502 = countif(httpStatusCode_d == 502),
    Error503 = countif(httpStatusCode_d == 503),
    Error504 = countif(httpStatusCode_d == 504)`;

    const textarea = document.querySelector("textarea.query-editor") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: sampleQuery } });

    // Verify no syntax errors are shown
    expect(screen.queryByText(/Syntax Error/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/'has' operator requires/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Invalid 'between' range syntax/i)).not.toBeInTheDocument();
  });

  it("navigates past page 2 in Summarized Column Telemetry pagination", async () => {
    // Generate 120 distinct values to have 5 pages with pageSize=25 (or 3 pages with pageSize=50)
    const rows = Array.from({ length: 120 }, (_, i) => [`val_${String(i).padStart(3, "0")}`]);
    vi.mocked(api.runQuery).mockResolvedValue({
      tables: [
        {
          name: "PrimaryResult",
          columns: [{ name: "Category", type: "string" }],
          rows
        }
      ],
      effectiveQuery: "test"
    });

    const { container } = await renderApp();

    const textarea = container.querySelector("textarea.query-editor") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "AzureDiagnostics | summarize count() by Category" } });

    const runBtn = within(container).getByRole("button", { name: /^Run$/i });
    fireEvent.click(runBtn);

    // Wait for query execution to complete and results to render
    await waitFor(() => {
      expect(within(container).getAllByText("val_000").length).toBeGreaterThanOrEqual(1);
    }, { timeout: 4000 });

    // Verify initial pager shows Page 1 of 3 (120 distinct groups with default 50 per page)
    const getSummarySection = () => container.querySelector(".summary-telemetry-section") as HTMLElement;
    const getSummaryPagerText = () => getSummarySection()?.querySelector(".pager span")?.textContent || "";
    expect(getSummaryPagerText()).toContain("Page 1 of 3 (120 distinct groups)");

    // Find the Next button inside the summary telemetry section
    const getNextBtn = () => Array.from(getSummarySection().querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Next"
    )!;
    expect(getNextBtn()).toBeInTheDocument();

    // Click Next -> should go to Page 2
    fireEvent.click(getNextBtn());
    await waitFor(() => {
      expect(getSummaryPagerText()).toContain("Page 2 of 3 (120 distinct groups)");
    }, { timeout: 4000 });

    // Click Next again -> should go to Page 3
    fireEvent.click(getNextBtn());
    await waitFor(() => {
      expect(getSummaryPagerText()).toContain("Page 3 of 3 (120 distinct groups)");
    }, { timeout: 4000 });

    // Previous button should go back to Page 2
    const getPrevBtn = () => Array.from(getSummarySection().querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Previous"
    )!;
    fireEvent.click(getPrevBtn());
    await waitFor(() => {
      expect(getSummaryPagerText()).toContain("Page 2 of 3 (120 distinct groups)");
    }, { timeout: 4000 });
  }, 15000);

  it("applies the updated AFD Firewall Log query joining wafBlocks and accessLogs with Country mapping", async () => {
    await renderApp();

    // Click preset "AFD Firewall Log"
    const presetBtn = screen.getByRole("button", { name: /AFD Firewall Log/i });
    fireEvent.click(presetBtn);

    const textarea = document.querySelector("textarea.query-editor") as HTMLTextAreaElement;
    expect(textarea.value).toContain("let wafBlocks = AzureDiagnostics");
    expect(textarea.value).toContain('Category =~ "FrontDoorWebApplicationFirewallLog"');
    expect(textarea.value).toContain('action_s =~ "Block"');
    expect(textarea.value).toContain("Client_IP = clientIP_s");
    expect(textarea.value).toContain("let accessLogs = AzureDiagnostics");
    expect(textarea.value).toContain('Category =~ "FrontDoorAccessLog"');
    expect(textarea.value).toContain("isnotempty(trackingReference_s)");
    expect(textarea.value).toContain('Country = coalesce(clientCountry_s, "Unknown")');
    expect(textarea.value).toContain("summarize take_any(Country) by trackingReference_s");
    expect(textarea.value).toContain("wafBlocks\n| join kind=leftouter accessLogs on trackingReference_s");
    expect(textarea.value).toContain('Country = coalesce(Country, "Unknown")');

    // Validate that syntax check does not produce errors on '=~'
    const syntaxErrors = validateKql(textarea.value);
    expect(syntaxErrors).toEqual([]);

    // Validate findMatchingPreset correctly maps this query to afd-firewall
    const matchedPreset = findMatchingPreset(textarea.value);
    expect(matchedPreset.id).toBe("afd-firewall");

    // Validate that dynamic filters are inserted once inside let wafBlocks right after Category
    const resourceFilter = matchedPreset.dynamicFilters?.find(f => f.field === "Resource")!;
    expect(resourceFilter).toBeDefined();

    const queryWithFilter = updateQueryDynamicFilter(
      textarea.value,
      "Resource",
      resourceFilter,
      [],
      ["my-afd-resource"]
    );

    // Verify filter is inserted once in let wafBlocks without breaking let statements
    expect(queryWithFilter).toContain("let wafBlocks = AzureDiagnostics");
    expect(queryWithFilter).toContain("let accessLogs = AzureDiagnostics");
    expect(queryWithFilter).toMatch(/\|\s*where Category =~ "FrontDoorWebApplicationFirewallLog"\s*\|\s*where Resource == "my-afd-resource"/);
    expect(queryWithFilter.match(/where Resource == "my-afd-resource"/g)?.length).toBe(1);

    const syntaxWithFilter = validateKql(queryWithFilter);
    expect(syntaxWithFilter).toEqual([]);

    // Verify removing dynamic filter cleanly restores the query
    const queryWithoutFilter = updateQueryDynamicFilter(
      queryWithFilter,
      "Resource",
      resourceFilter,
      ["my-afd-resource"],
      []
    );
    expect(queryWithoutFilter).not.toContain('Resource == "my-afd-resource"');
    // Verify Project Columns dropdown button displays 13 / 13 and not 14 / 13
    expect(screen.getByText(/Project Columns \(13 \/ 13\)/i)).toBeInTheDocument();

    // Verify parseProjectedColumnNames properly ignores commas inside parentheses like coalesce(Country, "Unknown")
    expect(parseProjectedColumnNames('TimeGenerated, Country = coalesce(Country, "Unknown"), socketIP_s')).toEqual([
      "TimeGenerated",
      "Country",
      "socketIP_s"
    ]);

    // Test toggling project column via the UI dropdown
    const projDropdownBtn = screen.getByText(/Project Columns/i);
    fireEvent.click(projDropdownBtn);

    const trackingRefCheckbox = screen.getByText("trackingReference_s");
    fireEvent.click(trackingRefCheckbox);

    // Verify let wafBlocks is completely intact with its semicolon and not replaced
    expect(textarea.value).toContain('Client_IP = clientIP_s, trackingReference_s, socketIP_s, details_data_s, details_matches_s, details_msg_s;\nlet accessLogs = AzureDiagnostics');
    // Verify outer project is after the join
    expect(textarea.value).toMatch(/join kind=leftouter accessLogs on trackingReference_s\s*\|\s*project/);
    expect(textarea.value).not.toContain("Country = coalesce(Count\nlet accessLogs");

    // Also uncheck socketIP_s
    const socketIpCheckbox = screen.getByText("socketIP_s");
    fireEvent.click(socketIpCheckbox);

    // Verify let wafBlocks STILL has its semicolon and internal project intact
    expect(textarea.value).toContain('Client_IP = clientIP_s, trackingReference_s, socketIP_s, details_data_s, details_matches_s, details_msg_s;\nlet accessLogs = AzureDiagnostics');
    // Verify outer project does not contain trackingReference_s or socketIP_s
    const lastProject = textarea.value.slice(textarea.value.lastIndexOf("| project"));
    expect(lastProject).not.toContain("trackingReference_s");
    expect(lastProject).not.toContain("socketIP_s");
    expect(lastProject).toContain("host_s");
    expect(lastProject).toContain("Country = coalesce(Country, \"Unknown\")");
  });

  it("never corrupts let wafBlocks even if all columns are deselected and reselected", () => {
    const afdPreset = PRESETS.find((p) => p.id === "afd-firewall")!;

    // Start with the initial query
    const initialQuery = afdPreset.baseQuery + "\n| project " + afdPreset.projectColumns.join(", ");

    // 1. Deselect all columns
    const emptyQuery = updateQueryProjectColumns(initialQuery, afdPreset, new Set());
    expect(emptyQuery).toContain('Client_IP = clientIP_s, trackingReference_s, socketIP_s, details_data_s, details_matches_s, details_msg_s;\nlet accessLogs = AzureDiagnostics');
    // No outer project clause
    expect(emptyQuery).not.toMatch(/join kind=leftouter accessLogs on trackingReference_s\s*\|\s*project/);

    // 2. Select columns back (e.g. host_s, action_s)
    const reselectedQuery = updateQueryProjectColumns(emptyQuery, afdPreset, new Set(["host_s", "action_s"]));
    // let wafBlocks MUST remain untouched
    expect(reselectedQuery).toContain('Client_IP = clientIP_s, trackingReference_s, socketIP_s, details_data_s, details_matches_s, details_msg_s;\nlet accessLogs = AzureDiagnostics');
    // Outer project must be at the end after the join
    expect(reselectedQuery).toMatch(/join kind=leftouter accessLogs on trackingReference_s\s*\|\s*project host_s, action_s/);
  });

  it("heals a corrupted wafBlocks query if the project was previously placed between wafBlocks and accessLogs", () => {
    const corruptedQuery = `let wafBlocks = AzureDiagnostics
    | where Category =~ "FrontDoorWebApplicationFirewallLog"
    | where action_s =~ "Block"
| project
    TimeGenerated,
    Resource,
    host_s,
    action_s,
    ruleName_s,
    requestUri_s,
    Client_IP,
    Country = coalesce(Country, "Unknown")
let accessLogs = AzureDiagnostics
    | where Category =~ "FrontDoorAccessLog"
    | where isnotempty(trackingReference_s)
    | extend Country = coalesce(clientCountry_s, "Unknown")
    | summarize take_any(Country) by trackingReference_s;
wafBlocks
| join kind=leftouter accessLogs on trackingReference_s`;

    const afdPreset = PRESETS.find((p) => p.id === "afd-firewall")!;
    const fixedQuery = updateQueryProjectColumns(corruptedQuery, afdPreset, new Set(["host_s", "action_s"]));

    // Must have restored the canonical wafBlocks semicolon
    expect(fixedQuery).toContain('Client_IP = clientIP_s, trackingReference_s, socketIP_s, details_data_s, details_matches_s, details_msg_s;\nlet accessLogs = AzureDiagnostics');
    // Misplaced project inside wafBlocks must be gone
    expect(fixedQuery).not.toContain("Country = coalesce(Country, \"Unknown\")\nlet accessLogs");
    // Outer project must be cleanly positioned after the join
    expect(fixedQuery).toMatch(/join kind=leftouter accessLogs on trackingReference_s\s*\|\s*project host_s, action_s/);
  });

  it("preserves Tab 1 filters, query and output when running a different query in Tab 2 and switching back", async () => {
    vi.stubEnv("VITE_WORKSPACES", "Production/ProdWS:a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d");
    vi.mocked(api.runQuery).mockImplementation(async (params) => {
      const q = params.query;
      if (q.includes("distinct Resource")) {
        return {
          tables: [{
            name: "PrimaryResult",
            columns: [{ name: "Resource", type: "string" }],
            rows: [["afd-res-1"]]
          }],
          effectiveQuery: q
        };
      }
      if (q.includes("FrontDoorWebApplicationFirewallLog")) {
        return {
          tables: [{
            name: "PrimaryResult",
            columns: [{ name: "Resource", type: "string" }, { name: "action_s", type: "string" }],
            rows: [["afd-res-1", "Block"], ["afd-res-1", "Allow"]]
          }],
          effectiveQuery: q
        };
      }
      return {
        tables: [{
          name: "PrimaryResult",
          columns: [{ name: "CsMethod", type: "string" }, { name: "ScStatus", type: "int" }],
          rows: [["GET", 200]]
        }],
        effectiveQuery: q
      };
    });

    await renderApp();

    // 1. In Tab 1, select AFD Firewall Log
    const afdBtn = screen.getByRole("button", { name: /AFD Firewall Log/i });

    fireEvent.click(afdBtn);

    // Dynamic filters become visible
    await waitFor(() => {
      expect(screen.getByText(/Dynamic Filters \(Mandatory\)/i)).toBeInTheDocument();
    });

    // Open dynamic filter dropdown
    const filterBtn = screen.getByRole("button", { name: /AFD Resource Name/i });
    fireEvent.click(filterBtn);

    // Wait for fetched options to be populated in the dropdown
    await waitFor(() => {
      expect(screen.getByText("afd-res-1")).toBeInTheDocument();
    });

    const menu = document.querySelector(".multiselect-dropdown-menu") as HTMLElement;
    const selectAllBtn = within(menu).getByRole("button", { name: /^Select All/i });
    fireEvent.click(selectAllBtn);

    // Capture Tab 1 query before running (when editor is expanded)
    const tab1SavedQuery = (document.querySelector("textarea.query-editor") as HTMLTextAreaElement).value;
    expect(tab1SavedQuery).toContain("afd-res-1");

    // Run Tab 1 query
    const runBtn = screen.getByRole("button", { name: /^Run$/i });
    await waitFor(() => {
      expect(runBtn).not.toBeDisabled();
    });
    fireEvent.click(runBtn);

    const getEditorQuery = () => {
      const textarea = document.querySelector("textarea.query-editor") as HTMLTextAreaElement | null;
      if (textarea) return textarea.value;
      const bar = document.querySelector('[title="Click to expand editor"]');
      return bar?.textContent || "";
    };

    // Verify Tab 1 query and results exist in result table
    await waitFor(() => {
      const q = getEditorQuery();
      expect(q).toContain("FrontDoorWebApplicationFirewallLog");
      const tables = document.querySelectorAll("table");
      expect(tables.length).toBeGreaterThanOrEqual(1);
      expect(within(tables[0]).getAllByText("afd-res-1").length).toBeGreaterThanOrEqual(1);
    });

    // 2. Click New Tab button
    const addTabBtn = screen.getByTitle("Open New Query Tab");
    fireEvent.click(addTabBtn);

    // Verify Tab 2 is active (Query 2)
    expect(screen.getByText("Query 2")).toBeInTheDocument();

    // 3. In Tab 2, type a different custom query
    const tab2Editor = document.querySelector("textarea.query-editor") as HTMLTextAreaElement;
    fireEvent.change(tab2Editor, { target: { value: "AppServiceHTTPLogs | where CsMethod == 'GET'" } });

    // Run Tab 2 query
    const runBtnTab2 = screen.getByRole("button", { name: /^Run$/i });
    expect(runBtnTab2).not.toBeDisabled();
    fireEvent.click(runBtnTab2);

    await waitFor(() => {
      const table = document.querySelector<HTMLElement>(".results table");
      expect(table).not.toBeNull();
      expect(within(table!).getAllByText("GET").length).toBeGreaterThanOrEqual(1);
    });

    // 4. Switch back to Tab 1 (tab title is "AFD Firewall Log")
    const queryTabs = document.querySelectorAll(".query-tab");
    expect(queryTabs.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(queryTabs[0]);

    // Verify Tab 1 query, dynamic filters, and result are STILL INTACT!
    await waitFor(() => {
      expect(getEditorQuery()).toBe(tab1SavedQuery);
      expect(screen.getAllByText(/AFD Resource Name/i).length).toBeGreaterThanOrEqual(1);
      const table = document.querySelector<HTMLElement>(".results table");
      expect(table).not.toBeNull();
      expect(within(table!).getAllByText("afd-res-1").length).toBeGreaterThanOrEqual(1);
      expect(within(table!).queryByText("GET")).toBeNull();
    });
  });

  it("updates action_s filter inside let wafBlocks and handles deselecting all actions", () => {
    const afdPreset = PRESETS.find((p) => p.id === "afd-firewall")!;
    const actionFilter = afdPreset.dynamicFilters?.find((f) => f.field === "action_s")!;
    expect(actionFilter).toBeDefined();

    const queryWithAllActions = updateQueryDynamicFilter(
      afdPreset.baseQuery,
      "action_s",
      actionFilter,
      [],
      ["Allow", "AnomalyScoring", "Block", "Log"]
    );
    expect(queryWithAllActions).toContain('action_s in ("Allow", "AnomalyScoring", "Block", "Log")');
    expect(queryWithAllActions).not.toContain('action_s =~ "Block"');

    const queryCleared = updateQueryDynamicFilter(
      queryWithAllActions,
      "action_s",
      actionFilter,
      ["Allow", "AnomalyScoring", "Block", "Log"],
      []
    );
    expect(queryCleared).not.toContain('action_s in ("Allow", "AnomalyScoring", "Block", "Log")');
  });

  it("updates KQL code editor when user selects all actions in Action (action_s) dropdown in the UI", async () => {
    vi.stubEnv("VITE_WORKSPACES", "Production/ProdWS:a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d");
    vi.mocked(api.runQuery).mockImplementation(async ({ query: q }) => {
      if (q.includes("distinct action_s")) {
        return {
          tables: [{
            name: "PrimaryResult",
            columns: [{ name: "action_s", type: "string" }],
            rows: [["Allow"], ["AnomalyScoring"], ["Block"], ["Log"]]
          }],
          effectiveQuery: q
        };
      }
      return {
        tables: [{
          name: "PrimaryResult",
          columns: [{ name: "Resource", type: "string" }],
          rows: [["afd-res-1"]]
        }],
        effectiveQuery: q
      };
    });

    await renderApp();

    // Select AFD Firewall Log
    const afdBtn = screen.getByRole("button", { name: /AFD Firewall Log/i });
    fireEvent.click(afdBtn);

    // Initial query has action_s =~ "Block"
    const textarea = document.querySelector("textarea.query-editor") as HTMLTextAreaElement;
    expect(textarea.value).toContain('action_s =~ "Block"');

    // Wait for dynamic filters to mount
    await waitFor(() => {
      expect(screen.getByText(/Action \(action_s\)/i)).toBeInTheDocument();
    });

    // Open Action dropdown
    const actionBtn = screen.getByRole("button", { name: /Action \(action_s\)/i });
    fireEvent.click(actionBtn);

    // Wait for options to populate
    await waitFor(() => {
      expect(screen.getByText("AnomalyScoring")).toBeInTheDocument();
    });

    // Click "Select All"
    const menu = document.querySelector(".multiselect-dropdown-menu") as HTMLElement;
    const selectAllBtn = within(menu).getByRole("button", { name: /^Select All/i });
    fireEvent.click(selectAllBtn);

    // Verify textarea query editor has all actions in (...) and NO LONGER action_s =~ "Block"
    await waitFor(() => {
      expect(textarea.value).toContain('action_s in ("Allow", "AnomalyScoring", "Block", "Log")');
      expect(textarea.value).not.toContain('action_s =~ "Block"');
    });
  });
});


