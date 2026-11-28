import { useState } from "react";
import { ChevronDown, ChevronUp, Search, SlidersHorizontal } from "lucide-react";
import type { FilterOperator, ValueTypeFilter } from "../../types";
import {
  VALUE_FILTER_OPERATORS,
  VALUE_TYPE_OPTIONS,
  filterValuesByCriteria
} from "../../utils/filterUtils";

export interface DynamicFilterItem {
  label: string;
  field: string;
  clauseTemplate: (val: string | string[]) => string;
}

export interface DynamicFiltersBarProps {
  dynamicFilters: DynamicFilterItem[];
  dynamicFilterValues: Record<string, string[]>;
  selectedDynamicFilters: Record<string, string[]>;
  filterSearch: Record<string, string>;
  openDynamicField: string | null;
  totalActiveDynamicFilters: number;
  activeDynamicFieldRef: React.RefObject<HTMLDivElement | null>;
  onToggleField: (field: string) => void;
  onSearchChange: (field: string, val: string) => void;
  onSelectAll: (field: string, values: string[]) => void;
  onClearAll: (field: string) => void;
  onToggleValue: (field: string, val: string) => void;
  isMandatory?: boolean;
  loadingFilters?: boolean;
}

export function DynamicFiltersBar({
  dynamicFilters,
  dynamicFilterValues,
  selectedDynamicFilters,
  filterSearch,
  openDynamicField,
  totalActiveDynamicFilters,
  activeDynamicFieldRef,
  onToggleField,
  onSearchChange,
  onSelectAll,
  onClearAll,
  onToggleValue,
  isMandatory = false,
  loadingFilters = false
}: DynamicFiltersBarProps) {
  const [filterOperators, setFilterOperators] = useState<Record<string, FilterOperator>>({});
  const [filterValueTypes, setFilterValueTypes] = useState<Record<string, ValueTypeFilter>>({});

  if (!dynamicFilters || dynamicFilters.length === 0) return null;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        padding: "14px",
        backgroundColor: "var(--glass-surface)",
        borderRadius: "10px",
        border: `1px solid ${isMandatory && totalActiveDynamicFilters === 0 ? "rgba(239, 68, 68, 0.4)" : "var(--glass-border)"}`,
        boxShadow: isMandatory && totalActiveDynamicFilters === 0 ? "0 0 0 1px rgba(239, 68, 68, 0.15)" : undefined,
        marginBottom: "16px",
        position: "relative",
        zIndex: openDynamicField ? 9999 : 5
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
        <span style={{ fontSize: "0.9rem", fontWeight: 700, color: "var(--color-text-primary)", display: "flex", alignItems: "center", gap: "6px" }}>
          <SlidersHorizontal size={16} color={isMandatory && totalActiveDynamicFilters === 0 ? "#ef4444" : "#6F7B60"} />
          <span>{isMandatory ? "Dynamic Filters (Mandatory):" : "Dynamic Filters (Optional):"}</span>
          {isMandatory && (
            <span style={{ color: "#ef4444", fontSize: "14px", fontWeight: 800 }} title="Required for this preset">*</span>
          )}
        </span>
        {loadingFilters ? (
          <span style={{ fontSize: "12px", color: "var(--color-text-muted)", display: "flex", alignItems: "center", gap: "6px" }}>
            <span style={{ display: "inline-block", width: "11px", height: "11px", border: "2px solid rgba(255,255,255,0.2)", borderTopColor: "var(--color-accent-action, #6F7B60)", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
            <span>Loading filter options...</span>
          </span>
        ) : totalActiveDynamicFilters > 0 ? (
          <span style={{ fontSize: "12px", color: "#6F7B60", fontWeight: 600, display: "flex", alignItems: "center", gap: "4px" }}>
            <span>✓</span>
            <span>{totalActiveDynamicFilters} filter {totalActiveDynamicFilters === 1 ? "value" : "values"} active</span>
          </span>
        ) : isMandatory ? (
          <span
            style={{
              fontSize: "12px",
              color: "var(--glass-danger, #ef4444)",
              fontWeight: 600,
              background: "rgba(239, 68, 68, 0.12)",
              border: "1px solid rgba(239, 68, 68, 0.25)",
              padding: "2px 8px",
              borderRadius: "4px"
            }}
          >
            ⚠️ Mandatory: Select at least 1 filter option to run query
          </span>
        ) : (
          <span style={{ fontSize: "12px", color: "var(--color-text-muted)", fontWeight: 500 }}>
            Optional (Click any filter below to refine results)
          </span>
        )}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", position: "relative", zIndex: openDynamicField ? 9999 : 5 }}>
        {dynamicFilters.map((filter) => {
          const rawValues = dynamicFilterValues[filter.field] || [];
          const selectedVals = selectedDynamicFilters[filter.field] || [];
          const combinedValues = Array.from(new Set([...rawValues, ...selectedVals]));
          const sortedValues = [...combinedValues].sort((a, b) =>
             a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
          );
          const searchTerm = filterSearch[filter.field] || "";
          const currentOp = filterOperators[filter.field] || "contains";
          const currentType = filterValueTypes[filter.field] || "all";
          const matchingValues = filterValuesByCriteria(sortedValues, searchTerm, currentOp, currentType);
          const isOpen = openDynamicField === filter.field;
          const hasSelection = selectedVals.length > 0;

          return (
            <div
              key={filter.field}
              ref={isOpen ? activeDynamicFieldRef : null}
              style={{ position: "relative", zIndex: isOpen ? 10000 : 1 }}
            >
              <button
                type="button"
                className="modal-trigger-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleField(filter.field);
                }}
                style={{
                  background: hasSelection ? "rgba(111, 123, 96, 0.18)" : "var(--glass-surface)",
                  border: `1px solid ${hasSelection ? "var(--color-accent-action)" : "var(--glass-border)"}`,
                  color: "var(--color-text-primary)",
                  padding: "8px 14px",
                  borderRadius: "8px",
                  fontSize: "13px",
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  cursor: "pointer",
                  transition: "all 0.12s ease"
                }}
              >
                <SlidersHorizontal size={15} color={hasSelection ? "var(--color-accent-action)" : "var(--color-text-muted)"} />
                <span>
                  {filter.label}{" "}
                  {hasSelection ? (
                    <strong style={{ color: "var(--color-text-primary)" }}>({selectedVals.length} selected)</strong>
                  ) : (
                    <span style={{ color: "var(--color-text-muted)" }}>(0 selected)</span>
                  )}
                </span>
                {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>

              {isOpen && (
                <div
                  className="multiselect-dropdown-menu wide-dropdown"
                  style={{
                    width: "420px",
                    maxWidth: "90vw",
                    left: 0,
                    top: "calc(100% + 8px)",
                    zIndex: 10001
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--glass-border)", display: "flex", justifyContent: "space-between", alignItems: "center", background: "var(--glass-surface-elevated)" }}>
                    <span style={{ fontWeight: 700, fontSize: "13px", color: "var(--color-text-primary)" }}>
                      {filter.label}
                    </span>
                    <button
                      type="button"
                      className="clear-btn"
                      onClick={() => onToggleField(filter.field)}
                      style={{ fontSize: "14px", color: "var(--color-text-muted)", background: "none", border: "none", cursor: "pointer" }}
                    >
                      ✕
                    </button>
                  </div>

                  <div className="dynamic-filter-inputs" style={{ padding: "12px" }}>
                    <div className="flyout-filter-controls" style={{ padding: 0, marginBottom: "2px" }}>
                      <div className="flyout-control-group">
                        <label htmlFor={`dynamic-op-${filter.field}`} className="flyout-control-label">
                          Match
                        </label>
                        <select
                          id={`dynamic-op-${filter.field}`}
                          name={`dynamicOp_${filter.field}`}
                          aria-label={`${filter.label} filter operator`}
                          className="flyout-select"
                          value={currentOp}
                          onChange={(e) =>
                            setFilterOperators((prev) => ({
                              ...prev,
                              [filter.field]: e.target.value as FilterOperator
                            }))
                          }
                        >
                          {VALUE_FILTER_OPERATORS.map((op) => (
                            <option key={op.value} value={op.value}>
                              {op.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flyout-control-group">
                        <label htmlFor={`dynamic-type-${filter.field}`} className="flyout-control-label">
                          Type
                        </label>
                        <select
                          id={`dynamic-type-${filter.field}`}
                          name={`dynamicType_${filter.field}`}
                          aria-label={`${filter.label} value type`}
                          className="flyout-select"
                          value={currentType}
                          onChange={(e) =>
                            setFilterValueTypes((prev) => ({
                              ...prev,
                              [filter.field]: e.target.value as ValueTypeFilter
                            }))
                          }
                        >
                          {VALUE_TYPE_OPTIONS.map((vt) => (
                            <option key={vt.value} value={vt.value}>
                              {vt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="filter-search-box">
                      <Search size={14} className="filter-search-icon" />
                      <input
                        id={`filter-search-${filter.field}`}
                        name={`filterSearch_${filter.field}`}
                        type="text"
                        className="filter-search-field"
                        placeholder={`Search ${filter.label} (int, float, IP, text)...`}
                        value={filterSearch[filter.field] || ""}
                        onChange={(e) => onSearchChange(filter.field, e.target.value)}
                      />
                      {filterSearch[filter.field] && (
                        <button
                          type="button"
                          className="clear-search-btn"
                          onClick={() => onSearchChange(filter.field, "")}
                        >
                          ✕
                        </button>
                      )}
                    </div>

                    <div className="dynamic-filter-actions" style={{ margin: "8px 0" }}>
                      <button
                        type="button"
                        className="filter-action-btn"
                        onClick={() => onSelectAll(filter.field, matchingValues)}
                        disabled={matchingValues.length === 0}
                      >
                        Select All ({matchingValues.length})
                      </button>
                      <button
                        type="button"
                        className="filter-action-btn clear"
                        onClick={() => onClearAll(filter.field)}
                        disabled={selectedVals.length === 0}
                      >
                        Deselect All
                      </button>
                    </div>

                    <div className="dynamic-filter-options-list" style={{ maxHeight: "180px" }}>
                      {matchingValues.length === 0 ? (
                        <div className="dynamic-filter-empty" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", padding: "16px", color: "var(--color-text-muted)" }}>
                          {loadingFilters ? (
                            <>
                              <span style={{ display: "inline-block", width: "12px", height: "12px", border: "2px solid rgba(255,255,255,0.2)", borderTopColor: "var(--color-accent-action, #6F7B60)", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
                              <span>Loading options...</span>
                            </>
                          ) : (
                            "No matching values found"
                          )}
                        </div>
                      ) : (
                        matchingValues.map((val, idx) => {
                          const isSelected = selectedVals.includes(val);
                          return (
                            <label
                              key={val}
                              className={`dynamic-filter-option-item ${isSelected ? "selected" : ""}`}
                            >
                              <input
                                id={`filter-option-${filter.field}-${idx}`}
                                name={`filterOption_${filter.field}`}
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => onToggleValue(filter.field, val)}
                              />
                              <span className="option-text" title={val}>{val}</span>
                            </label>
                          );
                        })
                      )}
                    </div>

                    {selectedVals.length > 0 && (
                      <div className="selected-chips-container" style={{ marginTop: "10px" }}>
                        {selectedVals.map((val) => (
                          <span key={val} className="selected-chip" title={val}>
                            <span className="chip-text">{val}</span>
                            <button
                              type="button"
                              className="chip-remove"
                              onClick={() => onToggleValue(filter.field, val)}
                            >
                              ✕
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
