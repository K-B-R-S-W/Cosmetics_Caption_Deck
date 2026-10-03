import React from "react";

export interface TabItem {
  id: string;
  label: string;
  badge?: string | number;
}

export interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  className?: string;
}

export function Tabs({ items, activeId, onChange, ariaLabel, className = "" }: TabsProps) {
  return (
    <div className={`cd-tabs-bar ${className}`} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={isActive}
            aria-controls={`panel-${item.id}`}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={`cd-tab-item ${isActive ? "cd-tab-active" : ""}`}
          >
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className="cd-tab-badge">{item.badge}</span>
            )}
          </button>
        );
      })}
      <style jsx>{`
        .cd-tabs-bar {
          display: flex;
          align-items: center;
          gap: var(--sp-1);
          border-bottom: 1px solid var(--border);
          overflow-x: auto;
          scrollbar-width: none;
          -ms-overflow-style: none;
          width: 100%;
          flex-shrink: 0;
        }
        .cd-tabs-bar::-webkit-scrollbar {
          display: none;
        }
        .cd-tab-item {
          display: inline-flex;
          align-items: center;
          gap: var(--sp-1);
          padding: var(--sp-2) var(--sp-2);
          background: transparent;
          border: none;
          border-bottom: 2px solid transparent;
          color: var(--text-secondary);
          font-family: var(--font-ui);
          font-size: var(--fs-body);
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          transition: color var(--dur-fast) var(--ease-out),
                      border-color var(--dur-fast) var(--ease-out);
          min-height: 40px;
        }
        .cd-tab-item:hover {
          color: var(--text-primary);
        }
        .cd-tab-active {
          color: var(--accent-text);
          border-bottom-color: var(--accent);
        }
        .cd-tab-badge {
          font-size: var(--fs-caption);
          padding: 1px 6px;
          border-radius: var(--r-sm);
          background-color: var(--surface-2);
          color: var(--text-tertiary);
        }
        .cd-tab-active .cd-tab-badge {
          background-color: var(--accent-wash);
          color: var(--accent-text);
        }
      `}</style>
    </div>
  );
}
