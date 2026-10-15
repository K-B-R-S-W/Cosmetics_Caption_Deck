import React, { useId } from "react";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  endAdornment?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      error,
      helperText,
      endAdornment,
      id,
      className = "",
      "aria-describedby": ariaDescribedBy,
      ...props
    },
    ref,
  ) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const descriptionIds = [
      ariaDescribedBy,
      error ? `${inputId}-error` : undefined,
      !error && helperText ? `${inputId}-helper` : undefined,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <div className={`cd-input-group ${className}`}>
        {label && (
          <label htmlFor={inputId} className="cd-input-label">
            {label}
          </label>
        )}
        <div className="cd-input-control">
          <input
            ref={ref}
            id={inputId}
            className={`cd-input-field ${error ? "cd-input-error" : ""} ${endAdornment ? "cd-input-field-has-end-adornment" : ""}`}
            aria-invalid={error ? "true" : undefined}
            aria-describedby={descriptionIds || undefined}
            {...props}
          />
          {endAdornment && (
            <div className="cd-input-end-adornment">{endAdornment}</div>
          )}
        </div>
        {error && (
          <span
            id={`${inputId}-error`}
            className="cd-input-msg cd-input-error-msg"
            role="alert"
          >
            {error}
          </span>
        )}
        {!error && helperText && (
          <span
            id={`${inputId}-helper`}
            className="cd-input-msg cd-input-helper-msg"
          >
            {helperText}
          </span>
        )}
      </div>
    );
  },
);

Input.displayName = "Input";
