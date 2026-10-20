"use client";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { RegroupMode } from "@/lib/captions";

type GroupingChoice = "auto" | "2" | "3" | "4" | "5";

const OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "2", label: "2" },
  { value: "3", label: "3" },
  { value: "4", label: "4" },
  { value: "5", label: "5" },
] satisfies Array<{ value: GroupingChoice; label: string }>;

function toChoice(mode: RegroupMode | null): GroupingChoice | "" {
  return mode === null ? "" : String(mode) as GroupingChoice;
}

function toMode(choice: GroupingChoice): RegroupMode {
  return choice === "auto" ? choice : Number(choice) as 2 | 3 | 4 | 5;
}

export function WordGroupingControl({
  value,
  disabled = false,
  onChange,
}: Readonly<{
  value: RegroupMode | null;
  disabled?: boolean;
  onChange: (mode: RegroupMode) => void;
}>) {
  return (
    <div className="cd-control-group">
      <span className="cd-control-label">Word grouping</span>
      <SegmentedControl<GroupingChoice | "">
        options={OPTIONS}
        value={toChoice(value)}
        onChange={(choice) => {
          if (choice) onChange(toMode(choice));
        }}
        name="caption-word-grouping"
        size="sm"
        ariaLabel="Word grouping"
        disabled={disabled}
      />
      <p className="cd-panel-desc">
        Regrouping resets cue timing you adjusted by hand. Undo restores it.
      </p>
    </div>
  );
}
