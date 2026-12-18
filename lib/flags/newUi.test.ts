import { expect, it } from "vitest";
import { isNewUiEnabled } from "./newUi";

it.each([
  [undefined, true],
  ["", true],
  ["true", true],
  ["1", true],
  ["false", false],
  [" False ", false],
  ["0", false],
])("NEW_UI_ENABLED=%s -> %s", (value, expected) => {
  expect(isNewUiEnabled({ NEW_UI_ENABLED: value })).toBe(expected);
});
