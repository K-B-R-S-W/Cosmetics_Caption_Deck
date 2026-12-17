"use client";
import React, { useEffect, useId, useRef, useState } from "react";
import { DotsIcon } from "./icons";
import styles from "./projects.module.css";

export type ActionMenuItem = {
  label: string;
  onSelect: (trigger: HTMLElement | null) => void;
  disabled?: boolean;
  danger?: boolean;
  hint?: string;
};

export function ActionMenu({ label, items }: { label: string; items: ActionMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const all = [...(menu.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
      const at = all.indexOf(document.activeElement as HTMLElement);
      all[(at + (event.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
    }
  }
  return (
    <div className={styles.menuWrap} data-open={open}>
      <button ref={trigger} type="button" className={styles.menuTrigger} aria-label={label}
        aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <DotsIcon />
      </button>
      <div ref={menu} id={id} className={styles.menu} role="menu" aria-label={label} inert={!open} onKeyDown={onKeyDown}>
        {items.map((item) => (
          <button key={item.label} type="button" role="menuitem" disabled={item.disabled} title={item.hint}
            className={item.danger ? styles.menuItemDanger : styles.menuItem}
            onClick={() => {
              setOpen(false);
              trigger.current?.focus();
              item.onSelect(trigger.current);
            }}>
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}
