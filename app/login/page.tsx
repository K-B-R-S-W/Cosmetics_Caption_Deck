"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<
    "idle" | "loading" | "error" | "rate-limited"
  >("idle");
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
              {/* A fixed local brand asset avoids next/image's CSP-incompatible inline style. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/logo.png"
                alt="Cosmetics.lk"
                width={48}
                height={48}
                className="cd-login-logo-image"
              />
            </div>
            <h1 className="cd-login-title">CaptionDeck</h1>
            <p className="cd-login-sub">
              Internal caption production for Cosmetics.lk
            </p>
          </div>

          <form className="cd-login-form" onSubmit={handleSubmit} noValidate>
            {status === "error" && (
              <div className="cd-login-alert cd-alert-error" role="alert">
                <span className="cd-alert-icon" aria-hidden="true">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </span>
                <span>
                  {errorMessage ||
                    "Invalid email or password. Please try again."}
                </span>
              </div>
            )}

            {status === "rate-limited" && (
              <div className="cd-login-alert cd-alert-warning" role="alert">
                <span className="cd-alert-icon" aria-hidden="true">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                </span>
                <span>
                  Too many sign-in attempts. Please wait a moment and try again.
                </span>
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
              Access is restricted to authorized Cosmetics.lk media staff.
              Contact your administrator if you need account access or a
              password reset.
            </p>
          </footer>
        </div>
      </main>
    </div>
  );
}
