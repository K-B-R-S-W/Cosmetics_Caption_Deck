import { notFound } from "next/navigation";

import { LegacyInputGallery } from "@/components/editor/LegacyInputGallery";

export default function LegacyInputPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <LegacyInputGallery />;
}
