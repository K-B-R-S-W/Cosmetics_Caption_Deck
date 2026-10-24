"use client";

import { useEffect, useState } from "react";

import {
  runStyleEngineBrowserBenchmark,
  type StyleEngineBenchmarkResult,
} from "@/lib/renderer/styleEngineBenchmark";

export function StyleEngineBenchmarkProbe() {
  const [result, setResult] = useState<StyleEngineBenchmarkResult | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setResult(runStyleEngineBrowserBenchmark());
      } catch {
        setError(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  return <main
    className="cd-state-gallery"
    data-benchmark-status={error ? "error" : result ? "ready" : "running"}
  >
    <h1>Caption style engine benchmark</h1>
    <p>This development-only probe measures cached gradient and glow drawing.</p>
    {error && <p role="alert">The benchmark could not complete.</p>}
    <pre data-benchmark-result>{result ? JSON.stringify(result) : ""}</pre>
  </main>;
}
