"use client";

import { Button } from "@/components/ui/Button";

export function RuntimeErrorView({ retry }: { retry: () => void }) {
  return (
    <main className="cd-runtime-error">
      <section className="cd-runtime-error-card" role="alert">
        {/* A fixed local asset avoids next/image's CSP-incompatible inline style. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/logo.png"
          alt="Cosmetics.lk"
          width={48}
          height={48}
          className="cd-runtime-error-logo"
        />
        <h1>CaptionDeck needs to reload this view</h1>
        <p>
          Something unexpected interrupted the page. Your original video stays
          on this device.
        </p>
        <Button type="button" variant="primary" onClick={retry}>
          Try again
        </Button>
      </section>
    </main>
  );
}
