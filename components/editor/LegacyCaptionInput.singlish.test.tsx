// @vitest-environment jsdom
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LegacyCaptionInput } from "./LegacyCaptionInput";

afterEach(cleanup);

function Host({ singlish }: { singlish: boolean }) {
  const [value, setValue] = useState("");
  return <LegacyCaptionInput value={value} legacyMode={false} singlish={singlish} ariaLabel="Caption" onCommit={setValue} />;
}
function type(input: HTMLElement, text: string) {
  const el = input as HTMLInputElement;
  let current = el.value;
  for (const ch of text) {
    current += ch;
    fireEvent.change(el, { target: { value: current } });
    current = el.value;
  }
}

describe("Singlish typing in a caption", () => {
  it("turns each finished word into Sinhala", () => {
    render(<Host singlish />);
    const input = screen.getByLabelText("Caption") as HTMLInputElement;
    type(input, "mama ayubowan ");
    expect(input.value).toBe("මම ආයුබෝවන් ");
  });
  it("converts the last word when the caption loses focus", () => {
    render(<Host singlish />);
    const input = screen.getByLabelText("Caption") as HTMLInputElement;
    type(input, "mama");
    fireEvent.blur(input);
    expect(input.value).toBe("මම");
  });
  it("types plain English when Singlish is off", () => {
    render(<Host singlish={false} />);
    const input = screen.getByLabelText("Caption") as HTMLInputElement;
    type(input, "mama ");
    expect(input.value).toBe("mama ");
  });
});
