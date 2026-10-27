import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { ContinueButton } from "@/components/auth/ContinueButton";
import { CONTINUE_COPY } from "@/lib/auth/authPageCopy";
import {
  isPasswordLinkInput,
  isPasswordLinkType,
} from "@/lib/auth/passwordServer";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function ContinuePage({
  searchParams,
}: {
  searchParams: Promise<{
    token_hash?: string | string[];
    type?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const input = { tokenHash: params.token_hash, type: params.type };
  if (!isPasswordLinkInput(input)) {
    const query = new URLSearchParams({ reason: "invalid" });
    if (isPasswordLinkType(params.type)) query.set("purpose", params.type);
    redirect(`/auth/link-error?${query}`);
  }
  return (
    <AuthFrame
      title={CONTINUE_COPY.title}
      description={
        input.type === "invite" ? CONTINUE_COPY.invite : CONTINUE_COPY.recovery
      }
    >
      <form method="post" action="/auth/confirm" className="cd-login-form">
        <input type="hidden" name="token_hash" value={input.tokenHash} />
        <input type="hidden" name="type" value={input.type} />
        <ContinueButton />
        <a href="/login" className="cd-btn cd-btn-ghost cd-btn-md">
          {CONTINUE_COPY.back}
        </a>
      </form>
    </AuthFrame>
  );
}
