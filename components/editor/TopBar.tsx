"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { ThemeToggle } from "../theme/ThemeToggle";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";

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
}: TopBarProps) {
  return (
    <header className="cd-topbar">
      <div className="cd-topbar-left">
        <Link href="/" className="cd-topbar-brand" aria-label="Go to home">
          <Image
            src="/brand/logo.png"
            alt="Cosmetics.lk"
            width={32}
            height={32}
            priority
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

        <div className="cd-topbar-history">
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={onUndo}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 7v6h6" />
              <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
            </svg>
          </IconButton>
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Redo"
            disabled={!canRedo}
            onClick={onRedo}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 7v6h-6" />
              <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7" />
            </svg>
          </IconButton>
        </div>
      </div>

      <div className="cd-topbar-right">
        <ThemeToggle size="sm" />
        {isExporting ? (
          <div className="cd-export-status-wrap">
            {exportProgressText && (
              <span className="cd-export-progress-text">{exportProgressText}</span>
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

      <style jsx>{`
        .cd-topbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: var(--sp-2) var(--sp-4);
          background-color: var(--surface-1);
          border-bottom: 1px solid var(--border);
          min-height: 56px;
          gap: var(--sp-4);
          user-select: none;
        }
        .cd-topbar-left {
          display: flex;
          align-items: center;
          gap: var(--sp-3);
          flex: 1;
        }
        .cd-topbar-brand {
          display: flex;
          align-items: center;
          text-decoration: none;
        }
        .cd-topbar-title-wrap {
          max-width: 320px;
          flex: 1;
        }
        .cd-topbar-title {
          font-family: var(--font-ui);
          font-size: var(--fs-body);
          font-weight: 600;
          color: var(--text-primary);
          background: transparent;
          border: 1px solid transparent;
          border-radius: var(--r-sm);
          padding: var(--sp-1) var(--sp-2);
          width: 100%;
          outline: none;
          transition: border-color var(--dur-fast) var(--ease-out);
        }
        .cd-topbar-title:hover {
          border-color: var(--border);
        }
        .cd-topbar-title:focus {
          border-color: var(--accent);
          background-color: var(--input);
        }
        .cd-topbar-history {
          display: flex;
          align-items: center;
          gap: var(--sp-1);
        }
        .cd-topbar-right {
          display: flex;
          align-items: center;
          gap: var(--sp-3);
        }
        .cd-export-status-wrap {
          display: flex;
          align-items: center;
          gap: var(--sp-3);
        }
        .cd-export-progress-text {
          font-size: var(--fs-caption);
          color: var(--text-secondary);
          white-space: nowrap;
        }
      `}</style>
    </header>
  );
}
