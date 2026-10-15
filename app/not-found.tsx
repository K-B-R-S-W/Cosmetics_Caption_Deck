import Link from "next/link";

export default function NotFound() {
  return (
    <main className="cd-home">
      <div className="cd-home-hero">
        <h1 className="cd-hero-title">Page not found</h1>
        <p className="cd-hero-subtitle">
          The CaptionDeck page you requested does not exist.
        </p>
        <Link href="/" className="cd-hero-btn cd-hero-btn-secondary">
          Return to CaptionDeck
        </Link>
      </div>
    </main>
  );
}
