"use client";

import { useState } from "react";

import { signOut } from "@/app/auth/actions";
import { Button } from "@/components/ui/Button";

type SignOutButtonProps = {
  action?: () => Promise<never | void | "cancelled">;
  menuItem?: boolean;
};

export function SignOutButton({
  action = signOut,
  menuItem = false,
}: SignOutButtonProps) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleSignOut() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      const result = await action();
      if (result === "cancelled") setPending(false);
    } catch {
      setPending(false);
      setFailed(true);
    }
  }

  return (
    <div className="cd-signout-wrap">
      <Button
        type="button"
        variant={menuItem ? "ghost" : "secondary"}
        size="sm"
        onClick={handleSignOut}
        disabled={pending}
        role={menuItem ? "menuitem" : undefined}
        className={menuItem ? "cd-account-menu-signout" : ""}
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
