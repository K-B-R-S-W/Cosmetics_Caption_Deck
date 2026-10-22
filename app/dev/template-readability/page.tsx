import { notFound } from "next/navigation";

import { TemplateReadabilityGallery } from "@/components/editor/TemplateReadabilityGallery";

export default function TemplateReadabilityPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <TemplateReadabilityGallery />;
}
