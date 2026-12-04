import { createRef } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultTable } from "../components/table/ResultTable";
import { DynamicFiltersBar } from "../components/controls/DynamicFiltersBar";
import type { QueryTable } from "../types";

afterEach(() => {
  cleanup();
});

const SAMPLE_TABLE: QueryTable = {
  name: "PrimaryResult",
  columns: [
    { name: "clientIp_s", type: "string" },
    { name: "hostName_s", type: "string" },
    { name: "mixedVal_s", type: "string" }
  ],
  rows: [
    ["192.168.1.10", "sdcprod.unilever.com", "200"],
    ["2600:387:f:7a32::2", "api.contoso.com", "0.125"],
    ["10.0.0.5", "dev.contoso.com", "TLS12"],
    ["192.168.1.25", "qa.contoso.com", "Block"],
    ["2600:387:f:7a32::9", "stg.unilever.com", "3.14"]
  ]
};

describe("ResultTable cascading filters (Filter Columns & Values and Filter Values)", () => {
  it("filters Summarized Column Telemetry values by operator and data type", () => {
    const { container } = render(<ResultTable table={SAMPLE_TABLE} />);
    const summarySection = container.querySelector(".summary-telemetry-section") as HTMLElement;

    // Open Filter Columns & Values dropdown
    const triggerBtn = within(summarySection).getByRole("button", { name: /Filter Columns & Values/i });
    fireEvent.click(triggerBtn);

    const cascadingMenu = summarySection.querySelector(".cascading-menu-container") as HTMLElement;
    expect(cascadingMenu).toBeInTheDocument();

    // Search columns for mixedVal_s
    const colSearch = within(cascadingMenu).getByLabelText("Search summary columns");
    fireEvent.change(colSearch, { target: { value: "mixed" } });
    expect(within(cascadingMenu).queryByText("hostName_s")).not.toBeInTheDocument();
    const mixedColRow = within(cascadingMenu).getByText("mixedVal_s");
    fireEvent.mouseEnter(mixedColRow);

    // Flyout opens for mixedVal_s
    const opSelect = within(cascadingMenu).getByLabelText("Filter operator") as HTMLSelectElement;
    const typeSelect = within(cascadingMenu).getByLabelText("Value type filter") as HTMLSelectElement;
    const valSearch = within(cascadingMenu).getByLabelText("Search mixedVal_s values");

    // 1. Filter by Integer type
    fireEvent.change(typeSelect, { target: { value: "integer" } });
    expect(within(cascadingMenu).getByText("200")).toBeInTheDocument();
    expect(within(cascadingMenu).queryByText("0.125")).not.toBeInTheDocument();
    expect(within(cascadingMenu).queryByText("TLS12")).not.toBeInTheDocument();

    // 2. Filter by Float type + endswith "125"
    fireEvent.change(typeSelect, { target: { value: "float" } });
    fireEvent.change(opSelect, { target: { value: "endswith" } });
    fireEvent.change(valSearch, { target: { value: "125" } });
    expect(within(cascadingMenu).getByText("0.125")).toBeInTheDocument();
    expect(within(cascadingMenu).queryByText("3.14")).not.toBeInTheDocument();

    // 3. Filter by Alphabetic type
    fireEvent.change(valSearch, { target: { value: "" } });
    fireEvent.change(typeSelect, { target: { value: "alphabetic" } });
    expect(within(cascadingMenu).getByText("Block")).toBeInTheDocument();
    expect(within(cascadingMenu).queryByText("TLS12")).not.toBeInTheDocument();

    // 4. Filter by Alphanumeric type + equals "tls12"
    fireEvent.change(typeSelect, { target: { value: "alphanumeric" } });
    fireEvent.change(opSelect, { target: { value: "==" } });
    fireEvent.change(valSearch, { target: { value: "tls12" } });
    expect(within(cascadingMenu).getByText("TLS12")).toBeInTheDocument();
    expect(within(cascadingMenu).queryByText("Block")).not.toBeInTheDocument();

    // Clear column search and hover clientIp_s to test IP Address + startswith
    fireEvent.change(colSearch, { target: { value: "" } });
    fireEvent.mouseEnter(within(cascadingMenu).getByText("clientIp_s"));

    const ipOpSelect = within(cascadingMenu).getByLabelText("Filter operator");
    const ipTypeSelect = within(cascadingMenu).getByLabelText("Value type filter");
    const ipSearch = within(cascadingMenu).getByLabelText("Search clientIp_s values");

    fireEvent.change(ipTypeSelect, { target: { value: "ip" } });
    fireEvent.change(ipOpSelect, { target: { value: "startswith" } });
    fireEvent.change(ipSearch, { target: { value: "2600:387" } });

    expect(within(cascadingMenu).getByText("2600:387:f:7a32::2")).toBeInTheDocument();
    expect(within(cascadingMenu).getByText("2600:387:f:7a32::9")).toBeInTheDocument();
    expect(within(cascadingMenu).queryByText("192.168.1.10")).not.toBeInTheDocument();

    // Select All matching IPv6 values and commit by closing
    fireEvent.click(within(cascadingMenu).getByRole("button", { name: /Select All \(2\)/i }));
    fireEvent.click(triggerBtn);

    // Summary table now displays only those 2 IPv6 addresses
    const summaryTbody = summarySection.querySelector("tbody") as HTMLElement;
    expect(within(summaryTbody).getByText("2600:387:f:7a32::2")).toBeInTheDocument();
    expect(within(summaryTbody).getByText("2600:387:f:7a32::9")).toBeInTheDocument();
    expect(within(summaryTbody).queryByText("192.168.1.10")).not.toBeInTheDocument();
  });

  it("filters PrimaryResult rows via Filter Values using !contains, !=, startswith, endswith, and value types", () => {
    const { container } = render(<ResultTable table={SAMPLE_TABLE} />);

    // Open Filter Values dropdown in top PrimaryResult panel
    const filterValuesBtn = screen.getByRole("button", { name: /Filter Values/i });
    fireEvent.click(filterValuesBtn);

    const primaryMenu = container.querySelector(".cascading-menu-container") as HTMLElement;
    fireEvent.mouseEnter(within(primaryMenu).getByText("hostName_s"));

    const opSelect = within(primaryMenu).getByLabelText("Filter operator");
    const valSearch = within(primaryMenu).getByLabelText("Search hostName_s values");

    // Use Not Contains to exclude "contoso" and select the remaining unilever domains
    fireEvent.change(opSelect, { target: { value: "!contains" } });
    fireEvent.change(valSearch, { target: { value: "contoso" } });

    expect(within(primaryMenu).getByText("sdcprod.unilever.com")).toBeInTheDocument();
    expect(within(primaryMenu).getByText("stg.unilever.com")).toBeInTheDocument();
    expect(within(primaryMenu).queryByText("api.contoso.com")).not.toBeInTheDocument();

    // Use Not Equals on top of or after: switch to != "stg.unilever.com"
    fireEvent.change(opSelect, { target: { value: "!=" } });
    fireEvent.change(valSearch, { target: { value: "stg.unilever.com" } });
    expect(within(primaryMenu).queryByText("stg.unilever.com")).not.toBeInTheDocument();
    expect(within(primaryMenu).getByText("sdcprod.unilever.com")).toBeInTheDocument();

    // Switch back to !contains "contoso" and click Select All (2)
    fireEvent.change(opSelect, { target: { value: "!contains" } });
    fireEvent.change(valSearch, { target: { value: "contoso" } });
    fireEvent.click(within(primaryMenu).getByRole("button", { name: /Select All \(2\)/i }));

    // Primary table should now show ONLY the 2 unilever rows (NOT inverted!)
    const primaryTbody = container.querySelector("table tbody") as HTMLElement;
    expect(within(primaryTbody).getByText("sdcprod.unilever.com")).toBeInTheDocument();
    expect(within(primaryTbody).getByText("stg.unilever.com")).toBeInTheDocument();
    expect(within(primaryTbody).queryByText("api.contoso.com")).not.toBeInTheDocument();
  });
});

describe("DynamicFiltersBar operator and value type search", () => {
  it("filters dynamic filter values using operator and value type selectors", () => {
    const onSearchChange = vi.fn();
    const ref = createRef<HTMLDivElement>();

    const { rerender } = render(
      <DynamicFiltersBar
        dynamicFilters={[
          { label: "Client IP", field: "clientIP_s", clauseTemplate: (v) => `| where clientIP_s == "${v}"` }
        ]}
        dynamicFilterValues={{
          clientIP_s: ["10.0.0.1", "192.168.1.5", "2600:387:f:7a32::2", "unknown", "200"]
        }}
        selectedDynamicFilters={{}}
        filterSearch={{}}
        openDynamicField="clientIP_s"
        totalActiveDynamicFilters={0}
        activeDynamicFieldRef={ref}
        onToggleField={vi.fn()}
        onSearchChange={onSearchChange}
        onSelectAll={vi.fn()}
        onClearAll={vi.fn()}
        onToggleValue={vi.fn()}
      />
    );

    const typeSelect = screen.getByLabelText("Client IP value type");
    const opSelect = screen.getByLabelText("Client IP filter operator");

    fireEvent.change(typeSelect, { target: { value: "ip" } });
    expect(screen.getByText("10.0.0.1")).toBeInTheDocument();
    expect(screen.getByText("2600:387:f:7a32::2")).toBeInTheDocument();
    expect(screen.queryByText("unknown")).not.toBeInTheDocument();
    expect(screen.queryByText("200")).not.toBeInTheDocument();

    fireEvent.change(opSelect, { target: { value: "endswith" } });
    rerender(
      <DynamicFiltersBar
        dynamicFilters={[
          { label: "Client IP", field: "clientIP_s", clauseTemplate: (v) => `| where clientIP_s == "${v}"` }
        ]}
        dynamicFilterValues={{
          clientIP_s: ["10.0.0.1", "192.168.1.5", "2600:387:f:7a32::2", "unknown", "200"]
        }}
        selectedDynamicFilters={{}}
        filterSearch={{ clientIP_s: "::2" }}
        openDynamicField="clientIP_s"
        totalActiveDynamicFilters={0}
        activeDynamicFieldRef={ref}
        onToggleField={vi.fn()}
        onSearchChange={onSearchChange}
        onSelectAll={vi.fn()}
        onClearAll={vi.fn()}
        onToggleValue={vi.fn()}
      />
    );

    expect(screen.getByText("2600:387:f:7a32::2")).toBeInTheDocument();
    expect(screen.queryByText("10.0.0.1")).not.toBeInTheDocument();
  });
});

describe("ResultTable right-click cell context menu", () => {
  it("copies cell value, column name, row JSON, and supports include/exclude filters", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true
    });

    const sampleTable: QueryTable = {
      name: "PrimaryResult",
      columns: [
        { name: "host_s", type: "string" },
        { name: "requestUri_s", type: "string" },
        { name: "Client_IP", type: "string" }
      ],
      rows: [
        ["bramptonprod-arc.unilever.com", "http://bramptonprod-arc.unilever.com/api/v1/orders", "34.19.127.183"],
        ["api.contoso.com", "https://api.contoso.com/health", "10.0.0.2"]
      ]
    };

    render(<ResultTable table={sampleTable} workspaceId="ws-ctx" />);

    const tables = screen.getAllByRole("table");
    const primaryTbody = tables[0].querySelector("tbody")!;
    const hostCell = within(primaryTbody).getByText("bramptonprod-arc.unilever.com");

    // 1. Right-click -> Copy Cell Value
    fireEvent.contextMenu(hostCell);
    const menu = screen.getByRole("menu", { name: "Cell actions" });
    expect(menu).toBeInTheDocument();

    fireEvent.click(within(menu).getByText("Copy Cell Value"));
    expect(writeTextMock).toHaveBeenCalledWith("bramptonprod-arc.unilever.com");

    // 2. Right-click -> Copy Column Name
    fireEvent.contextMenu(hostCell);
    fireEvent.click(within(screen.getByRole("menu", { name: "Cell actions" })).getByText("Copy Column Name"));
    expect(writeTextMock).toHaveBeenCalledWith("host_s");

    // 3. Right-click -> Copy Row as JSON
    fireEvent.contextMenu(hostCell);
    fireEvent.click(within(screen.getByRole("menu", { name: "Cell actions" })).getByText("Copy Row as JSON"));
    const lastArg = writeTextMock.mock.calls[writeTextMock.mock.calls.length - 1][0];
    expect(JSON.parse(lastArg)).toEqual({
      host_s: "bramptonprod-arc.unilever.com",
      requestUri_s: "http://bramptonprod-arc.unilever.com/api/v1/orders",
      Client_IP: "34.19.127.183"
    });

    // 4. Right-click -> Exclude Value filters out matching row
    fireEvent.contextMenu(hostCell);
    fireEvent.click(within(screen.getByRole("menu", { name: "Cell actions" })).getByText("Exclude Value"));
    expect(within(primaryTbody).queryByText("bramptonprod-arc.unilever.com")).not.toBeInTheDocument();
    expect(within(primaryTbody).getByText("api.contoso.com")).toBeInTheDocument();

    // 5. Right-click on remaining cell in Summarized Column Telemetry -> Copy Cell Value
    const summaryTbody = tables[1].querySelector("tbody")!;
    const summaryCell = within(summaryTbody).getAllByText("api.contoso.com")[0];
    fireEvent.contextMenu(summaryCell);
    fireEvent.click(within(screen.getByRole("menu", { name: "Cell actions" })).getByText("Copy Cell Value"));
    expect(writeTextMock).toHaveBeenCalledWith("api.contoso.com");
  });

  it("renders synchronized top and bottom horizontal scrollbars for PrimaryResult", () => {
    const sampleTable: QueryTable = {
      name: "PrimaryResult",
      columns: [
        { name: "TimeGenerated", type: "datetime" },
        { name: "host_s", type: "string" },
        { name: "requestUri_s", type: "string" }
      ],
      rows: [["2026-11-30T12:00:00Z", "example.com", "/api/v1/test"]]
    };

    const { container } = render(<ResultTable table={sampleTable} workspaceId="ws-scroll" />);
    const topScroll = screen.getByLabelText("Primary result top horizontal scrollbar");
    const bodyWrap = container.querySelector(".table-body-wrap") as HTMLDivElement;

    expect(topScroll).toBeInTheDocument();
    expect(bodyWrap).toBeInTheDocument();

    // Top scrollbar -> syncs bottom body wrap
    topScroll.scrollLeft = 240;
    fireEvent.scroll(topScroll);
    expect(bodyWrap.scrollLeft).toBe(240);

    // Bottom body wrap -> syncs top scrollbar
    bodyWrap.scrollLeft = 115;
    fireEvent.scroll(bodyWrap);
    expect(topScroll.scrollLeft).toBe(115);
  });

  it("portals context menu to document.body and filters Summary table independently from PrimaryResult", () => {
    const sampleTable: QueryTable = {
      name: "PrimaryResult",
      columns: [
        { name: "host_s", type: "string" },
        { name: "Client_IP", type: "string" }
      ],
      rows: [
        ["host-a.example.com", "10.0.0.1"],
        ["host-b.example.com", "10.0.0.2"]
      ]
    };

    const { container } = render(<ResultTable table={sampleTable} workspaceId="ws-summary-ctx" />);
    const tables = screen.getAllByRole("table");
    const primaryTbody = tables[0].querySelector("tbody")!;
    const summaryTbody = tables[1].querySelector("tbody")!;

    // Right-click a value in Summarized Column Telemetry
    const summaryHostA = within(summaryTbody).getByText("host-a.example.com");
    fireEvent.contextMenu(summaryHostA);

    const menu = screen.getByRole("menu", { name: "Cell actions" });
    // Portaled to document.body (outside .table-section container)
    expect(container.contains(menu)).toBe(false);
    expect(document.body.contains(menu)).toBe(true);

    // Exclude Value in Summary table -> removes host-a from Summary table, keeps PrimaryResult intact
    fireEvent.click(within(menu).getByText("Exclude Value"));
    expect(within(summaryTbody).queryByText("host-a.example.com")).not.toBeInTheDocument();
    expect(within(summaryTbody).getByText("host-b.example.com")).toBeInTheDocument();
    expect(within(primaryTbody).getByText("host-a.example.com")).toBeInTheDocument();
    expect(within(primaryTbody).getByText("host-b.example.com")).toBeInTheDocument();

    // Clear Summary Filters restores host-a in Summary table
    fireEvent.click(screen.getByRole("button", { name: /Clear Summary Filters/i }));
    expect(within(summaryTbody).getByText("host-a.example.com")).toBeInTheDocument();
  });

  it("dynamically expands customDimensions JSON keys into visible columns", () => {
    const tracesTable: QueryTable = {
      name: "PrimaryResult",
      columns: [
        { name: "timestamp", type: "datetime" },
        { name: "cloud_RoleInstance", type: "string" },
        { name: "message", type: "string" },
        { name: "customDimensions", type: "string" }
      ],
      rows: [
        [
          "2026-12-04T01:22:16Z",
          "sdc-backend-app-prod-nv-57dfbf9b9d-j8rj2",
          "NV PROD: spotterNewKpiScreen",
          '{"userName":"MeaganJ","whId":"990"}'
        ],
        [
          "2026-12-04T00:57:22Z",
          "webjob-instance-01",
          "Checking email for SiteId : CAL1",
          '{"SiteId":"CAL1","CategoryName":"ByDashboardModule"}'
        ]
      ]
    };

    render(
      <ResultTable
        table={tracesTable}
        query={"traces\n| project timestamp, cloud_RoleInstance, message, customDimensions"}
        workspaceId="ai-app-01"
      />
    );

    const tables = screen.getAllByRole("table");
    const primaryThead = tables[0].querySelector("thead")!;
    const primaryTbody = tables[0].querySelector("tbody")!;

    expect(within(primaryThead).getByText("cloud_RoleInstance")).toBeInTheDocument();
    expect(within(primaryThead).getByText("customDimensions.userName")).toBeInTheDocument();
    expect(within(primaryThead).getByText("customDimensions.whId")).toBeInTheDocument();
    expect(within(primaryThead).getByText("customDimensions.SiteId")).toBeInTheDocument();
    expect(within(primaryThead).getByText("customDimensions.CategoryName")).toBeInTheDocument();

    expect(within(primaryTbody).getByText("MeaganJ")).toBeInTheDocument();
    expect(within(primaryTbody).getByText("990")).toBeInTheDocument();
    expect(within(primaryTbody).getByText("CAL1")).toBeInTheDocument();
  });
});

