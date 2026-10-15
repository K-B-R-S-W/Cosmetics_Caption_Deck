"use client";

import { useEffect } from "react";

let clientRenderCount = 0;

const PRIVATE_ERROR_DETAIL =
  "error-probe private database detail https://signed.example.invalid/object?token=secret";

export function ErrorProbe() {
  useEffect(() => {
    if (clientRenderCount === 0) {
      clientRenderCount += 1;
      throw new Error(PRIVATE_ERROR_DETAIL);
    }
  }, []);

  return (
    <main className="cd-runtime-error">
      <section className="cd-runtime-error-card">
        <h1>Error probe recovered</h1>
        <p>The segment rendered successfully after retry.</p>
      </section>
    </main>
  );
}
