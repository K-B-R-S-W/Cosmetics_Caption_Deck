import React from "react";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "surface-1" | "surface-2" | "surface-3";
  selected?: boolean;
}

export function Card({
  variant = "surface-2",
  selected = false,
  children,
  className = "",
  ...props
}: CardProps) {
  return (
    <div
      className={`cd-card cd-card-${variant} ${selected ? "cd-card-selected" : ""} ${className}`}
      {...props}
    >
      {children}
      <style jsx>{`
        .cd-card {
          border-radius: var(--r-md);
          border: 1px solid var(--border);
          padding: var(--sp-4);
          transition: border-color var(--dur-fast) var(--ease-out),
                      box-shadow var(--dur-fast) var(--ease-out);
        }
        .cd-card-surface-1 {
          background-color: var(--surface-1);
        }
        .cd-card-surface-2 {
          background-color: var(--surface-2);
        }
        .cd-card-surface-3 {
          background-color: var(--surface-3);
        }
        .cd-card-selected {
          border-color: var(--accent);
          background-color: var(--accent-wash);
        }
      `}</style>
    </div>
  );
}
