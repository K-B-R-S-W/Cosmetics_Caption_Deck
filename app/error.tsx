"use client";

import { RuntimeErrorView } from "@/components/errors/RuntimeErrorView";

export default function ErrorPage({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <RuntimeErrorView retry={retry} />;
}
