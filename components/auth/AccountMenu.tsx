"use client";
import React, { useEffect, useRef, useState } from "react";
import { ThemeToggle } from "../theme/ThemeToggle";
import { SignOutButton } from "./SignOutButton";
import { ProviderKeySettings } from "./ProviderKeySettings";
import styles from "./ProviderKeySettings.module.css";
export function AccountMenu({
  userEmail = "Signed-in account",
  signOutAction,
  label,
}: {
  userEmail?: string;
  /** Visible text next to the avatar, inside the same button. */
  label?: string;
  signOutAction?: () => Promise<void | "cancelled">;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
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
    const first = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(
      "input, button",
    ) ?? []).find(item => !item.matches(":disabled") && !item.closest("dialog"));
    first?.focus();
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || wrapRef.current?.contains(target) || target.closest("dialog")) return;
      setMenuOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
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
        "input, button",
      ) ?? []),
    ].filter(item => !item.matches(":disabled") && !item.closest("dialog"));
    const current = items.indexOf(document.activeElement as HTMLElement);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    items[(current + delta + items.length) % items.length]?.focus();
  }

  return (
    <div className="cd-account-menu-wrap" ref={wrapRef}>
      <button
        ref={menuButtonRef}
        type="button"
        className="cd-account-menu-button"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <span aria-hidden="true" data-avatar="">{initials}</span>
        {label && <span aria-hidden="true">{label}</span>}
      </button>
      {menuOpen && (
        <div
          ref={menuRef}
          className="cd-account-menu"
          role="menu"
          aria-label="Account options"
          onKeyDown={handleMenuKeyDown}
        >
          <ProviderKeySettings
            fallbackHeader={<p className="cd-account-email">{userEmail}</p>}
            menuHeader={<div className={styles.accountHeader}>
              <span className={styles.avatar} aria-hidden="true">{initials}</span>
              <div className={styles.identity}><span className={styles.eyebrow}>Your account</span><span className={styles.email}>{userEmail}</span></div>
            </div>}
          />
          <div className="cd-account-theme" role="none">
            <span>Theme</span>
            <ThemeToggle size="sm" showIcons />
          </div>
          <SignOutButton menuItem action={signOutAction} />
        </div>
      )}
    </div>
  );
}
