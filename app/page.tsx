import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AuthenticationRequiredError,
  requireVerifiedUser,
} from "@/lib/auth/session";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { SkipLink } from "@/components/ui/SkipLink";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let signedIn = false;
  try {
    await requireVerifiedUser();
    signedIn = true;
  } catch (error) {
    if (!(error instanceof AuthenticationRequiredError)) throw error;
  }
  if (signedIn) redirect("/projects");
  return (
    <>
      <SkipLink />
      <main className="cd-home" id="main-content" tabIndex={-1}>
        <header className="cd-home-header">
          <div className="cd-home-brand">
            {/* A fixed local brand asset avoids next/image's CSP-incompatible inline style. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/logo.png"
              alt="Cosmetics.lk Logo"
              width={36}
              height={36}
              className="cd-home-logo"
            />
            <span className="cd-home-title">CaptionDeck</span>
          </div>
          <ThemeToggle />
        </header>

        <div className="cd-home-hero">
          <h1 className="cd-hero-title">Cosmetics.lk CaptionDeck</h1>
          <p className="cd-hero-subtitle">
            Internal caption-production tool for short vertical videos with
            mixed Sinhala &amp; English speech.
          </p>
          <div className="cd-hero-actions">
            <Link href="/login" className="cd-hero-btn cd-hero-btn-primary">
              Sign In
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}
