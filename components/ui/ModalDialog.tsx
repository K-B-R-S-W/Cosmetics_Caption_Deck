"use client";

import React, { useCallback, useEffect, useId, useRef } from "react";
import { IconButton } from "./IconButton";

export interface ModalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  ariaDescribedBy?: string;
  className?: string;
  dismissDisabled?: boolean;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
}

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function ModalDialog({
  isOpen,
  onClose,
  title,
  children,
  ariaDescribedBy,
  className = "",
  dismissDisabled = false,
  initialFocusRef,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previouslyFocusedElement = useRef<HTMLElement | null>(null);
  const titleId = `${useId()}-title`;

  const restoreFocus = useCallback(() => {
    const opener = previouslyFocusedElement.current;
    previouslyFocusedElement.current = null;
    if (opener?.isConnected) opener.focus();
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleCancel = (event: Event) => {
      event.preventDefault();
      onClose();
    };
    const handleClose = () => {
      restoreFocus();
      if (isOpen) onClose();
    };

    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);
    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
    };
  }, [isOpen, onClose, restoreFocus]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        previouslyFocusedElement.current = document.activeElement as HTMLElement;
        dialog.showModal();
        queueMicrotask(() => {
          if (!dialog.open) return;
          const firstFocusable =
            initialFocusRef?.current ?? dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
          (firstFocusable ?? dialog).focus();
        });
      }
      return;
    }

    if (dialog.open) dialog.close();
    restoreFocus();
  }, [isOpen, restoreFocus, initialFocusRef]);

  useEffect(
    () => () => {
      const dialog = dialogRef.current;
      if (dialog?.open) dialog.close();
      restoreFocus();
    },
    [restoreFocus],
  );

  function handleKeyDown(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    );
    if (focusable.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={`cd-dialog ${className}`}
      aria-labelledby={titleId}
      aria-describedby={ariaDescribedBy}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onClick={(event) => {
        const dialog = dialogRef.current;
        if (!dialog || event.target !== dialog) return;
        const bounds = dialog.getBoundingClientRect();
        const outside =
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom;
        if (outside) onClose();
      }}
    >
      <div className="cd-dialog-content">
        <div className="cd-dialog-header">
          <h2 id={titleId} className="cd-dialog-title">
            {title}
          </h2>
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Close dialog"
            disabled={dismissDisabled}
            onClick={onClose}
          >
            ✕
          </IconButton>
        </div>
        <div className="cd-dialog-body">{children}</div>
      </div>
    </dialog>
  );
}
