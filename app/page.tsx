"use client";

import Link from "next/link";
import Image from "next/image";
import { ThemeToggle } from "@/components/theme/ThemeToggle";

export default function HomePage() {
  return (
    <main className="cd-home">
      <header className="cd-home-header">
        <div className="cd-home-brand">
          <Image
            src="/brand/logo.png"
            alt="Cosmetics.lk Logo"
            width={36}
            height={36}
            priority
          />
          <span className="cd-home-title">CaptionDeck</span>
        </div>
        <ThemeToggle />
      </header>

      <div className="cd-home-hero">
        <h1 className="cd-hero-title">Cosmetics.lk CaptionDeck</h1>
        <p className="cd-hero-subtitle">
          Internal caption-production tool for short vertical videos with mixed Sinhala &amp; English speech.
        </p>
        <div className="cd-hero-actions">
          <Link href="/login" className="cd-hero-btn cd-hero-btn-primary">
            Sign In
          </Link>
          <Link href="/editor" className="cd-hero-btn cd-hero-btn-secondary">
            Open Editor Workspace
          </Link>
        </div>
      </div>

      <style jsx>{`
        .cd-home {
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          background-color: var(--canvas);
        }
        .cd-home-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: var(--sp-4) var(--sp-6);
          border-bottom: 1px solid var(--border-soft);
        }
        .cd-home-brand {
          display: flex;
          align-items: center;
          gap: var(--sp-3);
        }
        .cd-home-title {
          font-size: var(--fs-h3);
          font-weight: 600;
          color: var(--text-primary);
        }
        .cd-home-hero {
          flex: 1;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: var(--sp-8) var(--sp-4);
          text-align: center;
          max-width: 600px;
          margin: 0 auto;
        }
        .cd-hero-title {
          font-size: var(--fs-h1);
          font-weight: 700;
          color: var(--text-primary);
          margin: 0 0 var(--sp-3) 0;
        }
        .cd-hero-subtitle {
          font-size: var(--fs-body);
          color: var(--text-secondary);
          line-height: 1.6;
          margin: 0 0 var(--sp-6) 0;
        }
        .cd-hero-actions {
          display: flex;
          gap: var(--sp-4);
          flex-wrap: wrap;
          justify-content: center;
        }
        .cd-hero-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 44px;
          padding: 0 var(--sp-6);
          border-radius: var(--r-sm);
          font-family: var(--font-ui);
          font-weight: 500;
          font-size: var(--fs-body);
          text-decoration: none;
          transition: background-color var(--dur-fast) var(--ease-out),
                      border-color var(--dur-fast) var(--ease-out),
                      color var(--dur-fast) var(--ease-out);
        }
        .cd-hero-btn-primary {
          background-color: var(--accent);
          color: var(--on-accent);
        }
        .cd-hero-btn-primary:hover {
          background-color: var(--accent-hover);
        }
        .cd-hero-btn-secondary {
          background-color: var(--surface-2);
          border: 1px solid var(--border);
          color: var(--text-primary);
        }
        .cd-hero-btn-secondary:hover {
          background-color: var(--surface-3);
          border-color: var(--border-strong);
        }
      `}</style>
    </main>
  );
}
