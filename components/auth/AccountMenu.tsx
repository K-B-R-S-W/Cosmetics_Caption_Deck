"use client";
import React, { useEffect, useRef, useState } from "react";
import { ThemeToggle } from "../theme/ThemeToggle";
import { SignOutButton } from "./SignOutButton";
import { ProviderKeySettings } from "./ProviderKeySettings";
export function AccountMenu({
  userEmail = "Signed-in account",
  signOutAction,
}: {
  userEmail?: string;
  signOutAction?: () => Promise<void | "cancelled">;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const initials =
    userEmail === "Signed-in account"
      ? "CD"
      : userEmail
          .split("@")[0]
          .split(/[._\-\s]+/u)
          .filter(Boolean)
          .slice(0, 2)
          .map((part) => part[0]?.toUpperCase())
          .join("") || "CD";

  useEffect(() => {
    if (!menuOpen) return;
    const first = menuRef.current?.querySelector<HTMLElement>(
      "input:not(:disabled), button:not(:disabled)",
    );
    first?.focus();
  }, [menuOpen]);

  function closeMenu() {
    menuButtonRef.current?.focus();
    setMenuOpen(false);
  }

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLElement && event.target.closest("dialog")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [
      ...(menuRef.current?.querySelectorAll<HTMLElement>(
        "input:not(:disabled), button:not(:disabled)",
      ) ?? []),
    ];
    const current = items.indexOf(document.activeElement as HTMLElement);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    items[(current + delta + items.length) % items.length]?.focus();
  }

  return (
    <div className="cd-account-menu-wrap">
      <button
        ref={menuButtonRef}
        type="button"
        className="cd-account-menu-button"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <span aria-hidden="true">{initials}</span>
      </button>
      {menuOpen && (
        <div
          ref={menuRef}
          className="cd-account-menu"
          role="menu"
          aria-label="Account options"
          onKeyDown={handleMenuKeyDown}
        >
          <p className="cd-account-email">{userEmail}</p>
          <div className="cd-account-theme" role="none">
            <span>Theme</span>
            <ThemeToggle size="sm" showIcons />
          </div>
          <ProviderKeySettings />
          <SignOutButton menuItem action={signOutAction} />
        </div>
      )}
    </div>
  );
}
