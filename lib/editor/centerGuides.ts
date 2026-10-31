export const CENTER_GUIDE_TOLERANCE = 0.005;

export type CenteredGuideAxes = Readonly<{
  horizontal: boolean;
  vertical: boolean;
}>;

const NOT_CENTERED: CenteredGuideAxes = Object.freeze({
  horizontal: false,
  vertical: false,
});

export function centeredGuideAxes(
  placement: Readonly<{ centerX: number; centerY: number }>,
  frame: Readonly<{ width: number; height: number }>,
): CenteredGuideAxes {
  if (frame.width <= 0 || frame.height <= 0) return NOT_CENTERED;
  return {
    horizontal:
      Math.abs(placement.centerX - frame.width / 2) <=
      frame.width * CENTER_GUIDE_TOLERANCE,
    vertical:
      Math.abs(placement.centerY - frame.height / 2) <=
      frame.height * CENTER_GUIDE_TOLERANCE,
  };
}
