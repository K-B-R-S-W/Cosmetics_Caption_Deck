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
    </div>
  );
}
