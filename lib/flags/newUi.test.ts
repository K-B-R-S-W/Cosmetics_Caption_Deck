import { expect, it } from "vitest";
import { isNewUiEnabled } from "./newUi";

it.each([
  [undefined, false],
  ["", false],
  ["false", false],
  ["1", false],
  ["true", true],
])("NEW_UI_ENABLED=%s -> %s", (value, expected) => {
  expect(isNewUiEnabled({ NEW_UI_ENABLED: value })).toBe(expected);
});
