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
    </div>
  );
}
