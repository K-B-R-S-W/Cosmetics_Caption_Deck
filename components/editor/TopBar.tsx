"use client";

import React, { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AccountMenu } from "../auth/AccountMenu";
import { ModalDialog } from "../ui/ModalDialog";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";

export interface TopBarProps {
  projectTitle: string;
  hasCaptions: boolean;
  unsavedProjectChanges?: boolean;
  saveStatus?: React.ReactNode;
  titleError?: string;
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
  hasCaptions,
  unsavedProjectChanges,
  saveStatus,
  titleError,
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
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const titleErrorId = useId();
  const handleProjectsClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (unsavedProjectChanges ?? hasCaptions) {
      event.preventDefault();
      event.currentTarget.focus();
      setLeaving(true);
    }
  };
  return (
    <header className={`cd-topbar${saveStatus ? " cd-owned-topbar" : ""}`}>
      <div className="cd-topbar-left">
        <Link
          href="/projects"
          className="cd-topbar-brand"
          aria-label="Go to projects"
          onClick={handleProjectsClick}
        >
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

        <div
          className={`cd-topbar-title-wrap${saveStatus ? " cd-owned-title" : ""}`}
        >
          <input
            type="text"
            className="cd-topbar-title"
            value={projectTitle}
            onChange={(e) => onTitleChange?.(e.target.value)}
            aria-label="Project title"
            aria-invalid={titleError ? true : undefined}
            aria-describedby={titleError ? titleErrorId : undefined}
          />
          {saveStatus}
          {titleError && (
            <p className="cd-owned-title-error" id={titleErrorId}>
              {titleError}
            </p>
          )}
        </div>
      </div>

      <div className="cd-topbar-center" aria-label="Edit history">
        <div className="cd-topbar-history">
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Undo"
            title="Undo (Ctrl/Cmd+Z)"
            disabled={!canUndo}
            onClick={onUndo}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 7v6h6" />
              <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
            </svg>
          </IconButton>
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Redo"
            title="Redo (Ctrl+Y or Ctrl/Cmd+Shift+Z)"
            disabled={!canRedo}
            onClick={onRedo}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 7v6h-6" />
              <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7" />
            </svg>
          </IconButton>
        </div>
      </div>

      <div className="cd-topbar-right">
        <Link
          href="/projects"
          className="cd-btn cd-btn-ghost cd-btn-sm"
          onClick={handleProjectsClick}
        >
          Projects
        </Link>
        <AccountMenu userEmail={userEmail} />
        <ModalDialog
          isOpen={leaving}
          onClose={() => setLeaving(false)}
          title="Leave editor?"
        >
          <p>
            {unsavedProjectChanges === undefined
              ? "Captions in this editor are not saved. Leave anyway?"
              : "Some changes are not saved yet. Leave anyway?"}
          </p>
          <Button
            variant="primary"
            onClick={() => {
              setLeaving(false);
              router.push("/projects");
            }}
          >
            Leave
          </Button>
          <Button variant="ghost" onClick={() => setLeaving(false)}>
            Stay
          </Button>
        </ModalDialog>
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
