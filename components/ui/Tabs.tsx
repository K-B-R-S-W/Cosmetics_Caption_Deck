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

export function Tabs({
  items,
  activeId,
  onChange,
  ariaLabel,
  className = "",
}: TabsProps) {
  return (
    <div
      className={`cd-tabs-bar ${className}`}
      role="tablist"
      aria-label={ariaLabel}
    >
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
    </div>
  );
}
