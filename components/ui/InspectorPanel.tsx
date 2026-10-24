import React from "react";
import { IconButton } from "./IconButton";

export interface InspectorPanelProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  headerAction?: React.ReactNode;
  className?: string;
  id?: string;
  ariaLabelledBy?: string;
  closeOnSmallScreensOnly?: boolean;
}

export function InspectorPanel({
  isOpen,
  onClose,
  title,
  children,
  headerAction,
  className = "",
  id,
  ariaLabelledBy,
  closeOnSmallScreensOnly = false,
}: InspectorPanelProps) {
  if (!isOpen) return null;

  return (
    <aside
      id={id}
      role={ariaLabelledBy ? "tabpanel" : undefined}
      aria-labelledby={ariaLabelledBy}
      className={`cd-inspector-panel ${className}`}
      aria-label={ariaLabelledBy ? undefined : title}
    >
      <div className="cd-inspector-header">
        <h2 className="cd-inspector-title">{title}</h2>
        <div className="cd-inspector-actions">
          {headerAction}
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={`Close ${title} panel`}
            onClick={onClose}
            className={closeOnSmallScreensOnly ? "cd-inspector-mobile-close" : ""}
          >
            ✕
          </IconButton>
        </div>
      </div>
      <div className="cd-inspector-body">{children}</div>
    </aside>
  );
}
