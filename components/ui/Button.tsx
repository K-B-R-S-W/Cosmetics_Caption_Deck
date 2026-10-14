import React from "react";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  icon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = "secondary",
      size = "md",
      icon,
      children,
      className = "",
      disabled,
      ...props
    },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        disabled={disabled}
        className={`cd-btn cd-btn-${variant} cd-btn-${size} ${className}`}
        {...props}
      >
        {icon && (
          <span className="cd-btn-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        {children && <span>{children}</span>}
      </button>
    );
  },
);

Button.displayName = "Button";
