import { notFound } from "next/navigation";

import { StyleEngineBenchmarkProbe } from "@/components/editor/StyleEngineBenchmarkProbe";

export default function StyleEngineBenchmarkPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <StyleEngineBenchmarkProbe />;
}
