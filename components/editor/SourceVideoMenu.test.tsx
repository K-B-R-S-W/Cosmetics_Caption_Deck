// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SourceVideoMenu } from "./SourceVideoMenu";
afterEach(cleanup);
Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
  configurable: true,
  value() {
    this.open = true;
  },
});
Object.defineProperty(HTMLDialogElement.prototype, "close", {
  configurable: true,
  value() {
    this.open = false;
  },
});
it("changes video using the supplied existing handler", () => {
  const change = vi.fn();
  render(<SourceVideoMenu change={change} remove={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Video attached" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Change video" }));
  expect(change).toHaveBeenCalledOnce();
  expect(
    screen.getByRole("menu", { hidden: true }).closest("details"),
  ).not.toHaveAttribute("open");
});
it("requires confirmation to remove; Cancel preserves media and returns focus", () => {
  const remove = vi.fn();
  render(<SourceVideoMenu change={vi.fn()} remove={remove} />);
  const trigger = screen.getByRole("button", { name: "Video attached" });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("menuitem", { name: "Remove video" }));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Remove video?" })).getByRole(
      "button",
      { name: "Cancel" },
    ),
  );
  expect(remove).not.toHaveBeenCalled();
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("menuitem", { name: "Remove video" }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Remove video?" })).getByRole(
      "button",
      { name: "Remove video" },
    ),
  );
  expect(remove).toHaveBeenCalledOnce();
});
it.each([true, false])(
  "exposes legacy access only under the existing condition: %s",
  (legacy) => {
    const forget = vi.fn();
    render(
      <SourceVideoMenu
        change={vi.fn()}
        remove={vi.fn()}
        forgetLegacy={legacy ? forget : undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Video attached" }));
    if (legacy) {
      fireEvent.click(
        screen.getByRole("menuitem", { name: "Remove old saved access" }),
      );
      expect(forget).toHaveBeenCalledOnce();
    } else
      expect(
        screen.queryByRole("menuitem", { name: "Remove old saved access" }),
      ).not.toBeInTheDocument();
  },
);
