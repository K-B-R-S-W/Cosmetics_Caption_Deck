import React from "react";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  icon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "secondary", size = "md", icon, children, className = "", disabled, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled}
        className={`cd-btn cd-btn-${variant} cd-btn-${size} ${className}`}
        {...props}
      >
        {icon && <span className="cd-btn-icon" aria-hidden="true">{icon}</span>}
        {children && <span>{children}</span>}
        <style jsx>{`
          .cd-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: var(--sp-2);
            font-family: var(--font-ui);
            font-weight: 500;
            border-radius: var(--r-sm);
            border: 1px solid transparent;
            cursor: pointer;
            transition: background-color var(--dur-fast) var(--ease-out),
                        border-color var(--dur-fast) var(--ease-out),
                        color var(--dur-fast) var(--ease-out);
            white-space: nowrap;
            text-decoration: none;
            user-select: none;
            min-height: 40px;
            outline: none;
          }
          .cd-btn:focus {
            outline: none;
          }
          .cd-btn:focus-visible {
            outline: 2px solid var(--focus-ring);
            outline-offset: 2px;
          }
          .cd-btn:disabled {
            opacity: 0.55;
            cursor: not-allowed;
            pointer-events: none;
          }
          .cd-btn-primary:disabled {
            background-color: var(--surface-2);
            color: var(--text-disabled);
            border-color: var(--border);
          }
          .cd-btn-sm {
            padding: var(--sp-1) var(--sp-2);
            font-size: var(--fs-caption);
            min-height: 32px;
          }
          .cd-btn-md {
            padding: var(--sp-2) var(--sp-4);
            font-size: var(--fs-body);
            min-height: 40px;
          }
          .cd-btn-lg {
            padding: var(--sp-3) var(--sp-6);
            font-size: var(--fs-h3);
            min-height: 48px;
          }
          .cd-btn-primary {
            background-color: var(--accent);
            color: var(--on-accent);
          }
          .cd-btn-primary:hover:not(:disabled) {
            background-color: var(--accent-hover);
          }
          .cd-btn-primary:active:not(:disabled) {
            background-color: var(--accent-press);
          }
          .cd-btn-secondary {
            background-color: var(--surface-2);
            border-color: var(--border);
            color: var(--text-primary);
          }
          .cd-btn-secondary:hover:not(:disabled) {
            background-color: var(--surface-3);
            border-color: var(--border-strong);
          }
          .cd-btn-ghost {
            background-color: transparent;
            color: var(--text-secondary);
          }
          .cd-btn-ghost:hover:not(:disabled) {
            background-color: var(--border-soft);
            color: var(--text-primary);
          }
          .cd-btn-danger {
            background-color: var(--danger-wash);
            border-color: var(--danger);
            color: var(--danger);
          }
          .cd-btn-danger:hover:not(:disabled) {
            background-color: var(--danger);
            color: var(--canvas);
          }
          .cd-btn-icon {
            display: inline-flex;
            align-items: center;
          }
        `}</style>
      </button>
    );
  }
);

Button.displayName = "Button";
