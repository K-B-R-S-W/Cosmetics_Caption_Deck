"use client";

import { useEffect, useState } from "react";

import {
  runLegacyBrowserBenchmark,
  type LegacyBenchmarkResult,
} from "@/lib/legacyFonts/benchmark";

export function LegacyBenchmarkProbe() {
  const [result, setResult] = useState<LegacyBenchmarkResult | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void runLegacyBrowserBenchmark()
      .then((next) => { if (active) setResult(next); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);

  return (
    <main
      className="cd-state-gallery"
      data-benchmark-status={error ? "error" : result ? "ready" : "running"}
    >
      <h1>Phase 3A legacy rendering benchmark</h1>
      <p>This development-only probe measures Unicode source text through both render paths.</p>
      {error && <p role="alert">The benchmark could not complete.</p>}
      <pre data-benchmark-result>{result ? JSON.stringify(result) : ""}</pre>
    </main>
  );
}
