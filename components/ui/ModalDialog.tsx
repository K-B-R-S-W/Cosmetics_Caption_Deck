import React, { useEffect, useRef } from "react";
import { IconButton } from "./IconButton";

export interface ModalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  ariaDescribedBy?: string;
  className?: string;
}

export function ModalDialog({
  isOpen,
  onClose,
  title,
  children,
  ariaDescribedBy,
  className = "",
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previouslyFocusedElement = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      previouslyFocusedElement.current = document.activeElement as HTMLElement;
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      if (dialog.open) {
        dialog.close();
      }
      if (previouslyFocusedElement.current) {
        previouslyFocusedElement.current.focus();
      }
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };

    dialog.addEventListener("cancel", handleCancel);
    return () => dialog.removeEventListener("cancel", handleCancel);
  }, [onClose]);

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      className={`cd-dialog ${className}`}
      aria-labelledby="dialog-title"
      aria-describedby={ariaDescribedBy}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="cd-dialog-content">
        <div className="cd-dialog-header">
          <h2 id="dialog-title" className="cd-dialog-title">
            {title}
          </h2>
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Close dialog"
            onClick={onClose}
          >
            ✕
          </IconButton>
        </div>
        <div className="cd-dialog-body">{children}</div>
      </div>
      <style jsx>{`
        .cd-dialog {
          border: 1px solid var(--border-strong);
          border-radius: var(--r-lg);
          background-color: var(--surface-3);
          color: var(--text-primary);
          padding: 0;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
          max-width: 520px;
          width: 90vw;
          margin: auto;
        }
        .cd-dialog::backdrop {
          background-color: rgba(16, 13, 11, 0.7);
          backdrop-filter: blur(2px);
        }
        .cd-dialog-content {
          padding: var(--sp-6);
        }
        .cd-dialog-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: var(--sp-4);
          padding-bottom: var(--sp-2);
          border-bottom: 1px solid var(--border-soft);
        }
        .cd-dialog-title {
          margin: 0;
          font-size: var(--fs-h3);
          font-weight: 600;
          color: var(--text-primary);
        }
        .cd-dialog-body {
          font-size: var(--fs-body);
          color: var(--text-secondary);
        }
      `}</style>
    </dialog>
  );
}
