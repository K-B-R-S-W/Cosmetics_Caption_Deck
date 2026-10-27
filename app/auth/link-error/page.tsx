import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { LINK_ERROR_COPY } from "@/lib/auth/authPageCopy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function LinkErrorPage({
  searchParams,
}: {
  searchParams: Promise<{
    reason?: string | string[];
    purpose?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const valid =
    (params.reason === "invalid" || params.reason === "network") &&
    (params.purpose === undefined ||
      params.purpose === "recovery" ||
      params.purpose === "invite");
  const network = valid && params.reason === "network";
  const invite = valid && params.purpose === "invite";
  return (
    <AuthFrame title={LINK_ERROR_COPY.title}>
      <div className="cd-login-form">
        <p role="status">
          {network ? LINK_ERROR_COPY.network : LINK_ERROR_COPY.invalid}
        </p>
        {invite && !network ? (
          <p>{LINK_ERROR_COPY.invite}</p>
        ) : (
          <a
            href="/forgot-password"
            className="cd-btn cd-btn-primary cd-btn-md"
          >
            {LINK_ERROR_COPY.request}
          </a>
        )}
        <a href="/login" className="cd-btn cd-btn-ghost cd-btn-md">
          {LINK_ERROR_COPY.back}
        </a>
      </div>
    </AuthFrame>
  );
}
