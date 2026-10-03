export async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;

  try {
    await Promise.all([
      document.fonts.load('700 40px "Noto Sans Sinhala"'),
      document.fonts.load('400 40px "Noto Sans Sinhala"'),
      document.fonts.load('600 16px "Inter"'),
      document.fonts.load('400 16px "Inter"'),
    ]);
  } catch {
    // Non-fatal if environment has partial FontFaceSet API support
  }

  await document.fonts.ready;
}
