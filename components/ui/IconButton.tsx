import React from "react";

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  "aria-label": string;
  variant?: "ghost" | "secondary" | "accent";
  size?: "sm" | "md";
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    { variant = "ghost", size = "md", children, className = "", ...props },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        className={`cd-icon-btn cd-icon-btn-${variant} cd-icon-btn-${size} ${className}`}
        {...props}
      >
        {children}
      </button>
    );
  },
);

IconButton.displayName = "IconButton";
