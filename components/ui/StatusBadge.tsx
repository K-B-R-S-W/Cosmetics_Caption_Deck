import React from "react";

export interface StatusBadgeProps {
  status: "success" | "warning" | "danger" | "info" | "neutral";
  label: string;
  icon?: React.ReactNode;
  className?: string;
}

export function StatusBadge({ status, label, icon, className = "" }: StatusBadgeProps) {
  return (
    <span className={`cd-status cd-status-${status} ${className}`}>
      {icon && <span className="cd-status-icon">{icon}</span>}
      <span className="cd-status-label">{label}</span>
      <style jsx>{`
        .cd-status {
          display: inline-flex;
          align-items: center;
          gap: var(--sp-1);
          font-family: var(--font-ui);
          font-size: var(--fs-caption);
          font-weight: 500;
          padding: 2px var(--sp-2);
          border-radius: var(--r-sm);
          border: 1px solid transparent;
        }
        .cd-status-icon {
          display: inline-flex;
          align-items: center;
        }
        .cd-status-success {
          background-color: rgba(127, 179, 138, 0.14);
          border-color: var(--success);
          color: var(--success);
        }
        .cd-status-warning {
          background-color: var(--warning-wash);
          border-color: var(--warning);
          color: var(--warning);
        }
        .cd-status-danger {
          background-color: var(--danger-wash);
          border-color: var(--danger);
          color: var(--danger);
        }
        .cd-status-info {
          background-color: rgba(134, 175, 207, 0.14);
          border-color: var(--info);
          color: var(--info);
        }
        .cd-status-neutral {
          background-color: var(--surface-2);
          border-color: var(--border);
          color: var(--text-secondary);
        }
      `}</style>
    </span>
  );
}
