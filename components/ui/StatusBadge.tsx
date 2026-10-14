import React from "react";

export interface StatusBadgeProps {
  status: "success" | "warning" | "danger" | "info" | "neutral";
  label: string;
  icon?: React.ReactNode;
  className?: string;
}

export function StatusBadge({
  status,
  label,
  icon,
  className = "",
}: StatusBadgeProps) {
  return (
    <span className={`cd-status cd-status-${status} ${className}`}>
      {icon && <span className="cd-status-icon">{icon}</span>}
      <span className="cd-status-label">{label}</span>
    </span>
  );
}
