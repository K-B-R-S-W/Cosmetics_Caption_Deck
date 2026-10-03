export interface VerifiedFontFace {
  family: string;
  weight: string;
  status: FontFaceLoadStatus;
}

export async function ensureFontsLoaded(): Promise<VerifiedFontFace[]> {
  if (typeof document === "undefined" || !document.fonts) {
    return [];
  }

  // Trigger loads explicitly for required font faces
  await Promise.all([
    document.fonts.load('700 40px "Noto Sans Sinhala"'),
    document.fonts.load('400 40px "Noto Sans Sinhala"'),
    document.fonts.load('600 16px "Inter"'),
    document.fonts.load('400 16px "Inter"'),
  ]);

  await document.fonts.ready;

  const requiredFamilies = ["Noto Sans Sinhala", "Inter"];
  const verifiedFaces: VerifiedFontFace[] = [];
  const errors: string[] = [];

  for (const family of requiredFamilies) {
    const matched: FontFace[] = [];
    document.fonts.forEach((face) => {
      const cleanFamily = face.family.replace(/^["']|["']$/g, "");
      if (cleanFamily === family) {
        matched.push(face);
      }
    });

    if (matched.length === 0) {
      errors.push(`Required font "${family}" is not registered in document.fonts`);
      continue;
    }

    const loadedFaces = matched.filter((f) => f.status === "loaded");
    if (loadedFaces.length === 0) {
      const statuses = matched.map((f) => `${f.weight}: ${f.status}`).join(", ");
      errors.push(`Required font "${family}" has no loaded faces (statuses: ${statuses})`);
    } else {
      loadedFaces.forEach((f) => {
        verifiedFaces.push({
          family: f.family.replace(/^["']|["']$/g, ""),
          weight: f.weight,
          status: f.status,
        });
      });
    }
  }

  if (errors.length > 0) {
    throw new Error(`Font verification failed: ${errors.join("; ")}`);
  }

  return verifiedFaces;
}
