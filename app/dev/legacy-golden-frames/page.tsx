import { notFound } from "next/navigation";

import { LegacyGoldenFramesGallery } from "@/components/editor/LegacyGoldenFramesGallery";

export default function LegacyGoldenFramesPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <LegacyGoldenFramesGallery />;
}
