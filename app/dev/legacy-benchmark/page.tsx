import { notFound } from "next/navigation";

import { LegacyBenchmarkProbe } from "@/components/editor/LegacyBenchmarkProbe";

export default function LegacyBenchmarkPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <LegacyBenchmarkProbe />;
}
