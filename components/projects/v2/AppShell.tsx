"use client";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { SkipLink } from "@/components/ui/SkipLink";
import { useFocusMode } from "@/components/ui/useFocusMode";
import { MenuIcon, PlusIcon } from "./icons";
import styles from "./projects.module.css";

export type ShellNavItem<T extends string> = {
  value: T;
  label: string;
  icon: React.ReactNode;
};

export function AppShell<T extends string>({
  userEmail, onNewProject, nav, activeNav, onNavigate, children,
}: {
  userEmail: string;
  onNewProject: () => void;
  /** Empty when there is nothing to choose between. */
  nav: ReadonlyArray<ShellNavItem<T>>;
  activeNav: T;
  onNavigate: (value: T) => void;
  children: React.ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  useFocusMode();
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setDrawerOpen(false); opener.current?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);
  return (
    <div className={styles.shell} data-ui="v2" data-drawer={drawerOpen}>
      <SkipLink />
      <aside className={styles.sidebar} id="cd-sidebar">
        <Link className={styles.brand} href="/" aria-label="CaptionDeck home">
          {/* eslint-disable-next-line @next/next/no-img-element -- small static brand asset */}
          <img src="/brand/favicon-192.png" alt="" width={36} height={36} className={styles.brandMark} />
          <span className={styles.label}>CaptionDeck</span>
        </Link>
        <button type="button" className={styles.newButton}
          onClick={() => { setDrawerOpen(false); onNewProject(); }}>
          <PlusIcon /><span className={styles.label}>New project</span>
        </button>
        {nav.length > 0 && (
          <nav aria-label="Filter projects" className={styles.nav}
            data-index={nav.findIndex((item) => item.value === activeNav)}>
            <span className={styles.navThumb} aria-hidden="true" />
            {nav.map((item) => (
              <button key={item.value} type="button" className={styles.navItem}
                aria-pressed={item.value === activeNav}
                onClick={() => { setDrawerOpen(false); onNavigate(item.value); }}>
                {item.icon}<span className={styles.label}>{item.label}</span>
              </button>
            ))}
          </nav>
        )}
        <div className={styles.account}>
          <AccountMenu userEmail={userEmail} label="Account" />
        </div>
      </aside>
      <div className={styles.scrim} aria-hidden="true" onClick={() => setDrawerOpen(false)} />
      <div className={styles.content}>
        <button ref={opener} type="button" className={styles.drawerButton} aria-label="Open menu"
          aria-expanded={drawerOpen} aria-controls="cd-sidebar" onClick={() => setDrawerOpen(true)}>
          <MenuIcon />
        </button>
        {children}
      </div>
    </div>
  );
}
