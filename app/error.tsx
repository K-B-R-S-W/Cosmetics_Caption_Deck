"use client";

import { RuntimeErrorView } from "@/components/errors/RuntimeErrorView";
import { useEffect } from "react";
import { reportClientException } from "@/lib/monitoring/client";

export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => { reportClientException("error_boundary", error); }, [error]);
  return <RuntimeErrorView retry={retry} />;
}
