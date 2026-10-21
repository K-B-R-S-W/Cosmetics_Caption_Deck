export const STRUCTURAL_NUMBER_TOLERANCE = 1e-6;

function numbersEqual(left: number, right: number, tolerance: number): boolean {
  if (Object.is(left, right)) return true;
  if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
  return Math.abs(left - right) <= tolerance * Math.max(1, Math.abs(left), Math.abs(right));
}

/**
 * Canonical structural comparison for small caption configuration objects.
 * Object key insertion order is ignored, arrays remain ordered, and finite
 * numbers use a small relative tolerance for slider-derived values.
 */
export function canonicalStructuralEqual(
  left: unknown,
  right: unknown,
  tolerance = STRUCTURAL_NUMBER_TOLERANCE,
): boolean {
  if (typeof left === "number" && typeof right === "number") {
    return numbersEqual(left, right, tolerance);
  }
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => canonicalStructuralEqual(value, right[index], tolerance));
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).sort();
  const rightKeys = Object.keys(rightRecord).sort();
  return leftKeys.length === rightKeys.length &&
    leftKeys.every((key, index) =>
      key === rightKeys[index] &&
      canonicalStructuralEqual(leftRecord[key], rightRecord[key], tolerance),
    );
}
