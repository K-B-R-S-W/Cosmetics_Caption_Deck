import { notFound } from "next/navigation";
import { LoginForm } from "@/components/auth/LoginForm";
import type { LoginFailureState } from "@/lib/auth/loginState";

const states: Array<{
  label: string;
  state: Extract<
    LoginFailureState,
    "invalid-credentials" | "rate-limited" | "network-error"
  >;
}> = [
  { label: "Invalid credentials", state: "invalid-credentials" },
  { label: "Rate limited", state: "rate-limited" },
  { label: "Network error", state: "network-error" },
];

export default function LoginStatesPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="cd-login-states-page">
      <header className="cd-login-states-header">
        <h1>Login failure states</h1>
        <p>Development-only visual review surface.</p>
      </header>
      <div className="cd-login-states-grid">
        {states.map(({ label, state }) => (
          <section className="cd-login-state-card" key={state}>
            <h2>{label}</h2>
            <LoginForm initialState={state} />
          </section>
        ))}
      </div>
    </main>
  );
}
