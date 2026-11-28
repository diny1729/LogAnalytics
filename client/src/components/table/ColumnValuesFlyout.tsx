import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { FilterOperator, ValueTypeFilter } from "../../types";
import {
  COMPARISON_FILTER_OPERATORS,
  VALUE_FILTER_OPERATORS,
  VALUE_TYPE_OPTIONS,
  filterValuesByCriteria
} from "../../utils/filterUtils";

const MAX_RENDERED_ITEMS = 400;

const SEARCH_PLACEHOLDERS: Record<ValueTypeFilter, string> = {
  all: "Search integer, float, IP, text...",
  integer: "Search integers (e.g. 200, 404)...",
  float: "Search floats (e.g. 0.125, 3.14)...",
  ip: "Search IPv4/IPv6 (e.g. 192.168, 2600:)...",
  alphanumeric: "Search alphanumeric (e.g. TLS12)...",
  alphabetic: "Search alphabetic (e.g. Block, GET)..."
};

export interface ColumnValuesFlyoutProps {
  columnName: string;
  allValues: string[];
  selectedValues: Set<string>;
  search: string;
  operator: FilterOperator;
  valueType: ValueTypeFilter;
  includeComparisonOperators?: boolean;
  emptyMessage?: string;
  idPrefix?: string;
  onSearchChange: (val: string) => void;
  onOperatorChange: (op: FilterOperator) => void;
  onValueTypeChange: (vt: ValueTypeFilter) => void;
  onSelectAll: (matchingValues: string[]) => void;
  onDeselectAll: () => void;
  onToggleValue: (val: string) => void;
  onResetFilters: () => void;
  onMouseEnter?: () => void;
}

/**
 * Reusable cascading right-hand flyout panel for searching, type-filtering,
 * and selecting distinct values for a hovered/active column.
 */
export function ColumnValuesFlyout({
  columnName,
  allValues,
  selectedValues,
  search,
  operator,
  valueType,
  includeComparisonOperators = false,
  emptyMessage = "No values found",
  idPrefix = "flyout",
  onSearchChange,
  onOperatorChange,
  onValueTypeChange,
  onSelectAll,
  onDeselectAll,
  onToggleValue,
  onResetFilters,
  onMouseEnter
}: ColumnValuesFlyoutProps) {
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    setShowAll(false);
  }, [columnName, search, operator, valueType]);

  const matchingValues = useMemo(
    () => filterValuesByCriteria(allValues, search, operator, valueType),
    [allValues, search, operator, valueType]
  );

  const visibleValues = useMemo(
    () => (showAll || matchingValues.length <= MAX_RENDERED_ITEMS
      ? matchingValues
      : matchingValues.slice(0, MAX_RENDERED_ITEMS)),
    [matchingValues, showAll]
  );

  const operatorOptions = useMemo(
    () => (includeComparisonOperators
      ? [...VALUE_FILTER_OPERATORS, ...COMPARISON_FILTER_OPERATORS]
      : VALUE_FILTER_OPERATORS),
    [includeComparisonOperators]
  );

  const hasActiveFilter = search.trim() !== "" || valueType !== "all" || operator !== "contains";

  return (
    <div className="cascading-menu-right" onMouseEnter={onMouseEnter} onClick={(e) => e.stopPropagation()}>
      <div className="flyout-header flyout-header-stacked">
        <div className="flyout-header-top">
          <span className="flyout-title" title={columnName}>{columnName}</span>
          <div className="flyout-actions">
            <button
              type="button"
              disabled={matchingValues.length === 0}
              onClick={() => onSelectAll(matchingValues)}
              title={`Select all ${matchingValues.length} matching values`}
            >
              Select All ({matchingValues.length})
            </button>
            <button
              type="button"
              onClick={onDeselectAll}
              title="Clear selected values for this column"
            >
              Deselect All
            </button>
          </div>
        </div>

        <div className="flyout-filter-controls">
          <div className="flyout-control-group">
            <label htmlFor={`${idPrefix}-op-${columnName}`} className="flyout-control-label">
              Match
            </label>
            <select
              id={`${idPrefix}-op-${columnName}`}
              name={`${idPrefix}Op_${columnName}`}
              aria-label="Filter operator"
              className="flyout-select"
              value={operator}
              onChange={(e) => onOperatorChange(e.target.value as FilterOperator)}
            >
              {operatorOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flyout-control-group">
            <label htmlFor={`${idPrefix}-type-${columnName}`} className="flyout-control-label">
              Type
            </label>
            <select
              id={`${idPrefix}-type-${columnName}`}
              name={`${idPrefix}Type_${columnName}`}
              aria-label="Value type filter"
              className="flyout-select"
              value={valueType}
              onChange={(e) => onValueTypeChange(e.target.value as ValueTypeFilter)}
            >
              {VALUE_TYPE_OPTIONS.map((vt) => (
                <option key={vt.value} value={vt.value}>
                  {vt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="flyout-search">
        <Search size={13} className="search-icon" />
        <input
          id={`${idPrefix}-search-${columnName}`}
          name={`${idPrefix}Search_${columnName}`}
          aria-label={`Search ${columnName} values`}
          type="text"
          placeholder={SEARCH_PLACEHOLDERS[valueType]}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />
        {search && (
          <button
            type="button"
            className="clear-btn"
            aria-label="Clear value search"
            onClick={() => onSearchChange("")}
          >
            ✕
          </button>
        )}
      </div>

      <div className="flyout-filter-status">
        <span>
          {matchingValues.length} of {allValues.length} {allValues.length === 1 ? "value" : "values"}
          {selectedValues.size > 0 ? ` · ${selectedValues.size} selected` : ""}
        </span>
        {hasActiveFilter && (
          <button
            type="button"
            className="flyout-reset-btn"
            onClick={onResetFilters}
          >
            Reset
          </button>
        )}
      </div>

      <div className="flyout-values-list">
        {visibleValues.map((val, idx) => {
          const isChecked = selectedValues.has(val);

          return (
            <div
              key={val}
              className={`flyout-value-item ${isChecked ? "is-selected" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                onToggleValue(val);
              }}
            >
              <input
                id={`${idPrefix}-val-${columnName}-${idx}`}
                name={`${idPrefix}Val_${columnName}`}
                type="checkbox"
                checked={isChecked}
                onChange={() => {}}
              />
              <span title={val}>{val}</span>
            </div>
          );
        })}

        {!showAll && matchingValues.length > MAX_RENDERED_ITEMS && (
          <button
            type="button"
            className="flyout-show-more-btn"
            onClick={() => setShowAll(true)}
          >
            Show all {matchingValues.length.toLocaleString()} matching values
          </button>
        )}

        {allValues.length === 0 ? (
          <div className="empty-flyout">{emptyMessage}</div>
        ) : matchingValues.length === 0 ? (
          <div className="empty-flyout">
            <div>No matching values found</div>
            {hasActiveFilter && (
              <button
                type="button"
                className="flyout-reset-btn"
                style={{ marginTop: "6px" }}
                onClick={onResetFilters}
              >
                Clear search &amp; type filter
              </button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

