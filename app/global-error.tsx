"use client";

import "@/lib/design/tokens.css";
import "@/components/ui/styles.css";
import "@/app/styles.css";
import { RuntimeErrorView } from "@/components/errors/RuntimeErrorView";
import { useEffect } from "react";
import { reportClientException } from "@/lib/monitoring/client";

export function GlobalErrorContent({ retry }: { retry: () => void }) {
  return <RuntimeErrorView retry={retry} />;
}

export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => { reportClientException("error_boundary", error); }, [error]);
  return (
    <html lang="en">
      <head>
        <title>CaptionDeck error</title>
      </head>
      <body>
        <GlobalErrorContent retry={retry} />
      </body>
    </html>
  );
}
