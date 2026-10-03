import React from "react";

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  "aria-label": string;
  variant?: "ghost" | "secondary" | "accent";
  size?: "sm" | "md";
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ variant = "ghost", size = "md", children, className = "", ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={`cd-icon-btn cd-icon-btn-${variant} cd-icon-btn-${size} ${className}`}
        {...props}
      >
        {children}
        <style jsx>{`
          .cd-icon-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            border-radius: var(--r-sm);
            border: 1px solid transparent;
            cursor: pointer;
            transition: background-color var(--dur-fast) var(--ease-out),
                        border-color var(--dur-fast) var(--ease-out),
                        color var(--dur-fast) var(--ease-out);
            padding: 0;
            user-select: none;
            outline: none;
          }
          .cd-icon-btn:focus {
            outline: none;
          }
          .cd-icon-btn:focus-visible {
            outline: 2px solid var(--focus-ring);
            outline-offset: 2px;
          }
          .cd-icon-btn:disabled {
            opacity: 0.45;
            cursor: not-allowed;
          }
          .cd-icon-btn-sm {
            width: 32px;
            height: 32px;
          }
          .cd-icon-btn-md {
            width: 40px;
            height: 40px;
          }
          .cd-icon-btn-ghost {
            background-color: transparent;
            color: var(--text-secondary);
          }
          .cd-icon-btn-ghost:hover:not(:disabled) {
            background-color: var(--border-soft);
            color: var(--text-primary);
          }
          .cd-icon-btn-secondary {
            background-color: var(--surface-2);
            border-color: var(--border);
            color: var(--text-primary);
          }
          .cd-icon-btn-secondary:hover:not(:disabled) {
            background-color: var(--surface-3);
            border-color: var(--border-strong);
          }
          .cd-icon-btn-accent {
            background-color: var(--accent-wash);
            border-color: var(--accent);
            color: var(--accent-text);
          }
          .cd-icon-btn-accent:hover:not(:disabled) {
            background-color: var(--accent);
            color: var(--on-accent);
          }
        `}</style>
      </button>
    );
  }
);

IconButton.displayName = "IconButton";
