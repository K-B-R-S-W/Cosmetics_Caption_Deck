import { notFound } from "next/navigation";

import { FontReviewGallery } from "@/components/editor/FontReviewGallery";

export default function FontReviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <FontReviewGallery />;
}
