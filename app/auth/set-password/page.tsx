import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { SetPasswordForm } from "@/components/auth/SetPasswordForm";
import { requirePageUser } from "@/lib/auth/protectedPage";
import { SET_PASSWORD_COPY } from "@/lib/auth/passwordState";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function SetPasswordPage() {
  const user = await requirePageUser("/auth/set-password");
  return (
    <AuthFrame title={SET_PASSWORD_COPY.inviteTitle}>
      <div className="cd-login-form">
        <p className="cd-login-help">Account: {user.email}</p>
        <SetPasswordForm email={user.email ?? ""} />
      </div>
    </AuthFrame>
  );
}
