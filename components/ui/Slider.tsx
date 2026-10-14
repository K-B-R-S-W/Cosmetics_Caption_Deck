import React from "react";

export interface SliderProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "style"> {
  label?: string;
  displayValue?: string | number;
}

export const Slider = React.forwardRef<HTMLInputElement, SliderProps>(
  ({ label, displayValue, id, className = "", min = 0, max = 100, step = 1, value, ...props }, ref) => {
    const sliderId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

    const numMin = Number(min);
    const numMax = Number(max);
    const numVal = Number(value !== undefined ? value : numMin);
    const sliderPct =
      numMax > numMin
        ? Math.min(100, Math.max(0, ((numVal - numMin) / (numMax - numMin)) * 100))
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
        <style jsx>{`
          .cd-slider-wrap {
            display: flex;
            flex-direction: column;
            gap: var(--sp-1);
            width: 100%;
          }
          .cd-slider-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
          }
          .cd-slider-label {
            font-size: var(--fs-caption);
            font-weight: 500;
            color: var(--text-secondary);
          }
          .cd-slider-value {
            font-size: var(--fs-caption);
            font-variant-numeric: tabular-nums;
            color: var(--text-primary);
          }
          .cd-slider-track {
            position: relative;
            width: 100%;
            height: 24px;
            margin: var(--sp-2) 0;
            display: flex;
            align-items: center;
          }
          .cd-slider-progress {
            position: absolute;
            inset: 8px 0;
            width: 100%;
            height: 8px;
            appearance: none;
            border: 0;
            border-radius: var(--r-full);
            overflow: hidden;
            pointer-events: none;
          }
          .cd-slider-progress::-webkit-progress-bar {
            background: var(--track-bg);
          }
          .cd-slider-progress::-webkit-progress-value {
            background: var(--track-fill);
          }
          .cd-slider-progress::-moz-progress-bar {
            background: var(--track-fill);
          }
          .cd-slider-input {
            -webkit-appearance: none;
            appearance: none;
            position: relative;
            width: 100%;
            height: 24px;
            background: transparent;
            outline: none;
            cursor: pointer;
            margin: 0;
          }
          .cd-slider-input::-webkit-slider-runnable-track {
            height: 8px;
            background: transparent;
          }
          .cd-slider-input::-moz-range-track {
            height: 8px;
            background: transparent;
          }
          .cd-slider-input::-webkit-slider-thumb {
            -webkit-appearance: none;
            appearance: none;
            width: 16px;
            height: 16px;
            border-radius: 50%;
            background: var(--accent);
            cursor: pointer;
            border: 2px solid var(--surface-1);
            box-shadow: var(--shadow-sm);
            transition: transform var(--dur-fast) var(--ease-out);
          }
          .cd-slider-input::-moz-range-thumb {
            width: 16px;
            height: 16px;
            border-radius: 50%;
            background: var(--accent);
            cursor: pointer;
            border: 2px solid var(--surface-1);
            box-shadow: var(--shadow-sm);
            transition: transform var(--dur-fast) var(--ease-out);
          }
          .cd-slider-input::-webkit-slider-thumb:hover {
            transform: scale(1.15);
          }
          .cd-slider-input:focus-visible::-webkit-slider-thumb {
            outline: 2px solid var(--focus-ring);
            outline-offset: 2px;
          }
          .cd-slider-input:focus-visible::-moz-range-thumb {
            outline: 2px solid var(--focus-ring);
            outline-offset: 2px;
          }
        `}</style>
      </div>
    );
  }
);

Slider.displayName = "Slider";
