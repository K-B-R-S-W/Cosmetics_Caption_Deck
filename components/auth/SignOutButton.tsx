"use client";

import { useState } from "react";

import { signOut } from "@/app/auth/actions";
import { Button } from "@/components/ui/Button";

type SignOutButtonProps = {
  action?: () => Promise<never | void>;
};

export function SignOutButton({ action = signOut }: SignOutButtonProps) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleSignOut() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      await action();
    } catch {
      setPending(false);
      setFailed(true);
    }
  }

  return (
    <div className="cd-signout-wrap">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={handleSignOut}
        disabled={pending}
      >
        {pending ? "Signing out…" : "Sign out"}
      </Button>
      {failed && (
        <span className="cd-signout-error" role="status">
          Sign-out could not be completed. Try again.
        </span>
      )}
    </div>
  );
}
