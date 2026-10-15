// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ModalDialog } from "./ModalDialog";

describe("ModalDialog", () => {
  it("uses unique title IDs and matching labels across instances", () => {
    const markup = renderToStaticMarkup(
      <>
        <ModalDialog isOpen={false} onClose={() => undefined} title="First">
          First body
        </ModalDialog>
        <ModalDialog isOpen={false} onClose={() => undefined} title="Second">
          Second body
        </ModalDialog>
      </>,
    );
    document.body.innerHTML = markup;

    const dialogs = Array.from(document.querySelectorAll("dialog"));
    const titleIds = dialogs.map((dialog) => dialog.getAttribute("aria-labelledby"));
    expect(new Set(titleIds).size).toBe(2);
    for (const [index, dialog] of dialogs.entries()) {
      expect(document.getElementById(titleIds[index]!)).not.toBeNull();
      expect(dialog.open).toBe(false);
    }
  });
});
