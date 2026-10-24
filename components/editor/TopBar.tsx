"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ThemeToggle } from "../theme/ThemeToggle";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { SignOutButton } from "../auth/SignOutButton";

export interface TopBarProps {
  projectTitle: string;
  onTitleChange?: (title: string) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onExport?: () => void;
  onCancelExport?: () => void;
  isExporting?: boolean;
  canExport?: boolean;
  exportProgressText?: string;
  userEmail?: string;
}

export function TopBar({
  projectTitle,
  onTitleChange,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onExport,
  onCancelExport,
  isExporting = false,
  canExport = false,
  exportProgressText,
  userEmail = "Signed-in account",
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const initials = userEmail === "Signed-in account"
    ? "CD"
    : userEmail.split("@")[0].split(/[._\-\s]+/u).filter(Boolean)
      .slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "CD";

  useEffect(() => {
    if (!menuOpen) return;
    const first = menuRef.current?.querySelector<HTMLElement>(
      'input:not(:disabled), button:not(:disabled)',
    );
    first?.focus();
  }, [menuOpen]);

  function closeMenu() {
    menuButtonRef.current?.focus();
    setMenuOpen(false);
  }

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>(
      'input:not(:disabled), button:not(:disabled)',
    ) ?? [])];
    const current = items.indexOf(document.activeElement as HTMLElement);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    items[(current + delta + items.length) % items.length]?.focus();
  }

  return (
    <header className="cd-topbar">
      <div className="cd-topbar-left">
        <Link href="/" className="cd-topbar-brand" aria-label="Go to home">
          {/* A fixed local brand asset avoids next/image's CSP-incompatible inline style. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/logo.png"
            alt="Cosmetics.lk"
            width={32}
            height={32}
            className="cd-topbar-logo"
          />
        </Link>

        <div className="cd-topbar-title-wrap">
          <input
            type="text"
            className="cd-topbar-title"
            value={projectTitle}
            onChange={(e) => onTitleChange?.(e.target.value)}
            aria-label="Project title"
          />
        </div>

      </div>

      <div className="cd-topbar-center" aria-label="Edit history">
        <div className="cd-topbar-history">
          <IconButton variant="ghost" size="sm" aria-label="Undo" title="Undo (Ctrl/Cmd+Z)" disabled={!canUndo} onClick={onUndo}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" /></svg>
          </IconButton>
          <IconButton variant="ghost" size="sm" aria-label="Redo" title="Redo (Ctrl+Y or Ctrl/Cmd+Shift+Z)" disabled={!canRedo} onClick={onRedo}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 7v6h-6" /><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7" /></svg>
          </IconButton>
        </div>
      </div>

      <div className="cd-topbar-right">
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
              <SignOutButton menuItem />
            </div>
          )}
        </div>
        {isExporting ? (
          <div className="cd-export-status-wrap">
            {exportProgressText && (
              <span className="cd-export-progress-text">
                {exportProgressText}
              </span>
            )}
            <Button
              variant="danger"
              size="md"
              onClick={onCancelExport}
              aria-label="Cancel export"
            >
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            variant="primary"
            size="md"
            onClick={onExport}
            disabled={!canExport}
          >
            Export MP4
          </Button>
        )}
      </div>
    </header>
  );
}
