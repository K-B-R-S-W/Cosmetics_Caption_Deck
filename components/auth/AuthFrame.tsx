import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { SkipLink } from "@/components/ui/SkipLink";

export function AuthFrame({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <>
      <SkipLink />
      <div className="cd-login-container">
        <div className="cd-login-topbar">
          <ThemeToggle size="sm" />
        </div>
        <main className="cd-login-card-wrap" id="main-content" tabIndex={-1}>
          <div className="cd-login-card">
            <div className="cd-login-header">
              <div className="cd-login-logo">
                {/* The same fixed local asset as login, without inline image styles. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/logo.png"
                  alt="Cosmetics.lk"
                  width={48}
                  height={48}
                  className="cd-login-logo-image"
                />
              </div>
              <h1 className="cd-login-title">{title}</h1>
              {description && <p className="cd-login-sub">{description}</p>}
            </div>
            {children}
          </div>
        </main>
      </div>
    </>
  );
}
