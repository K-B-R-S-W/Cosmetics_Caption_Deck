import React from "react";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, helperText, id, className = "", ...props }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

    return (
      <div className={`cd-input-group ${className}`}>
        {label && (
          <label htmlFor={inputId} className="cd-input-label">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={`cd-input-field ${error ? "cd-input-error" : ""}`}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? `${inputId}-error` : helperText ? `${inputId}-helper` : undefined}
          {...props}
        />
        {error && (
          <span id={`${inputId}-error`} className="cd-input-msg cd-input-error-msg" role="alert">
            {error}
          </span>
        )}
        {!error && helperText && (
          <span id={`${inputId}-helper`} className="cd-input-msg cd-input-helper-msg">
            {helperText}
          </span>
        )}
        <style jsx>{`
          .cd-input-group {
            display: flex;
            flex-direction: column;
            gap: var(--sp-1);
            width: 100%;
          }
          .cd-input-label {
            font-size: var(--fs-caption);
            font-weight: 500;
            color: var(--text-secondary);
          }
          .cd-input-field {
            font-family: var(--font-ui);
            font-size: var(--fs-body);
            background-color: var(--input);
            color: var(--text-primary);
            border: 1px solid var(--border);
            border-radius: var(--r-sm);
            padding: var(--sp-2) var(--sp-3);
            min-height: 40px;
            outline: none;
            transition: border-color var(--dur-fast) var(--ease-out),
                        box-shadow var(--dur-fast) var(--ease-out);
            width: 100%;
          }
          .cd-input-field:focus {
            border-color: var(--accent);
            box-shadow: 0 0 0 1px var(--accent);
          }
          .cd-input-error {
            border-color: var(--danger);
          }
          .cd-input-error:focus {
            border-color: var(--danger);
            box-shadow: 0 0 0 1px var(--danger);
          }
          .cd-input-msg {
            font-size: var(--fs-caption);
          }
          .cd-input-error-msg {
            color: var(--danger);
          }
          .cd-input-helper-msg {
            color: var(--text-tertiary);
          }
        `}</style>
      </div>
    );
  }
);

Input.displayName = "Input";
