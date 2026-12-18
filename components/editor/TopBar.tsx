"use client";
import { isRedirectError } from "next/dist/client/components/redirect-error";

import React, { useId, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AccountMenu } from "../auth/AccountMenu";
import { ModalDialog } from "../ui/ModalDialog";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { signOut } from "@/app/auth/actions";
import type { FlushResult } from "@/lib/projects/projectSaveCoordinator";

export interface TopBarProps {
  /** Replaces the logo with a labelled back link. */
  /** Rendered just before the Export button. */
  modeSwitch?: React.ReactNode;
  backLabel?: string;
  sourceStatusRef?: React.Ref<HTMLDivElement>;
  projectTitle: string;
  hasCaptions: boolean;
  unsavedProjectChanges?: boolean;
  saveStatus?: React.ReactNode;
  titleError?: string;
  flushAndWait?: () => Promise<FlushResult>;
  haltForSignOut?: () => void;
  resumeAfterFailedSignOut?: () => void | Promise<void>;
  onSignOutSuccess?: () => void | Promise<void>;
  onTitleChange?: (title: string) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onExport?: () => void;
  onCancelExport?: () => void;
  isExporting?: boolean;
  canExport?: boolean;
  exportBlockedReason?: string;
  exportProgressText?: string;
  userEmail?: string;
  /** The account menu lives elsewhere (the editor's tool rail). */
  accountElsewhere?: boolean;
  accountTarget?: HTMLElement | null;
}

export function TopBar({
  backLabel,
  modeSwitch,
  sourceStatusRef,
  projectTitle,
  hasCaptions,
  unsavedProjectChanges,
  saveStatus,
  titleError,
  flushAndWait,
  haltForSignOut,
  resumeAfterFailedSignOut,
  onSignOutSuccess,
  onTitleChange,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onExport,
  onCancelExport,
  isExporting = false,
  canExport = false,
  exportBlockedReason,
  exportProgressText,
  userEmail = "Signed-in account",
  accountElsewhere = false,
  accountTarget,
}: TopBarProps) {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leaveMessage, setLeaveMessage] = useState("");
  const attempt = useRef(0);
  const signOutRequest = useRef<{
    resolve: (value: "cancelled" | void) => void;
    reject: (error: unknown) => void;
  } | null>(null);
  const owned = unsavedProjectChanges !== undefined;
  const stay = () => {
    attempt.current++;
    setLeaving(false);
    setSaving(false);
    signOutRequest.current?.resolve("cancelled");
    signOutRequest.current = null;
  };
  const completeSignOut = async () => {
    try { await onSignOutSuccess?.(); } catch { /* Auth already succeeded; local cleanup failure cannot restore the session. */ }
  };
  const finish = async () => {
    attempt.current++;
    if (!signingOut) {
      setLeaving(false);
      router.push("/projects");
      return;
    }
    haltForSignOut?.();
    setLeaving(false);
    try {
      await signOut();
      await completeSignOut();
      signOutRequest.current?.resolve();
    } catch (error) {
      if(isRedirectError(error)){await completeSignOut();throw error;}
      await resumeAfterFailedSignOut?.();
      if (signOutRequest.current) signOutRequest.current.reject(error);
      else {
        setLeaveMessage("Sign-out could not be completed. Try again.");
        setLeaving(true);
      }
    } finally {
      signOutRequest.current = null;
    }
  };
  const saveAndFinish = async () => {
    const token = ++attempt.current;
    setSaving(true);
    let result: FlushResult;
    try {
      result = (await flushAndWait?.()) ?? "failed";
    } catch {
      result = "failed";
    }
    if (token !== attempt.current) return;
    setSaving(false);
    if (result === "saved") {
      await finish();
      return;
    }
    setLeaveMessage(
      result === "timeout"
        ? "Saving timed out. You are still in the editor."
        : result === "composing"
          ? "Finish typing, then try again."
          : "Changes are not saved. You are still in the editor.",
    );
    signOutRequest.current?.resolve("cancelled");
    signOutRequest.current = null;
  };
  const requestSignOut = async (): Promise<void | "cancelled"> => {
    if (!owned || !unsavedProjectChanges) {
      haltForSignOut?.();
      try {
        await signOut();
        await completeSignOut();
        return;
      } catch (error) {
        if(isRedirectError(error)){await completeSignOut();throw error;}
        await resumeAfterFailedSignOut?.();
        throw error;
      }
    }
    setSigningOut(true);
    setLeaveMessage("");
    setLeaving(true);
    return new Promise((resolve, reject) => {
      signOutRequest.current = { resolve, reject };
    });
  };
  const titleErrorId = useId();
  const exportBlockedReasonId = useId();
  const handleProjectsClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (unsavedProjectChanges ?? hasCaptions) {
      event.preventDefault();
      event.currentTarget.focus();
      setSigningOut(false);
      setLeaveMessage("");
      setLeaving(true);
    }
  };
  return (
    <header className={`cd-topbar${saveStatus ? " cd-owned-topbar" : ""}`}>
      <div className="cd-topbar-left">
        <Link
          href="/projects"
          className={backLabel ? "cd-topbar-back" : "cd-topbar-brand"}
          aria-label="Go to projects"
          onClick={handleProjectsClick}
        >
          {backLabel ? (
            <>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
              <span>{backLabel}</span>
            </>
          ) : (
            /* A fixed local brand asset avoids next/image's CSP-incompatible inline style. */
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src="/brand/logo.png"
              alt="Cosmetics.lk"
              width={32}
              height={32}
              className="cd-topbar-logo"
            />
          )}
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
        {sourceStatusRef && <div className="cd-source-header-slot" ref={sourceStatusRef} />}
        {accountElsewhere
          ? (
            <>
              {/* Desktop: the account button lives in the tool rail. Narrow screens have no rail column, so it stays here. */}
              {accountTarget && createPortal(<AccountMenu userEmail={userEmail} signOutAction={requestSignOut} />, accountTarget)}
              <span className="cd-account-narrow"><AccountMenu userEmail={userEmail} signOutAction={requestSignOut} /></span>
            </>
          )
          : <AccountMenu userEmail={userEmail} signOutAction={requestSignOut} />}
        <ModalDialog
          isOpen={leaving}
          onClose={stay}
          title={signingOut ? "Sign out?" : "Leave editor?"}
        >
          <p>
            {unsavedProjectChanges === undefined
              ? "Captions in this editor are not saved. Leave anyway?"
              : signingOut
                ? "Some changes are not saved yet. Sign out anyway?"
                : "Some changes are not saved yet. Leave anyway?"}
          </p>
          {leaveMessage && <p role="status">{leaveMessage}</p>}
          <div className="cd-dialog-actions">
            {owned && (
              <Button
                variant="primary"
                disabled={saving}
                onClick={() => void saveAndFinish()}
              >
                {signingOut ? "Save and sign out" : "Save and leave"}
              </Button>
            )}
            <Button variant="primary" onClick={() => void finish()}>
              {owned
                ? signingOut
                  ? "Sign out anyway"
                  : "Leave anyway"
                : "Leave"}
            </Button>
            <Button variant="ghost" onClick={stay}>
              Stay
            </Button>
          </div>
        </ModalDialog>
        {modeSwitch}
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
          <>
            {!canExport && exportBlockedReason && (
              <span
                className="cd-export-blocked-reason"
                id={exportBlockedReasonId}
              >
                {exportBlockedReason}
              </span>
            )}
            <Button
              variant="primary"
              size="md"
              onClick={onExport}
              disabled={!canExport}
              title={!canExport ? exportBlockedReason : undefined}
              aria-describedby={
                !canExport && exportBlockedReason
                  ? exportBlockedReasonId
                  : undefined
              }
            >
              Export MP4
            </Button>
          </>
        )}
      </div>
    </header>
  );
}
