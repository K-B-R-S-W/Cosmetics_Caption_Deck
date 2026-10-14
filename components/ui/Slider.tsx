import React from "react";

export interface SliderProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type" | "style"
> {
  label?: string;
  displayValue?: string | number;
}

export const Slider = React.forwardRef<HTMLInputElement, SliderProps>(
  (
    {
      label,
      displayValue,
      id,
      className = "",
      min = 0,
      max = 100,
      step = 1,
      value,
      ...props
    },
    ref,
  ) => {
    const sliderId =
      id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

    const numMin = Number(min);
    const numMax = Number(max);
    const numVal = Number(value !== undefined ? value : numMin);
    const sliderPct =
      numMax > numMin
        ? Math.min(
            100,
            Math.max(0, ((numVal - numMin) / (numMax - numMin)) * 100),
          )
        : 0;

    return (
      <div className={`cd-slider-wrap ${className}`}>
        {label && (
          <div className="cd-slider-header">
            <label htmlFor={sliderId} className="cd-slider-label">
              {label}
            </label>
            {displayValue !== undefined && (
              <span className="cd-slider-value">{displayValue}</span>
            )}
          </div>
        )}
        <div className="cd-slider-track">
          <progress
            className="cd-slider-progress"
            max={100}
            value={sliderPct}
            aria-hidden="true"
          />
          <input
            ref={ref}
            type="range"
            id={sliderId}
            min={min}
            max={max}
            step={step}
            value={value}
            className="cd-slider-input"
            {...props}
          />
        </div>
      </div>
    );
  },
);

Slider.displayName = "Slider";
