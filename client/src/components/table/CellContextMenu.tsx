import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, FileJson, Filter, FilterX, Columns3, WrapText } from "lucide-react";

export interface CellContextMenuState {
  x: number;
  y: number;
  tableKind: "primary" | "summary";
  colName: string;
  displayValue: string;
  rawValue: string;
  rowIndex: number;
  rowJson: Record<string, unknown>;
  filterColName?: string;
  filterValue?: string;
  isWrapped?: boolean;
}

export interface CellContextMenuProps {
  menu: CellContextMenuState;
  onClose: () => void;
  onCopyValue: () => void;
  onCopyColumnName: () => void;
  onCopyRowJson: () => void;
  onFilterInclude?: () => void;
  onFilterExclude?: () => void;
  onToggleWrap: () => void;
}

/**
 * Glassmorphic right-click context menu for PrimaryResult and Summarized Column Telemetry cells.
 */
export function CellContextMenu({
  menu,
  onClose,
  onCopyValue,
  onCopyColumnName,
  onCopyRowJson,
  onFilterInclude,
  onFilterExclude,
  onToggleWrap
}: CellContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: menu.x, top: menu.y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) {
      setPos({ left: menu.x, top: menu.y });
      return;
    }
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const left = Math.max(pad, Math.min(menu.x, vw - rect.width - pad));
    const top = Math.max(pad, Math.min(menu.y, vh - rect.height - pad));
    setPos({ left, top });
  }, [menu.x, menu.y]);

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const handleScroll = () => onClose();

    document.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [onClose]);

  const previewText =
    menu.displayValue.length > 42
      ? `${menu.displayValue.slice(0, 42)}…`
      : menu.displayValue || "(empty)";

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Cell actions"
      className="cell-context-menu"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="cell-context-header" title={menu.displayValue}>
        <span className="cell-context-col">{menu.colName}</span>
        <span className="cell-context-preview">{previewText}</span>
      </div>

      <button
        type="button"
        role="menuitem"
        className="cell-context-item"
        onClick={() => {
          onCopyValue();
          onClose();
        }}
      >
        <Copy size={14} />
        <span>Copy Cell Value</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className="cell-context-item"
        onClick={() => {
          onCopyColumnName();
          onClose();
        }}
      >
        <Columns3 size={14} />
        <span>Copy Column Name</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className="cell-context-item"
        onClick={() => {
          onCopyRowJson();
          onClose();
        }}
      >
        <FileJson size={14} />
        <span>Copy Row as JSON</span>
      </button>

      {(onFilterInclude || onFilterExclude) && <div className="cell-context-divider" />}

      {onFilterInclude && (
        <button
          type="button"
          role="menuitem"
          className="cell-context-item"
          onClick={() => {
            onFilterInclude();
            onClose();
          }}
        >
          <Filter size={14} />
          <span>Filter by Value (Include)</span>
        </button>
      )}

      {onFilterExclude && (
        <button
          type="button"
          role="menuitem"
          className="cell-context-item"
          onClick={() => {
            onFilterExclude();
            onClose();
          }}
        >
          <FilterX size={14} />
          <span>Exclude Value</span>
        </button>
      )}

      <div className="cell-context-divider" />

      <button
        type="button"
        role="menuitem"
        className="cell-context-item"
        onClick={() => {
          onToggleWrap();
          onClose();
        }}
      >
        {menu.isWrapped ? <Check size={14} /> : <WrapText size={14} />}
        <span>{menu.isWrapped ? "Unwrap Text" : "Wrap / Expand Text"}</span>
      </button>
    </div>
  );
}
