"use client";

import React, { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "error" | "rate-limited">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setStatus("error");
      setErrorMessage("Please enter both email and password.");
      return;
    }

    setStatus("loading");
    setErrorMessage("");

    setTimeout(() => {
      setStatus("idle");
      router.push("/editor");
    }, 600);
  };

  return (
    <div className="cd-login-container">
      <div className="cd-login-topbar">
        <ThemeToggle size="sm" />
      </div>

      <main className="cd-login-card-wrap">
        <div className="cd-login-card">
          <div className="cd-login-header">
            <div className="cd-login-logo">
              <Image
                src="/brand/logo.png"
                alt="Cosmetics.lk"
                width={48}
                height={48}
                priority
              />
            </div>
            <h1 className="cd-login-title">CaptionDeck</h1>
            <p className="cd-login-sub">Internal caption production for Cosmetics.lk</p>
          </div>

          <form className="cd-login-form" onSubmit={handleSubmit} noValidate>
            {status === "error" && (
              <div className="cd-login-alert cd-alert-error" role="alert">
                <span className="cd-alert-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </span>
                <span>{errorMessage || "Invalid email or password. Please try again."}</span>
              </div>
            )}

            {status === "rate-limited" && (
              <div className="cd-login-alert cd-alert-warning" role="alert">
                <span className="cd-alert-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                </span>
                <span>Too many sign-in attempts. Please wait a moment and try again.</span>
              </div>
            )}

            <Input
              id="login-email"
              type="email"
              label="Email address"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="editor@cosmetics.lk"
              disabled={status === "loading"}
            />

            <div className="cd-password-field-wrap">
              <Input
                id="login-password"
                type={showPassword ? "text" : "password"}
                label="Password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                disabled={status === "loading"}
              />
              <button
                type="button"
                className="cd-toggle-pw-btn"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={0}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={status === "loading"}
              className="cd-login-submit"
            >
              {status === "loading" ? "Signing in…" : "Sign In"}
            </Button>
          </form>

          <footer className="cd-login-footer">
            <p className="cd-login-help">
              Access is restricted to authorized Cosmetics.lk media staff. Contact your administrator if you need account access or a password reset.
            </p>
          </footer>
        </div>
      </main>

      <style jsx>{`
        .cd-login-container {
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          background-color: var(--canvas);
          position: relative;
        }
        .cd-login-topbar {
          display: flex;
          justify-content: flex-end;
          padding: var(--sp-4) var(--sp-6);
        }
        .cd-login-card-wrap {
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: var(--sp-4);
        }
        .cd-login-card {
          width: 100%;
          max-width: 420px;
          background-color: var(--surface-1);
          border: 1px solid var(--border);
          border-radius: var(--r-lg);
          padding: var(--sp-8);
          box-shadow: var(--shadow-md);
        }
        .cd-login-header {
          text-align: center;
          margin-bottom: var(--sp-6);
        }
        .cd-login-logo {
          display: flex;
          justify-content: center;
          margin-bottom: var(--sp-3);
        }
        .cd-login-title {
          font-size: var(--fs-h2);
          font-weight: 700;
          color: var(--text-primary);
          margin: 0 0 var(--sp-1) 0;
        }
        .cd-login-sub {
          font-size: var(--fs-caption);
          color: var(--text-secondary);
          margin: 0;
        }
        .cd-login-form {
          display: flex;
          flex-direction: column;
          gap: var(--sp-4);
        }
        .cd-password-field-wrap {
          position: relative;
        }
        .cd-toggle-pw-btn {
          position: absolute;
          right: var(--sp-3);
          top: 32px;
          background: transparent;
          border: none;
          color: var(--text-tertiary);
          font-family: var(--font-ui);
          font-size: var(--fs-caption);
          cursor: pointer;
          padding: var(--sp-1);
        }
        .cd-toggle-pw-btn:hover {
          color: var(--text-primary);
        }
        .cd-login-alert {
          display: flex;
          align-items: center;
          gap: var(--sp-2);
          padding: var(--sp-3);
          border-radius: var(--r-sm);
          font-size: var(--fs-caption);
        }
        .cd-alert-error {
          background-color: var(--danger-wash);
          border: 1px solid var(--danger);
          color: var(--danger);
        }
        .cd-alert-warning {
          background-color: var(--warning-wash);
          border: 1px solid var(--warning);
          color: var(--warning);
        }
        .cd-login-submit {
          width: 100%;
          margin-top: var(--sp-2);
        }
        .cd-login-footer {
          margin-top: var(--sp-6);
          padding-top: var(--sp-4);
          border-top: 1px solid var(--border-soft);
          text-align: center;
        }
        .cd-login-help {
          font-size: var(--fs-caption);
          color: var(--text-tertiary);
          line-height: 1.5;
          margin: 0;
        }
      `}</style>
    </div>
  );
}
