import React from "react";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  name: string;
  size?: "sm" | "md";
  className?: string;
  ariaLabel?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  name,
  size = "md",
  className = "",
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div
      className={`cd-seg-ctrl cd-seg-ctrl-${size} ${className}`}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const isSelected = opt.value === value;
        const optId = `${name}-${opt.value}`;
        return (
          <label
            key={opt.value}
            htmlFor={optId}
            className={`cd-seg-btn ${isSelected ? "cd-seg-selected" : ""}`}
          >
            <input
              type="radio"
              id={optId}
              name={name}
              value={opt.value}
              checked={isSelected}
              onChange={() => onChange(opt.value)}
              className="cd-seg-input"
            />
            {opt.icon && <span className="cd-seg-icon">{opt.icon}</span>}
            <span>{opt.label}</span>
          </label>
        );
      })}
      <style jsx>{`
        .cd-seg-ctrl {
          display: inline-flex;
          background-color: var(--surface-1);
          border: 1px solid var(--border);
          border-radius: var(--r-sm);
          padding: 2px;
          gap: 2px;
          user-select: none;
        }
        .cd-seg-ctrl-sm {
          height: 32px;
          font-size: var(--fs-caption);
        }
        .cd-seg-ctrl-md {
          height: 40px;
          font-size: var(--fs-body);
        }
        .cd-seg-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: var(--sp-1);
          padding: 0 var(--sp-3);
          border-radius: calc(var(--r-sm) - 2px);
          cursor: pointer;
          color: var(--text-secondary);
          transition: background-color var(--dur-fast) var(--ease-out),
                      color var(--dur-fast) var(--ease-out);
          font-family: var(--font-ui);
          font-weight: 500;
          height: 100%;
        }
        .cd-seg-btn:hover:not(.cd-seg-selected) {
          color: var(--text-primary);
          background-color: var(--border-soft);
        }
        .cd-seg-selected {
          background-color: var(--surface-3);
          color: var(--accent-text);
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
        }
        .cd-seg-input {
          position: absolute;
          opacity: 0;
          pointer-events: none;
          width: 0;
          height: 0;
        }
        .cd-seg-input:focus-visible + * {
          outline: 2px solid var(--focus-ring);
          outline-offset: 2px;
        }
        .cd-seg-icon {
          display: inline-flex;
          align-items: center;
        }
      `}</style>
    </div>
  );
}
