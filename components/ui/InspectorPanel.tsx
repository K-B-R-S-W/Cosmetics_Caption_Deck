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
}

export function InspectorPanel({
  isOpen,
  onClose,
  title,
  children,
  headerAction,
  className = "",
  id,
}: InspectorPanelProps) {
  if (!isOpen) return null;

  return (
    <aside
      id={id}
      className={`cd-inspector-panel ${className}`}
      aria-label={title}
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
          >
            ✕
          </IconButton>
        </div>
      </div>
      <div className="cd-inspector-body">{children}</div>
      <style jsx>{`
        .cd-inspector-panel {
          width: 380px;
          min-width: 320px;
          max-width: 440px;
          background-color: var(--surface-1);
          border-left: 1px solid var(--border);
          display: flex;
          flex-direction: column;
          height: 100%;
          overflow: hidden;
          z-index: 10;
        }
        .cd-inspector-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: var(--sp-3) var(--sp-4);
          border-bottom: 1px solid var(--border);
          background-color: var(--surface-1);
          flex-shrink: 0;
        }
        .cd-inspector-title {
          margin: 0;
          font-size: var(--fs-h3);
          font-weight: 600;
          color: var(--text-primary);
        }
        .cd-inspector-actions {
          display: flex;
          align-items: center;
          gap: var(--sp-2);
        }
        .cd-inspector-body {
          flex: 1;
          overflow-y: auto;
          padding: var(--sp-4);
          scrollbar-width: thin;
        }
        @media (max-width: 900px) {
          .cd-inspector-panel {
            width: 100%;
            max-width: 100%;
            border-left: none;
            border-top: 1px solid var(--border);
            height: 45vh;
          }
        }
      `}</style>
    </aside>
  );
}
