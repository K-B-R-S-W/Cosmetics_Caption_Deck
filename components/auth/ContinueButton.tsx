"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/Button";
import { CONTINUE_COPY } from "@/lib/auth/authPageCopy";

// No credentials or purpose props cross the client boundary.
export function ContinueButton() {
  const { pending } = useFormStatus();
  return (
    <>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        className="cd-login-submit"
        disabled={pending}
      >
        {pending ? CONTINUE_COPY.pending : CONTINUE_COPY.submit}
      </Button>
      {pending && <span role="status">{CONTINUE_COPY.pending}</span>}
    </>
  );
}
