"use client";
import { useEffect, useRef, type ReactNode, type KeyboardEvent } from "react";

export function EditorMenu({
  label,
  children,
  description,
  ariaLabel,
}: {
  label: ReactNode;
  children: ReactNode;
  description?: string;
  ariaLabel?: string;
}) {
  const root = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const close = () => {
    if (root.current) root.current.open = false;
    trigger.current?.focus();
  };
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node))
        root.current.open = false;
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  const keydown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (root.current) root.current.open = true;
    const items = [
      ...(root.current?.querySelectorAll<HTMLButtonElement>(
        '[role^="menuitem"]:not(:disabled)',
      ) ?? []),
    ];
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const index =
      current < 0 && event.key === "ArrowUp"
        ? items.length - 1
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : (current + (event.key === "ArrowUp" ? -1 : 1) + items.length) %
              items.length;
    items[index]?.focus();
  };
  return (
    <details
      ref={root}
      className="cd-editor-menu"
      onKeyDown={keydown}
      onBlur={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget as Node) &&
          root.current
        )
          root.current.open = false;
      }}
    >
      <summary
        ref={trigger}
        role="button"
        aria-haspopup="menu"
        aria-label={ariaLabel}
        title={description}
        className="cd-btn cd-btn-secondary cd-btn-sm"
      >
        {label}
      </summary>
      <div
        className="cd-editor-menu-items"
        role="menu"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('[role^="menuitem"]'))
            close();
        }}
      >
        {children}
      </div>
    </details>
  );
}
