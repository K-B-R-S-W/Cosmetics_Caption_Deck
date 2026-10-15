import React, { useId, useRef } from "react";

export interface TabItem {
  id: string;
  label: string;
  badge?: string | number;
}

export interface TabPanelContext {
  activeItem: TabItem;
  panelId: string;
  labelledBy: string;
}

export interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  className?: string;
  children?: (context: TabPanelContext) => React.ReactNode;
}

export function Tabs({
  items,
  activeId,
  onChange,
  ariaLabel,
  className = "",
  children,
}: TabsProps) {
  const idBase = useId();
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const activeItem = items.find((item) => item.id === activeId) ?? items[0];

  function tabId(id: string) {
    return `${idBase}-tab-${id}`;
  }

  function panelId(id: string) {
    return `${idBase}-panel-${id}`;
  }

  function selectAndFocus(index: number) {
    const item = items[index];
    if (!item) return;
    onChange(item.id);
    tabRefs.current.get(item.id)?.focus();
  }

  function handleKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % items.length;
    if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + items.length) % items.length;
    }
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = items.length - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    selectAndFocus(nextIndex);
  }

  if (!activeItem) return null;

  return (
    <>
      <div
        className={`cd-tabs-bar ${className}`}
        role="tablist"
        aria-label={ariaLabel}
      >
        {items.map((item, index) => {
          const isActive = item.id === activeItem.id;
          return (
            <button
              key={item.id}
              ref={(element) => {
                if (element) tabRefs.current.set(item.id, element);
                else tabRefs.current.delete(item.id);
              }}
              role="tab"
              id={tabId(item.id)}
              aria-selected={isActive}
              aria-controls={panelId(item.id)}
              tabIndex={isActive ? 0 : -1}
              onClick={() => onChange(item.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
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
      {children?.({
        activeItem,
        panelId: panelId(activeItem.id),
        labelledBy: tabId(activeItem.id),
      })}
    </>
  );
}
