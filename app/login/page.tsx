import { LoginForm } from "@/components/auth/LoginForm";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { SkipLink } from "@/components/ui/SkipLink";
import {
  AuthenticationRequiredError,
  requireVerifiedUser,
} from "@/lib/auth/session";
import { sanitizeRedirectTarget } from "@/lib/auth/redirectTarget";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

type LoginPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const requestedTarget = Array.isArray(params.next)
    ? params.next[0]
    : params.next;
  const redirectTo = sanitizeRedirectTarget(requestedTarget);
  let alreadySignedIn = false;

  try {
    await requireVerifiedUser();
    alreadySignedIn = true;
  } catch (error) {
    if (!(error instanceof AuthenticationRequiredError)) throw error;
  }

  if (alreadySignedIn) redirect(redirectTo);

  return (
    <div className="cd-login-container">
      <SkipLink />
      <div className="cd-login-topbar">
        <ThemeToggle size="sm" />
      </div>

      <main className="cd-login-card-wrap" id="main-content" tabIndex={-1}>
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

          <LoginForm redirectTo={redirectTo} />

          <p className="cd-login-help">
            <a
              href="/forgot-password"
              className="cd-btn cd-btn-ghost cd-btn-sm"
            >
              Forgot password?
            </a>
          </p>

          <footer className="cd-login-footer">
            <p className="cd-login-help">
              Access is restricted to authorized Cosmetics.lk media staff.
              Contact your administrator if you need access.
            </p>
          </footer>
        </div>
      </main>
    </div>
  );
}
