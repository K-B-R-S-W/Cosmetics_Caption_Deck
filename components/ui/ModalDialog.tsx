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
    </dialog>
  );
}
