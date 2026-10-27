import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { RESET_PASSWORD_COPY } from "@/lib/auth/passwordState";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function ForgotPasswordPage() {
  return (
    <AuthFrame
      title={RESET_PASSWORD_COPY.title}
      description={RESET_PASSWORD_COPY.description}
    >
      <ForgotPasswordForm />
    </AuthFrame>
  );
}
