import { LoginForm } from "@/components/auth/LoginForm";
import { ThemeToggle } from "@/components/theme/ThemeToggle";

export default function LoginPage() {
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

          <LoginForm />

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
