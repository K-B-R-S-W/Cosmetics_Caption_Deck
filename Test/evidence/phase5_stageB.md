# Phase 5 Stage B — Part 1: audit and plan

2026-10-27, Asia/Colombo. Baseline: `29b56e1`, following `d211907`. **AUDIT AND PLAN ONLY; PART 2 NOT IMPLEMENTED.** The only pre-existing workspace change was initially untracked `phase5_after.txt`; it was not opened, modified or staged by this audit. It became staged externally during the audit; that user staging is preserved and excluded from the docs-only commit. Only this new document and the requested short owner-report append to `phase5_stageA.md` change in this part.

`AGENTS.md:1-13` and `CLAUDE.md:1` were read first. Installed Next.js guides consulted: `node_modules/next/dist/docs/01-app/02-guides/authentication.md:1013-1137` (proxy versus data-boundary authorization), `01-app/03-api-reference/04-functions/cookies.md:6-39` (async cookies; writes in handlers/actions), and `01-app/01-getting-started/15-route-handlers.md:15-43` (handler convention, methods and page/handler segment collision). The Supabase skill's security/session guidance informed this audit; its implementation/live-verification workflows are not authorization to execute anything here.

Settled owner defaults: email/password; public registration disabled; no magic-link option or placeholder; Dashboard-only administrator create/invite/disable/recover procedures; no in-app admin console, credits or billing. Reuse the existing branded/tokens composition. All proposed dark/light variants remain **PENDING owner design approval**. The working post-login destination stays `/editor` until Stage 5C supplies `/projects`.

Stage 5A application, parity, 22/22 live passes and continuing transcription are **owner-reported**, not independently verified here. Its post-apply catalog report remains pending owner output as instructed; the existence of an untracked text file is not interpreted as verification evidence.

## 1. Current findings (audit a, c and d)

### Login and plan 10.1/10.2

- `app/login/page.tsx:10-31` is force-dynamic, checks an existing user through `requireVerifiedUser`, catches only auth-required failures and redirects authenticated visitors through `sanitizeRedirectTarget`. The existing logo, CaptionDeck/Cosmetics.lk copy, corner theme control and centered card are at `:33-70`. Its footer still directs all password recovery to the administrator (`:61-65`); there is no recovery link/form or invite completion route.
- `components/auth/LoginForm.tsx:62-102` prevents duplicate submissions, validates, trims email, handles rejected adapters, replaces the route and refreshes only after success. `:105-218` supplies labeled email/password fields, autocomplete, required/disabled states, busy state, linked focusable error summary and password visibility controls. Validation and generic invalid-credential/rate-limit/network messages are in `lib/auth/loginState.ts:27-58,80-107`. These satisfy much of 10.1 already; do not rebuild them or change their labels/IDs/test hooks.
- `app/auth/actions.ts:14-51` performs server-side validation/length bounds and `signInWithPassword`; it sanitizes return targets and maps SDK failures. There is no `resetPasswordForEmail`, `verifyOtp` or password `updateUser` implementation in the account surface. `lib/auth/redirectTarget.ts:1-30` rejects external/protocol-relative URLs, backslashes, controls, malformed escaping and login loops. It currently permits other same-origin paths, including future auth routes; flow-specific final-destination filtering must prevent procedural loops.
- Email/password, generic sign-in failure states, theme, header sign-out and a safe working editor redirect already exist. Missing from Stage 5B: reset request, recovery/invite confirmation and password setting, full recovery states, returned sign-out error handling, current administrator instructions and their tests. Redirect-to-dashboard remains a dependency on 5C, not a broken `/projects` redirect to introduce now. Scope references: `Test/implementation_plan.md:192-199,616-636`.

### Sign-out and test drift

`app/auth/actions.ts:54-57` ignores the returned `{ error }` from local-scope `supabase.auth.signOut`, then redirects. `components/auth/SignOutButton.tsx:17-25,40-45` already catches thrown failures, restores the button and announces generic retry copy. Part 2 should check the returned SDK error and throw a fixed safe error **before** redirecting; retain `scope: local`. Do not include SDK messages, tokens or account identifiers in the exception. Extend tests for returned and thrown errors and successful redirect. The existing component retry test covers thrown errors (`components/auth/SignOutButton.test.tsx`); no redesign is needed.

`components/editor/TopBar.tsx:115-140` conditionally opens the Account menu and renders `<SignOutButton menuItem />`; that button has `role=menuitem` (`SignOutButton.tsx:37`). `tests/auth-live.spec.ts:50` and `tests/login-shell.spec.ts:130` still locate a visible **button** called Sign out without opening the menu. Plan: open the button named `Account menu`, then click the **menuitem** named `Sign out`; retain the subsequent signed-out editor-denial assertions. Neither spec was run.

Also, `tests/login-shell.spec.ts:121-125` expects `/editor?project=abc` after login. Stage 5A now denies malformed/unowned supplied project IDs before rendering (`app/editor/page.tsx:11-31`; `lib/projects/projectAccessServer.ts:13-36`). Preserve the safe query-return test with a harmless target such as `/editor?from=login-test`; keep actual project ownership covered by the existing 5A unit tests. Do not loosen the page guard or add a project service merely to satisfy this stale mock assumption.

### Proxy, cache and CSP

Currently protected: exact `/editor`, `/projects` and `/projects/*`; root and `/login` are public (`lib/supabase/proxy.ts:14-27`). The handler refreshes through `getClaims`, forwards cookies and SDK headers, and adds `private, no-store, max-age=0` plus both CDN no-store headers regardless of refresh (`:39-84`). The authoritative page guard is `lib/auth/protectedPage.ts:7-14`, which uses `getUser` through the existing session helper, redirects only auth-required failures and propagates other failures. These Stage 5A contracts remain the foundation.

Root `proxy.ts:28-59` composes the CSP/nonce with that session helper. The matcher excludes APIs, dotted paths/static assets and specified prefetch requests (`:63-72`). New auth page paths below are non-dotted and outside `/api`; ordinary navigation therefore gets the existing CSP/nonce and no-store behavior. Do not widen the API matcher. `lib/security/csp.ts:94-96` already allows only same-origin form actions and denies framing; use a same-origin confirmation POST, no inline scripts/styles or external recovery SDK widget.

Part 2 route classification:

- **Public:** `/forgot-password`, `/auth/confirm` (handler), `/auth/continue` (email-link interstitial), `/auth/link-error`. An existing unrelated session must not redirect a visitor away from a genuine invitation/recovery link before it can be handled.
- **Session required:** `/auth/set-password`, with an additional valid setup-flow proof as described below. Add only this page to `isProtectedPagePath`; its server page must also call `requirePageUser` so prefetch/matcher bypass cannot supply access.
- All new pages force dynamic rendering; all confirmation handler responses explicitly set private/no-store and both CDN headers, including redirects/errors and malformed requests. Add `Referrer-Policy: no-referrer` on sensitive auth navigation. Do not rely on proxy coverage to protect a route response that writes cookies. Handler/action cookie propagation must be tested independently; the existing server client swallows cookie-write errors only for Server Component use (`lib/supabase/server.ts:14-20`), so use writable handler/action contexts and assert all SDK Set-Cookie mutations survive.

No migration, RLS/grant change, new service-role usage or transcription-flow change is needed for Stage 5B.

## 2. Recovery and invite design (b)

### Verified installed SDK behavior and official references

Installed package manifests (`node_modules/@supabase/{ssr,supabase-js,auth-js}/package.json:3`) report **SSR 0.12.7, supabase-js 2.117.2 and auth-js 2.117.2**. Source inspection, not a network test, establishes:

- SSR creates a PKCE client with URL auto-detection disabled and cookie-backed persistence (`@supabase/ssr/src/createServerClient.ts:155-175`). It flushes storage changes for sign-in, refresh, user-update, recovery and sign-out events (`:190-210`).
- Code exchange retrieves a stored verifier and fails when absent (`@supabase/auth-js/src/GoTrueClient.ts:2047-2067`). A Dashboard-created invite/reset email did not initiate a verifier in the recipient's browser; do not design that callback around `exchangeCodeForSession` or invent a verifier.
- `VerifyTokenHashParams` accepts `token_hash` and `type`; its type union includes recovery/invite (`@supabase/auth-js/src/lib/types.ts:896-911`). `verifyOtp` posts those parameters to Auth, obtains user/session and persists the session without that verifier lookup (`GoTrueClient.ts:2479-2516`). The broad SDK type also admits other strings: our route must explicitly allow **only recovery and invite**.
- The installed reset-request method may create its own PKCE challenge (`GoTrueClient.ts:4468-4499`), but the custom token-hash template keeps browser-initiated requests and Dashboard recovery/invites on one confirmation implementation. The password mutation is authenticated `updateUser`, not an admin-user mutation (`:3296-3309,3404-3460`).

Official support: Supabase describes [server-side token-hash email confirmation](https://supabase.com/docs/guides/auth/auth-email-templates#redirecting-the-user-to-a-server-side-endpoint) and the [token-hash verifyOtp API](https://supabase.com/docs/reference/javascript/auth-verifyotp). Its [PKCE guide](https://supabase.com/docs/guides/auth/sessions/pkce-flow) explains the browser-held verifier requirement; the [advanced SSR guide](https://supabase.com/docs/guides/auth/server-side/advanced-guide) describes cookie persistence. This is evidence for the chosen design, not proof that the hosted templates already use it.

### Proposed request and confirmation sequence

1. `/forgot-password` collects only email. Reuse the login email-validation, pending/duplicate-submit, focused-summary and safe-copy patterns. Call a public server action with a publishable-key SSR client and `resetPasswordForEmail`; never query users to determine whether an email exists and never use the service-role client. Send a fixed configured canonical confirmation URL as `redirectTo`; never construct an email URL from a caller's Host/forwarded-host/next parameter.
2. For every syntactically valid email, use the same accepted response and copy whether the account exists, cannot receive mail, is disabled or the provider returns an account-specific/per-email throttle. A countdown/resend cooldown applies uniformly after every accepted request; it is UI courtesy, not a distributed rate limiter. Known transport/configuration outages can have a generic retry state only where independent of account existence. Do **not** mechanically reuse login's visible 429 mapping for account-specific reset errors. Supabase's provider limits remain authoritative; do not add a misleading per-process limiter or privileged IP-forwarding key. References: [reset API](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail), [rate-limit behavior](https://supabase.com/docs/guides/auth/rate-limits). Timing and email side channels remain live acceptance concerns, not something generic text alone proves solved.
3. Email links enter **GET `/auth/confirm?token_hash=...&type=recovery|invite&next=%2Feditor`**. Reject missing, oversized, duplicated or unsupported parameters before SDK calls. Sanitize `next` using the existing sanitizer, then allow only the editor path as the post-password destination for this stage; otherwise use `/editor`. Remove token-like query keys from retained intent; do not propagate arbitrary confirmation parameters or auth endpoints.
4. Recommended scanner-safe variant: GET stages the validated bearer hash/type/next in a short-lived **encrypted and authenticated**, HttpOnly pending-flow cookie, then immediately redirects to clean `/auth/continue`. It does **not** verify or consume the OTP. That public page renders a purpose-specific Continue button and a nonce bound to the pending cookie; the hash never enters HTML, client props or browser storage. **POST `/auth/confirm`** validates same-origin Origin plus the form nonce and cookie, calls `verifyOtp({ token_hash, type })`, requires a non-null returned user/session, clears pending state, persists every SDK session cookie, creates setup proof and redirects to clean `/auth/set-password`. No token query or raw provider diagnostic survives the redirect. Unsupported methods, including HEAD, must not consume a link. GET and POST share a route handler, not a colliding page at the same segment.
5. This extra Continue screen is a proposed design choice, not built. Supabase documents [email scanners consuming verification links and an explicit-click mitigation](https://supabase.com/docs/guides/auth/auth-email-templates#email-prefetching). If the owner instead chooses immediate GET verification, record that scanner risk and revise the plan before implementation; do not silently remove this screen or change the token-hash requirement.
6. Failed/expired/used links clear pending/setup state for this flow and redirect to `/auth/link-error` with only an allowlisted purpose/reason enum. Error copy deliberately does not identify which token property failed. Offer a new reset request for recovery and administrator resend guidance for invitation. An invalid link must never grant setup permission through an already-existing session, and must not globally sign out unrelated sessions.

### Setup proof, password action and success

`getUser` proves identity, not which flow established a session. Proposed server-only `authFlowState` seals bounded state with a new dedicated `AUTH_FLOW_COOKIE_SECRET` (32 random bytes, provisioned by the owner, never shared in chat). Use an established Node crypto authenticated-encryption primitive with random per-cookie nonce and purpose/version as authenticated data; no new dependency or SQL table. Pending state lasts five minutes. After successful `verifyOtp`, setup proof lasts 15 minutes and binds verified user ID, verified JWT `session_id`, recovery/invite purpose, approved final target and expiry. Use HttpOnly, SameSite=Lax, Path=/auth, Secure on HTTPS, no Domain; HTTP localhost is the explicit development exception. Require the secret and configured origin; fail closed if missing. This is new auth-only cookie state, not a change to Supabase's cookie format.

The page uses Stage 5A's `requirePageUser`; the password action independently re-verifies the user and setup proof, including session binding, before `updateUser({ password })`. Read `session_id` from verified claims associated with the Auth-verified user, not unverified JWT decoding, browser fields or user metadata. Use exact UID/SID comparison and bounded authenticated state parsing. This prevents an ordinary or switched session from being accepted as recovery proof. It does not restrict Supabase's separate authenticated change-password API or implement a global ban/session-revocation system.

Collect New password and Confirm password, allow paste/password managers, use `autocomplete=new-password`, and validate both client and server. Recommended documented minimum is 12 characters, subject to owner confirmation against actual Dashboard length/strength settings; existing sign-in validation must remain compatible with current staff passwords. Keep a conservative 1,024-character input bound consistent with the existing login action. Supabase is authoritative for configured strength, reused/leaked-password and secure-password-change checks; map structured codes to safe fixed messages without rendering raw error text. A fresh recovery/invite session is expected; if hosted policy still requires additional verification, request a fresh link rather than building an unapproved OTP/MFA flow. [Password security settings](https://supabase.com/docs/guides/auth/password-security) and [authenticated password update](https://supabase.com/docs/reference/javascript/auth-updateuser) require owner/live alignment.

Clear setup proof after a successful update and on explicit sign-out/cancel; reject double-submit after the cookie is cleared. The provider verification token is one-use; a stateless sealed app cookie is **not** a server-side one-time nonce ledger and cannot promise distributed replay invalidation if both it and the bound session are stolen. Do not claim strict replay-proof completion without persistence. No migration is proposed for that stronger guarantee in 5B.

Show the verified account's email on the password page so an unrelated pre-existing session cannot silently determine which account is changed. After success, recheck session validity, show Password updated and offer Continue to editor using the sealed approved target. If Auth invalidates the current session, show the successful-update/sign-in-required state and send the user to login with that same `/editor` target; do not falsely report that the password update failed or send them to a missing dashboard. User-session behavior after password changes must be verified against the hosted configuration; [session documentation](https://supabase.com/docs/guides/auth/sessions) is not a guarantee of this project's settings. No automatic global sign-out policy change is included.

## 3. Screens, exact draft copy and accessibility (e)

All copy below is proposed English-only product copy. No variant is owner-approved by this audit.

- **Existing login:** retain heading `CaptionDeck`, subheading `Internal caption production for Cosmetics.lk`, fields `Email address` / `Password`, and `Sign In`. Add restrained link `Forgot password?`; footer becomes `Access is restricted to authorized Cosmetics.lk media staff. Contact your administrator if you need access.` Retain the existing generic invalid-credentials/rate-limit/network messages exactly (`loginState.ts:27-36`).
- **Reset request, idle:** heading `Reset your password`; text `Enter your work email address to request password-reset instructions.` Field `Email address`; primary `Send reset instructions`; secondary `Back to sign in`.
- **Request validation:** `Enter your email address.` / `Enter a valid email address.` Summary `Check the highlighted fields.` No account lookup message.
- **Request pending:** `Sending instructions…`; form busy, duplicate submission disabled.
- **Request accepted:** heading `Check your email`; text `If this address belongs to an account, you will receive password-reset instructions. Delivery can take a few minutes. If nothing arrives, contact your administrator.` Action `Back to sign in`; after the uniform cooldown, `Request instructions again`. Never say an account was found or an email was definitely sent.
- **Uniform cooldown:** `Please wait before requesting instructions again.` Do not turn a provider's per-account response into a distinct public state.
- **Request transport/configuration failure:** `We could not complete the request. Try again, or contact your administrator.` Action `Try again`. This state must not distinguish existing/non-existing accounts through mapped account-specific errors.
- **Confirmation interstitial:** heading `Continue to CaptionDeck`; recovery text `Continue to reset your password.` / invitation text `Your administrator invited you to CaptionDeck. Continue to set your password.` Primary `Continue`; secondary `Back to sign in`. Pending submission `Checking link…`. No token or email is shown before verification.
- **Link error:** heading `This link cannot be used`; text `This link may have expired or already been used. Request a new password link, or contact your administrator.` Recovery action `Request a new link`; invitation help `Ask your administrator to send a new invitation.` Secondary `Back to sign in`. Network-only verification failure may say `We could not check this link. Try again, or request a new link.` without echoing its query or SDK error.
- **Set-password idle:** recovery heading `Set a new password`; invitation heading `Set your password`. Account line `Account: {verified email}`; fields `New password`, `Confirm password`; helper `Use at least 12 characters.` only after aligning the approved minimum with Dashboard. Primary `Save password`; secondary `Back to sign in` clears flow state through the existing local sign-out action rather than leaving setup permission behind.
- **Password validation:** `Enter a new password.` / `Use at least 12 characters.` / `Confirm your new password.` / `The passwords do not match.` / `Use no more than 1,024 characters.` Summary `Check the highlighted fields.` For hosted strength rejection: `Choose a stronger password that meets the account security requirements.` For a known same-password code: `Choose a password you have not used for this account.`
- **Password pending:** `Saving password…`; disable duplicate mutation, mark the form busy.
- **Password session/flow expiry:** `Your password link is no longer active. Request a new link, or contact your administrator.` Action `Request a new link`; signed-out page visitors are redirected to login by the server guard, not shown a usable password form.
- **Password mutation network/unknown failure:** `Your password could not be updated. Try again, or request a new link.` Do not wipe current fields on ordinary validation; clear them on successful completion/unmount and never persist them.
- **Password success:** heading `Password updated`; text `Your password has been updated. You can continue to CaptionDeck.` Action `Continue to editor`. If the current session no longer validates: `Your password has been updated. Sign in with your new password to continue.` Action `Sign in`.
- **Sign-out:** retain `Sign out`, `Signing out…` and `Sign-out could not be completed. Try again.`; fix the action's error propagation so this existing retry state is reached.

Reuse `Input` (`components/ui/Input.tsx:12-80`: labels, aria-invalid, described-by/error IDs), `Button` primary/secondary, `ThemeToggle` (`components/theme/ThemeToggle.tsx:26-60`: System/Light/Dark with the existing accessible radiogroup) and `/brand/logo.png` at the existing 48px login size/alt text. Proposed `AuthFrame` reuses the current class composition without changing the editor TopBar or refactoring existing login markup.

Exact reused CSS: `app/styles.css:93-210` supplies `cd-login-container`, `cd-login-topbar`, `cd-login-card-wrap`, `cd-login-card`, `cd-login-header`, `cd-login-logo`, `cd-login-title`, `cd-login-sub`, `cd-login-form`, `cd-login-alert`, `cd-login-error-summary`, `cd-login-summary-*`, `cd-alert-error`, `cd-alert-warning`, `cd-login-submit`, `cd-login-footer` and `cd-login-help`. A neutral success paragraph/status can reuse these classes; do not invent a nonexistent success class or new colors.

Token references: `lib/design/tokens.css:33-41,58-85,94-123,135` defines `--font-ui`, `--fs-h2`, `--fs-body`, `--fs-caption`, `--sp-1/2/3/4/6/8`, `--r-sm/--r-lg`, `--canvas`, `--surface-1`, `--input`, `--text-primary/secondary/tertiary`, `--border/--border-soft`, `--accent/--accent-text/--on-accent`, `--danger/--danger-wash`, `--warning/--warning-wash`, `--success`, `--focus-ring`, `--shadow-md` and reduced-motion tokens. Reuse them; no edit to tokens, global styles, fonts or editor styling is planned. Their existing contrast comments are not a new visual/contrast acceptance result.

Every rendered new page, including link-error/continue/success states, includes the same theme control. Keep one descriptive heading, explicit labels and autocomplete, keyboard-operable Show/Hide controls with aria-pressed, linked error summaries focused after failed submission, errors associated to their fields, and polite role=status for pending/success. Avoid duplicate alert/status announcements. Preserve logical tab order, the 2px focus offset, responsive 420px card/max-width and existing reduced-motion behavior. The plain confirmation POST must work without a token-bearing client script; preserve keyboard focus after recoverable errors. No motion or hue-only error indicator is required.

### Existing visual and browser coverage

`tests/visual-shell.spec.ts:15-20,33-95` captures login in light/dark at desktop/mobile; existing files are `tests/visual-shell.spec.ts-snapshots/login-{light,dark}-{desktop,mobile}-production-csp-win32.png` (four exact combinations). `tests/login-states-visual.spec.ts:3-38` captures the separate `/dev/login-states` gallery in the same four combinations. `tests/login-shell.spec.ts:8-210` covers validation/focus, generic credentials, safe returns, prohibited UI, themes, reduced motion and blocked storage; `tests/csp-violations.spec.ts` covers production CSP. `components/auth/LoginForm.test.tsx:45-205` and `components/editor/TopBar.test.tsx:44-59` provide component accessibility/menu precedent. No general automated accessibility audit or owner approval is inferred from those assertions.

The proposed Forgot password link/footer text can legitimately change all four login-shell images. List those as affected; do not hide the link during captures, mask it, update approved PNGs or loosen thresholds to manufacture parity. Keep existing baselines unchanged unless the owner separately authorizes their replacement. New reset/continue/error/set-password/success visual baselines, if later authorized for capture, must be separately named and remain **PENDING owner approval**. Part 2 may author functional/visual specs; no server/browser or baseline generation follows automatically from this plan. No editor/account-menu snapshot should change for a returned-error fix.

## 4. Owner-only Dashboard tasks and exact email templates (f)

These are drafts for `supabase/README.md` in Part 2. None was executed or verified in the Dashboard. Do not activate new templates before the matching app handlers and configuration are available at the selected origin.

### Origin, Auth and email settings checklist

1. Verify Email/password enabled; public sign-up and anonymous sign-ins disabled. Invitations remain administrator initiated; no public registration UI is added.
2. Choose the canonical app origin (not the Supabase API URL) and set Dashboard **Site URL** to that origin without a trailing slash or application subpath. Set proposed server `AUTH_APP_ORIGIN` to the identical origin. Never use the authenticated request Host as authority for emailed links.
3. Add exact redirect entries for intended local, approved Preview and production callback URLs: `http://localhost:3000/auth/confirm`, `https://<approved-preview-host>/auth/confirm`, `https://<production-host>/auth/confirm`. If a project's provider-managed step also needs a clean set-password redirect, add those exact `/auth/set-password` URLs deliberately. Do not allow arbitrary return origins. [Redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls) recommends exact production paths.
4. Recommended template policy below deliberately uses **SiteURL** for Dashboard and app-requested emails. Thus a shared production project always sends links to its canonical production app; the redirect allowlist alone does not make these templates choose the current Preview/local host. For local/Preview end-to-end email acceptance, prefer a separate non-production Auth project with its own Site URL/templates/configuration, or an owner-coordinated non-production-only Site URL change. Do not switch the live project's Site URL just to test a preview. `.RedirectTo` is a configurable template variable, not an app-validated arbitrary origin; cross-origin adaptive templates require a separate reviewed design.
5. Configure a custom SMTP provider appropriate to the staff invite/reset volume, From name/address and verified sender domain; check provider delivery, spam, rate limits, suppression and link tracking. Disable link rewriting/tracking for auth mail. Supabase's [SMTP documentation](https://supabase.com/docs/guides/auth/auth-smtp) describes restrictions on its built-in sender; do not assume staff delivery works just because a request succeeds.
6. Check project-wide email limits, per-email reset cooldown, verification/IP limits and expected administrator invite bursts. Confirm limits on the actual hosted project/provider rather than copying a transient published quota into application promises. Review shared server-egress rate-limit effects; do not add a secret-key IP-forwarding client in Stage 5B.
7. Record actual minimum password length, required character classes/strength checks, leaked-password setting where available, and secure-password-change/reauth settings. Align client helper/validation with the confirmed policy; the Auth server remains authoritative. Confirm reset/invite token expiry, JWT lifetime, refresh/session settings, inactivity/time-box/single-session options and plan availability. Do not change global session policy as a hidden login-polish step.
8. Provision separate per-environment `AUTH_FLOW_COOKIE_SECRET` values securely in hosting settings and `AUTH_APP_ORIGIN`; `.env.example` gets placeholders only in Part 2. Do not send secret values to the agent, commit them or reuse SPIKE_SECRET/service-role credentials for cookies.

### Reset Password template

Subject: `Reset your CaptionDeck password`

Exact proposed HTML body:

```html
<h2>Reset your CaptionDeck password</h2>
<p>Use this link to choose a new password for CaptionDeck.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=recovery&amp;next=%2Feditor">Reset password</a></p>
<p>If you did not request this, you can ignore this email.</p>
```

### Invite user template

Subject: `You are invited to CaptionDeck`

Exact proposed HTML body:

```html
<h2>You are invited to CaptionDeck</h2>
<p>Your Cosmetics.lk administrator invited you to CaptionDeck.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=invite&amp;next=%2Feditor">Set your password</a></p>
<p>If you were not expecting this invitation, contact your administrator.</p>
```

These are original draft templates. Use the template-specific **recovery** versus **invite** type; never substitute `signup`, generic `email` or a normal ConfirmationURL that has already consumed the token. `&amp;` is HTML escaping; the actual HTTP query uses `&`. The app's public confirmation handler ultimately verifies the token hash on POST. The email contains no access/refresh token. `TokenHash` is still a bearer credential, not harmless analytics data. References: [template variables and SSR confirmation](https://supabase.com/docs/guides/auth/auth-email-templates), [verifyOtp](https://supabase.com/docs/reference/javascript/auth-verifyotp).

### Create/invite a staff user

1. Verify staff identity/address and intended environment through the owner's existing process. Confirm the correct app is deployed and templates, SMTP and Site URL are ready.
2. In Authentication > Users, use the available Add user/Create user or Send invitation action. Prefer invitation for password setup so the owner need not distribute a temporary password; if creating directly, follow with Dashboard recovery so the user chooses their own password.
3. Have the recipient open the mail on the canonical origin, explicitly Continue, confirm the displayed account email, set the password and reach the working editor/sign-in fallback. The owner verifies delivery and real session behavior without sharing links/passwords in logs/chat.
4. Record the operation's outcome and any provider delivery error without tokens. Profile provisioning is the existing trigger; do not add a browser profile INSERT or a new SQL task here. Preserve public sign-up denial.

### Disable access

1. Identify the correct existing account in Dashboard; ban/disable through the supported control. Do not delete/recreate it.
2. Revoke applicable sessions using the Dashboard controls available to this project. If the required revocation control is absent, record that operational gap for the owner rather than adding an in-app admin API or pretending a ban instantly revokes every JWT.
3. Record JWT expiry and remaining access window; check protected application access through separately authorized live acceptance. Cookie refresh/getUser checks are not universal instantaneous revocation for all provider surfaces.
4. Keep project/job/media rows intact; account deletion cascades and Storage cleanup require the separate cleanup-aware workflow. No Stage 5A privilege is widened for deactivation.

### Force-reset an existing staff user

1. Verify identity and the account; do not reveal existence to an unauthenticated requester. For suspected compromise, first apply the disable/session controls appropriate to the incident and coordinate re-enablement through the owner.
2. Use the user's Dashboard password-recovery/reset-email action after the templates are ready. Send the recipient to the same token-hash setup flow. Never set a browser-supplied user ID or send a temporary password through this application.
3. Confirm the user completes setup and can sign in using the new password; check the actual old-session behavior and record any revocation limitation. Do not claim an enforced change-at-next-login flag or immediate global session invalidation that has not been implemented/verified.
4. If a link expires, issue a new one through the same Dashboard process; do not disclose/copy the old hash, delete the user or run ad hoc SQL. Exact Dashboard action names/availability and email-policy effects require owner confirmation.

`supabase/README.md:148-227` still contains historical Step 5 instructions deferring invites and describing a temporary admin password-update process; it also refers to legacy table names not in today's migration inventory. Part 2 should clearly supersede those account procedures with these Dashboard-first checklists, without changing historic evidence or introducing an admin console.

## 5. Exact proposed Part 2 files and changes

This is a proposed implementation allowlist, subject to the questions below and a separate Part 2 instruction. **No migration expected:** use existing Supabase Auth, session clients and cookie state; no application table, policy, grant or SQL function change. No changes to renderer/exporter/templates/styles/tokens/fonts/timing/transcription or existing snapshot images.

- `app/login/page.tsx`: add Forgot password link and revised access footer; preserve logo, labels, form and theme composition. `components/auth/LoginForm.tsx` and `lib/auth/loginState.ts` need no implementation rewrite.
- `app/auth/actions.ts`: handle returned sign-out errors before redirect; clear this flow's cookies on successful local sign-out. **New** `app/auth/actions.test.ts`: returned/thrown errors and success/cookie clearing; keep existing retry component behavior.
- **New** `app/auth/passwordActions.ts`: server actions for request and password completion; server validation, safe result enums, independent user/flow verification and no raw SDK error leakage. **New** `app/auth/passwordActions.test.ts`: mocked request/update/config/flow/session/error contracts.
- **New** `lib/auth/passwordState.ts` and `lib/auth/passwordState.test.ts`: form-state unions, email/password/confirmation bounds, approved-policy helper and exact copy/error mapping, uniform accepted/cooldown behavior. Reuse existing login validation patterns without changing sign-in password requirements.
- **New** `lib/auth/authFlowState.ts` and `lib/auth/authFlowState.test.ts`: server-only authenticated cookie sealing/opening, purposes/expiry/size bounds, pending nonce and setup UID/SID binding; configuration checks and known-origin comparison. Test tamper, wrong purpose, expiry, user/session switch and missing secret without printing values.
- **New** `lib/auth/passwordServer.ts` and `lib/auth/passwordServer.test.ts`: publishable-key session-client orchestration, token-hash verification/result checks, canonical origin and final-editor intent, setup authorization and cookie propagation adapters. No admin client or database query.
- `lib/auth/redirectTarget.ts` and `lib/auth/redirectTarget.test.ts`: extend auth-procedural loop protection while retaining `/editor` fallback and existing unsafe-target tests; flow helpers additionally constrain final editor intent and strip sensitive parameters.
- **New** `app/forgot-password/page.tsx`, `app/auth/continue/page.tsx`, `app/auth/set-password/page.tsx`, `app/auth/link-error/page.tsx`: public versus guarded server pages, force-dynamic and safe limited server-to-client props. Set-password reuses `lib/auth/protectedPage.ts` unchanged, plus setup proof. No hydration of project documents.
- **New** `app/auth/confirm/route.ts` and `app/auth/confirm/route.test.ts`: public GET staging and nonce/origin-checked POST `verifyOtp`, runtime allowlist, safe redirects, no-store/CDN/referrer headers and cookie continuity. Explicit non-consuming HEAD/error behavior; no page at that route segment.
- **New** `components/auth/AuthFrame.tsx`: shared logo/theme/card wrapper for new screens using existing CSS classes. **New** `components/auth/ForgotPasswordForm.tsx`, `ConfirmLinkForm.tsx`, `SetPasswordForm.tsx`, and matching `ForgotPasswordForm.test.tsx`, `ConfirmLinkForm.test.tsx`, `SetPasswordForm.test.tsx`: accessible fields, focus/status/pending/error/success and normal same-origin confirmation form; no token hash in client props. Existing `SignOutButton.tsx`/TopBar need no production markup change; extend `components/auth/SignOutButton.test.tsx` only if necessary to cover integration of the action's generic retry outcome.
- `lib/supabase/proxy.ts` and `lib/supabase/proxy.test.ts`: classify only set-password as additionally protected; preserve cookie/SDK/CSP/no-store behavior; set sensitive-auth no-referrer headers; cover all public/new paths and bypass-safe page behavior. Root `proxy.ts` and its matcher stay unchanged.
- **New** `tests/auth-recovery-pages.test.ts`: offline server-page/guard integration, no-session/no-proof versus valid flow and safe success fallback. `tests/phase5-route-protection.test.ts`: retain 5A editor/API contracts and add auth-page boundary checks without broadening the current API inventory assertion.
- `lib/security/clientServerBoundary.test.ts`: extend the existing graph guard to protect server-only flow secret/orchestration modules as well as admin.ts, retaining server-action/type-only boundaries and unsafe fixtures. Existing token/color/secret/CSP guards remain unchanged.
- `tests/auth-live.spec.ts`: fix account-menu/menuitem selection only, preserve its explicit live opt-in and signup-denial checks; do not execute it by default. **New** `tests/auth-recovery-live.spec.ts` and **new** `playwright.recovery-live.config.ts`: separately opted-in owner real-mail/link/session acceptance protocol; no automatic mail-account connection, seed/link generation or production run. Author only when the owner supplies the designated non-production delivery/test procedure; do not send real emails merely to run the offline suite.
- `tests/login-shell.spec.ts`: fix menu selector and stale `project=abc` return target. **New** `tests/auth-recovery.spec.ts`: mocked functional keyboard/theme/form flow, not snapshot updates. `tests/support/supabase-auth-stub.mjs`: scoped synthetic `/recover`, `/verify`, password `/user` update/session fixtures with no real credentials or external network. `scripts/run-playwright-dev-server.mjs` and `scripts/run-csp-production-server.mjs`: supply explicit dummy flow key/canonical local origin only for those mock test runners; production never imports or enables the stub.
- **New** `tests/auth-recovery-visual.spec.ts`: separately named proposed auth-page/state comparisons for both themes and desktop/mobile. Authoring a spec is distinct from permission to start a browser or create baselines. `tests/visual-shell.spec.ts`, `tests/login-states-visual.spec.ts` and all existing PNGs remain unchanged; report the four expected login-image differences honestly when visual execution is separately authorized.
- `.env.example`: placeholder names for `AUTH_APP_ORIGIN` and `AUTH_FLOW_COOKIE_SECRET` only. `supabase/README.md`: add/supersede Dashboard tasks, exact templates, canonical-origin and secret-provisioning steps, revocation/force-reset limitations and explicit live test procedure. Never open/edit real env files as part of these changes.
- `Test/evidence/phase5_stageB.md`: append implementation file inventory, exact offline results, unresolved owner/live settings and owner-pending visuals; `Test/evidence/phase5_stageA.md`: no further change required beyond this part's specified owner-report append. Do not modify implementation_plan, Issues, phase3_status, migrations or SQL verification assets for 5B.

## 6. Proposed tests, risks and acceptance boundaries (g)

**Offline:** Vitest helper and action/handler/component tests mock the Auth SDK, cookie store, Next redirects and clock. Cover existing/non-existing/disabled email response equivalence, account-specific rate errors masked identically, uniform cooldown, malformed email, transport/configuration errors, and no user lookup/admin calls. Verify valid recovery/invite, invalid/expired/used hashes, missing/oversized/duplicate parameters, wrong/unsupported type, absent user/session, rejected origin/CSRF, malicious/double-encoded next, auth-loop targets and removal of credentials from redirect/HTML/client props/loggable result objects. GET/HEAD must never consume a scanner-visited token; POST without pending state cannot verify.

Test all refreshed/chunked session cookie mutations and setup proof survive successful redirects, while invalid flows never mint proof. Include an already-signed-in different account, tampered/expired proof, SID/UID mismatch, no-proof direct password action and successful update followed by current-session invalidation. Do not merely assert that a cookie exists; assert no privileged mutation happens before verified flow checks. Test password mismatch/length/strength/error mapping, duplicate-submit, visibility controls, unique field IDs, error associations, summary focus, role=status, keyboard interaction and theme presence using the existing Testing Library/jsdom patterns. Sign-out must not redirect on a returned SDK error.

Before any Part 2 test run inspect scripts/config/env loading; remove all live/paid RUN_ opt-ins and use Vite `envDir:false` to avoid automatic real-env loading. Run targeted cases, typecheck, lint and full offline Vitest with two workers; report exact counts/deltas from the Stage 5A **1,573 passed / 54 skipped** source record (`phase5_stageA.md`, Implementation / Offline gates). No tests were run in this audit. Browser-based functional/CSP/visual work needs separate explicit authorization; do not start a server under the label of an offline unit test.

**Owner/live only:** actual Dashboard create/invite/reset behavior with public signup disabled, email delivery and token link shape, clicking in a fresh/different browser with no verifier, scanner/replay/expiry handling, real verifyOtp session/cookie persistence, canonical origin and redirect allowlist, updateUser policy/reauthentication requirements, sign-in using the new password, old-session behavior, and provider per-email/IP/global throttles. Real links/passwords/cookies must not appear in screenshots, artifacts or chat; capture redacted outcomes. Hosted policy settings and email-provider status cannot be verified from source. Stage 5A's catalog verification remains a separate pending output, not a 5B test pass.

Risks and side effects:

- **Account enumeration:** identical UI is insufficient if rate/error/transport mappings or request timing identify accounts; do not expose per-email throttle or SMTP recipient diagnostics. UI cooldown does not provide server abuse protection. Monitor/test provider behavior without introducing an admin key or new rate-limit infrastructure in this stage.
- **Bearer links and logs:** token_hash is secret; no analytics, debug traces, query logging or screenshots of actual links. The initial request URL may already reach platform/access logs before app redirection; the owner must configure query redaction/retention and verify it. no-store/no-referrer/clean redirects cannot erase pre-existing infrastructure logs. Encrypted pending cookies and short expiry reduce exposure but do not remove that limitation.
- **Open redirects, CSRF and session fixation:** validate type and intended origin, sanitize/filter next, require an explicit nonce-bound same-origin continuation, bind setup to the newly verified UID/SID, show the actual account and reject unrelated sessions. No identity comes from metadata/query user IDs. Cross-browser token-hash acceptance is intentional bearer-link behavior; do not pretend PKCE protects this flow.
- **Cookie deployment:** new secret/origin settings and HTTPS/path/SameSite compatibility are owner prerequisites; missing key, cross-origin preview mail or clock/session mismatches can strand a user after verification. Clear pending/setup state safely; do not discard SDK session cookies on redirect. A stateless proof is bounded, not a distributed single-use store.
- **Latency/availability:** request email and confirm/update each add Auth network operations; setup checks add verified Auth/claims work, and the scanner-safe variant adds one intentional page/POST. Do not promise email arrival or fixed millisecond latency. All changes are in auth flows; do not add these checks to transcription polling, reservation or executor paths.
- **Password/session settings:** actual secure-password-change or session revocation can invalidate the current session after saving. Treat the password save and subsequent sign-in separately; do not weaken Dashboard policy to fit a mock. Forced change-at-next-login/MFA/global revocation is not being implemented.
- **UI/test impact:** new recovery affordance changes existing login pixels; owner design approval remains pending. Existing mock mail endpoints are insufficient today (`tests/support/supabase-auth-stub.mjs:101-130` only handles current user/logout/signup there). Scope new stub behavior to tests. No snapshot threshold/ownership guard/test opt-in should be weakened to get green.

## 7. Questions for the owner, with recommended defaults

1. **What canonical app origin and non-production email-test environment should be used?** Recommended: production Site URL and `AUTH_APP_ORIGIN` match; separate non-production Supabase project/origin for Preview/local mail acceptance. The templates above intentionally always target Site URL.
2. **What are the actual Dashboard password/secure-change policies?** Recommended: at least 12 characters, aligned visible validation, keep hosted strength checks authoritative, and verify fresh-link behavior before changing any setting. No existing sign-in password restriction changes.
3. **Approve the explicit Continue screen before consuming the token?** Recommended: yes; use public GET staging plus nonce/origin-checked POST verifyOtp to reduce scanner consumption. Immediate GET verification is the alternative, with its scanner risk explicitly retained.
4. **Approve the dedicated server flow secret and bounded UID/SID-bound setup proof?** Recommended: yes; owner provisions per-environment values securely, pending cookie five minutes and setup proof 15 minutes. No persistence/migration or claim of distributed one-time-cookie replay prevention.
5. **Use the existing centered logo/card composition for all new auth screens?** Recommended: yes, with the draft copy above; capture/review new dark/light variants only under later authorization and leave every new/changed visual result PENDING owner approval. No design approval is requested for an artifact that has not yet been built.

No questions reopen the settled email/password, disabled sign-up, no-magic-link, Dashboard-only administrator, no-billing or working-editor-destination defaults.

## 8. NOT RUN and handoff

No application code/test/migration creation or edit; no Part 2 implementation. No tests (offline or live), typecheck, lint, build, dev/production server, browser/Playwright, snapshot capture/comparison/update/approval, SQL, database connection, Supabase CLI, Dashboard operation, email delivery, Gemini call, deployment or push. `.env.local` and `Test/.env` were not opened. `phase5_after.txt` was left untouched and excluded from the commit; its externally changed staging was preserved.

Performed: repository/installed SDK/framework documentation reads, official Supabase documentation lookup, these two permitted documentation edits, documentation scope/whitespace checks and the requested docs-only commit. The report proposes a concrete design and Part 2 file inventory; it does not establish hosted reset/invite readiness. **STOP after this report; implementation requires a subsequent instruction.**


## Part 2A - recovery logic, routes and tests (offline only)

Implementation baseline: owner removal commit `afde085`, already present as HEAD when work resumed. `phase5_after.txt` was not restored, modified, moved, re-encoded or staged by this agent. The existing partial implementation from `87d7de8` was preserved. Original Part 1 text above remains unchanged; this section records the owner's explicit simplifications and supersedes its more elaborate flow proposal.

### Owner decisions and corrections

- Email links go directly to `/auth/continue?token_hash=...&type=recovery|invite`, with no next parameter. Only POST `/auth/confirm` consumes a hash through verifyOtp. GET/HEAD do not consume tokens; GET on confirm redirects to `/login`. The Continue page, set-password page, forms and account-email display are Part 2B, not implemented here.
- No sealed flow cookies, flow secret, setup proof, UID/session-ID binding, configured app origin, new environment variables, admin client or database changes. Existing `lib/auth/protectedPage.ts` remains unchanged. The future set-password page requires an existing verified session; the password action re-verifies the current user via getUser before updateUser. This deliberately does not prove a session originated in recovery/invite, and is not a forced-change-at-login or recovery-only password policy.
- Post-flow intent is the constant `/editor`. This flow ignores extra next/query intent; neither hashes nor arbitrary return paths appear in confirmation redirects. General post-login sanitization now rejects `/forgot-password` and all `/auth/*` paths, retaining existing unsafe-target checks and the `/editor` default.
- New password validation only: minimum 12 Unicode code points, maximum 1,024 string code units, exact confirmation match, no trimming/normalization. Sign-in validation is unchanged; hosted Auth remains authoritative for strength and reauthentication rules.
- Reset requests use the existing publishable-key server client and resetPasswordForEmail with only the trimmed email, WITHOUT redirectTo. No user lookup, Host/forwarded-host or provider diagnostic reaches the UI. Every syntactically valid request returns the same accepted state and 60-second UI cooldown, including returned/thrown provider errors and configuration/network failure. This favors non-enumeration and does not promise that an email was sent. The cooldown is not a distributed rate limiter.
- Owner correction 1: proxy responses for the form HTML paths `/forgot-password`, `/auth/continue`, `/auth/set-password` and `/auth/link-error` use `Referrer-Policy: same-origin`; the confirm handler's responses keep `no-referrer`. Accept an exact matching explicit Origin, or absent/literal-null Origin only with `Sec-Fetch-Site: same-origin`. A mismatched explicit Origin is never overridden; cross-site Fetch Metadata is denied, even with a matching Origin. No Auth client is created for rejected requests. These changes account for real browser Origin/referrer behavior; unit tests can assert the chosen headers/branches but the browser interaction that exposes the issue is only catchable/confirmable in a real-browser test, which is NOT RUN.
- Owner correction 2: TokenHash is only transport-checked against `/^[A-Za-z0-9_-]{20,200}$/`; verifyOtp is the actual validation. Do not claim that Supabase guarantees SHA-256 hex or a fixed length. Offline tests accept a synthetic pkce_ prefix, shorter 40-character and longer 128-character hex-style examples, and reject whitespace, URLs, controls, arrays, duplicate form values and oversized values. The actual provider-issued shape is only catchable/confirmable through a live link, which is NOT RUN.

### Files and behavior

- `app/auth/actions.ts`: handle both returned and thrown local-scope sign-out failures as fixed SIGN_OUT_FAILED before redirect. New `actions.test.ts` covers returned failure, thrown failure and success redirect.
- New `lib/auth/passwordState.ts` / `passwordState.test.ts`: typed safe reset/password form results, exported report copy, required/email/length/confirmation validation, constant editor destination and uniform accepted/cooldown helpers for Part 2B forms. No UI is created.
- New server-only `lib/auth/passwordServer.ts` / `passwordServer.test.ts`: non-enumerating reset request, runtime recovery/invite allowlist, bounded token safety, user-plus-session result requirement, response-cookie adapter for confirmation, verified-user password update and structured safe strength/same-password/session-expiry failure mapping. No session, hash or raw provider message is returned to a form/action.
- New `app/auth/passwordActions.ts` / `passwordActions.test.ts`: server validation and delegation with safe result unions, confirmation validation and no client-supplied user ID or destination. No proof cookies or new secrets.
- New `app/auth/confirm/route.ts` / `route.test.ts`: bounded 4,096-byte streaming form reader, strict singular token_hash/type fields, origin/Fetch Metadata checks, safe 303 success/error redirects, copied SDK cookie chunks/removals and headers, explicit no-store on HTTP/CDN caches and no-referrer on every exported method. GET/HEAD never call Auth; PUT/PATCH/DELETE/OPTIONS return safe 405. Extra next is ignored, not forwarded. All redirects are constructed from fixed paths on the request URL's origin; no Host/forwarded-host input is used for mail requests.
- `lib/auth/redirectTarget.ts` / `redirectTarget.test.ts`: recovery/auth-loop return protection, nine added denial cases, existing safe/unsafe assertions retained.
- `lib/supabase/proxy.ts` / `proxy.test.ts`: only exact `/auth/set-password` additionally protected; the four public flow routes remain public. HTML form pages use same-origin referrer policy and confirm uses no-referrer, preserving existing refresh/cookie/SDK/CSP and private/no-store behavior. Root proxy.ts and matcher unchanged.
- `lib/security/clientServerBoundary.test.ts`: guard the new server-only passwordServer module against client import reachability, with an unsafe in-memory fixture; preserve server-action/type-only/dynamic graph checks. No new environment variable or secret module exists.
- `tests/login-shell.spec.ts` and `tests/auth-live.spec.ts`: edited only to open Account menu and click its Sign out menuitem; the mocked login return target uses `/editor?from=login-test` rather than a malformed/unowned project. No browser, snapshot or threshold change; both specs NOT RUN.
- This document: append owner changes, final templates, exact checks and limitations. `Test/evidence/phase5_stageA.md`: append only the requested owner-supplied catalog summary and capture-removal provenance. The eight-constraint count in that note is explicitly owner-supplied, not a new independent catalog claim.

### Updated Dashboard templates for Part 2B (written only; NOT applied)

Do not activate these templates until the Continue/set-password/error pages from Part 2B are deployed. They intentionally replace the Part 1 confirm-GET/next templates; Site URL remains owner-controlled.

Reset Password subject: `Reset your CaptionDeck password`

```html
<h2>Reset your CaptionDeck password</h2>
<p>Use this link to choose a new password for CaptionDeck.</p>
<p><a href="{{ .SiteURL }}/auth/continue?token_hash={{ .TokenHash }}&amp;type=recovery">Reset password</a></p>
<p>If you did not request this, you can ignore this email.</p>
```

Invite user subject: `You are invited to CaptionDeck`

```html
<h2>You are invited to CaptionDeck</h2>
<p>Your Cosmetics.lk administrator invited you to CaptionDeck.</p>
<p><a href="{{ .SiteURL }}/auth/continue?token_hash={{ .TokenHash }}&amp;type=invite">Set your password</a></p>
<p>If you were not expecting this invitation, contact your administrator.</p>
```

No next parameter, PKCE code exchange, provider-format claim or extra secret setting is present. The eventual Continue form submits only token_hash and recovery/invite type to the same-origin POST handler; no GET verifies a token. Tokens are bearer credentials even though the parameter is named token_hash. Real mail URLs can enter browser history or platform access logs; do not claim the offline implementation redacts infrastructure logs or proves end-to-end secrecy.


### Offline verification and count reconciliation

- `npm run typecheck`: PASS, exit 0.
- `npm run lint`: PASS, exit 0.
- Targeted new/affected tests and unchanged text-encoding/secret guards: **10 files, 172 passed, 0 skipped, 0 failed**.
- Full Vitest with two workers: **138 files passed, 6 skipped, 144 total; 1,703 tests passed, 54 skipped, 0 failed, 1,758 total**, 53.17 seconds. Against Stage 5A's 1,573/54 baseline, the delta is **+130 passed / +0 skipped**: actions 3, password state 24, password server 41, password actions 9, confirm route 33, redirect denials 9, proxy classification/headers 10, client/server guard fixture 1. No existing test, threshold, opt-in, quota, lease or path assertion was weakened.
- The first targeted run had 171 passes and one failure in a new Unicode minimum-length fixture: the shell had written the supplementary character as two question marks. The fixture now uses an explicit Unicode escape; this preserves the intended code-point check. The rerun and full suite pass. The earlier guard failure from the now-removed owner capture is documented in Stage A; guards were never edited.
- Scripts/package and Vitest config were inspected before running tests. Every RUN_ opt-in was removed by name from the test child process without printing its value. The installed Vitest Node API used `run:true`, `watch:false`, `maxWorkers:2` (the same limit as `--maxWorkers=2`) and Vite `envDir:false`, preventing automatic .env.local loading. Real-env loaders in live suites stayed behind their exact opt-in gates.

```javascript
import { startVitest } from 'vitest/node';
for (const key of Object.keys(process.env)) {
  if (key.startsWith('RUN_')) delete process.env[key];
}
const ctx = await startVitest([], {
  run: true, watch: false, maxWorkers: 2, reporters: ['dot'], silent: true,
}, { envDir: false });
await ctx.close();
```

### NOT RUN / remaining boundary

No live/paid tests, SQL, database connection, Supabase CLI, Dashboard action, real email, server, browser, Playwright, snapshot capture/comparison/update/approval, Gemini call, deployment or push. No .env.local/Test/.env reads. No pages/components/CSS/tokens/AuthFrame/README/env-example/stub/migration/RLS/grant/renderer/exporter/font/timing/transcription changes. No new environment variable, sealed/setup cookie, UID/SID binding or change to protectedPage.ts/root proxy matcher. phase5_after.txt remains removed by the owner; it was not restored, manually opened, interpreted or staged by this implementation.

Part 2A is backend logic and tests only. The email templates are documentation drafts; do not apply them until Part 2B supplies the target pages. No end-to-end recovery, browser Origin behavior, actual TokenHash shape, real cookie persistence, mail delivery, hosted strength/session settings or owner visual approval is established by the offline suite. Follow the fixed /editor post-flow target; the set-password page will reuse the existing verified-session guard and display the verified email in Part 2B.

Final staged checks: existing encoding/committed-secret guards passed 3/3 after all new files and evidence were staged; git diff --check and staged whitespace checks pass. Scope audit confirms exactly the 19 Part 2A allowlisted files and append-only evidence changes. No untracked/outside-allowlist change remains.

Commit split: `241beec` (`feat: Phase 5 Stage B recovery logic and confirmation route`) contains only the seven production auth files. The second commit, `test: Phase 5 Stage B recovery tests and selector fixes`, contains the tests, edit-only Playwright selector fixes and the two append-only evidence updates; it contains no production source changes.


## Part 2B - recovery pages, forms, test authorship and README

Baseline: `d4f3ad1`, after Part 2A's `241beec`. The owner-authorized Part 2B overrides supersede the earlier sealed-cookie/secret/origin/next/GET-staging proposal. No Part 2A production source changed. The existing verified-page guard and password actions remain the security boundary; no migration, RLS/grant change, new environment variable or proof cookie is introduced.

### Owner decisions implemented

- Public `/auth/continue` is a force-dynamic server page. It accepts only single string token_hash/type values that pass the existing transport-safety validator, then renders a plain POST form to `/auth/confirm` with only hidden token_hash/type inputs. Rendering does not call Auth or consume a token. Invalid/missing/array input redirects to link-error with only reason=invalid and an allowlisted purpose when available. The tiny client ContinueButton has no secret or purpose props and uses useFormStatus for its pending label/status.
- `/auth/set-password` uses unchanged requirePageUser("/auth/set-password"), shows the verified account email and always uses the neutral Set your password heading. Success clears both password states, removes the inputs and shows the existing success copy with a normal /editor anchor for full navigation. It does not use recoveryTitle, purpose props or successSignInRequired. Back to sign in invokes the existing local signOut action and uses the existing generic failure/retry pattern.
- Public forgot-password remains available even to signed-in users. It uses the existing reset action/copy/cooldown helper, a uniform accepted view and a client-only countdown; rejected action calls use generic failure copy. Local refs block duplicate submission. No address, password or token is written to browser storage.
- Link-error restricts both reason/purpose to their enums; invalid query combinations collapse to invalid/no purpose and are never echoed. Recovery/unknown variants offer Request a new link; invalid invite directs the recipient to the owner; network always offers login/new-link actions and no Retry button.
- New pages reuse the existing logo/card/theme/input/button classes, same show/hide and focus-summary patterns, role=status for pending/success and aria associations. Every new page is force-dynamic with noindex/nofollow metadata, local-only assets and no inline style/script. Login itself is not refactored: only the Forgot password link and exact access footer change.

### Files changed and CSS

- `lib/auth/authPageCopy.ts` and `.test.ts`: exact Continue/link-error copy; back/new-link strings reference passwordState exports rather than duplicating them.
- `components/auth/AuthFrame.tsx`: shared server-rendered logo, 48px local image/alt, theme corner, card and heading wrapper. No existing login markup is moved into it.
- `app/forgot-password/page.tsx` and `components/auth/ForgotPasswordForm.tsx` / `.test.tsx`: public page, email validation/summary focus, accepted/cooldown, rejected/pending and duplicate-submit behavior.
- `app/auth/continue/page.tsx` and `components/auth/ContinueButton.tsx` / `.test.tsx`: server-only hidden fields and no-prop pending button, with no verification on rendering.
- `app/auth/set-password/page.tsx` and `components/auth/SetPasswordForm.tsx` / `.test.tsx`: verified email, neutral heading, new-password/confirmation validation, show/hide/unique IDs, safe provider/expired errors, success field clearing/full-navigation and sign-out secondary action.
- `app/auth/link-error/page.tsx`: safe invalid/network/invite variants and links.
- `app/login/page.tsx`: link between form/footer and exact owner-approved footer wording only.
- `tests/auth-recovery-pages.test.ts`: offline server rendering, single-value/array validation, no-Auth Continue behavior, unchanged server-guard redirect, verified email and non-echoing link errors. `tests/phase5-route-protection.test.ts`: dynamic/noindex/auth-page assertions; existing ten-route API inventory assertion unchanged.
- `tests/support/supabase-auth-stub.mjs`: synthetic recover/verify/password-user handlers, current session response shape and global resettable verify counter. Existing runners remain unchanged and no stub server was started. Fixtures use fixed synthetic hashes/passwords only; no external network, real Auth credential or mail integration.
- `tests/auth-recovery.spec.ts`: authored functional keyboard/theme/reset/Continue/error/password/counter/origin checks, no screenshots. The counter is global to the synthetic server, so run this serial file in isolation from other verification specs with one owner-controlled worker. The real Continue click is authored, not executed by this agent.
- `tests/auth-recovery-visual.spec.ts`: authored six state captures in both themes/desktop-mobile, independently named; no existing PNG/config/mask/threshold modified. The new accepted-state capture fixes Date locally to keep its countdown stable, without masking product UI. No image generated.
- `supabase/README.md`: supersedes temporary-password/deferred-invite instructions with Dashboard-first create/invite/disable/recover procedures; exact Part 2A SiteURL/continue templates, stable Preview Site URL for this test project and separate production project at Phase 6, minimum 12 and plan-dependent leaked-password protection, owner-to-confirm policy/delivery settings and explicit real-browser/live recovery checklist. Templates must wait until pages are deployed. No extra flow-secret/origin variable or dropped-design redirect allowlist requirement remains.
- This evidence document: append-only owner decisions, validation, expected screenshots and NOT RUN status. Stage A evidence is unchanged in this part.

**CSS classes added: NONE.** No app/styles.css, design-token, component-style or font change was necessary. Existing semantic elements and cd-login-* classes cover the new composition.

### Expected existing login differences - not captured or approved

The Forgot password link and revised footer WILL affect these existing approved baselines; no agent approval or replacement is implied:

- `tests/visual-shell.spec.ts-snapshots/login-light-desktop-production-csp-win32.png` - EXPECTED CHANGE; PENDING owner review/replacement authorization.
- `tests/visual-shell.spec.ts-snapshots/login-dark-desktop-production-csp-win32.png` - EXPECTED CHANGE; PENDING owner review/replacement authorization.
- `tests/visual-shell.spec.ts-snapshots/login-light-mobile-production-csp-win32.png` - EXPECTED CHANGE; PENDING owner review/replacement authorization.
- `tests/visual-shell.spec.ts-snapshots/login-dark-mobile-production-csp-win32.png` - EXPECTED CHANGE; PENDING owner review/replacement authorization.

### New visual candidates - all PENDING owner approval

Each name below is the new screenshot name passed by the authored spec (Playwright adds its platform suffix on disk). No baseline exists from this implementation run:

- `auth-recovery-forgot-idle-light-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-forgot-idle-light-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-forgot-idle-dark-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-forgot-idle-dark-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-forgot-accepted-light-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-forgot-accepted-light-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-forgot-accepted-dark-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-forgot-accepted-dark-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-continue-recovery-light-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-continue-recovery-light-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-continue-recovery-dark-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-continue-recovery-dark-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-link-error-light-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-link-error-light-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-link-error-dark-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-link-error-dark-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-set-password-idle-light-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-set-password-idle-light-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-set-password-idle-dark-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-set-password-idle-dark-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-set-password-success-light-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-set-password-success-light-mobile.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-set-password-success-dark-desktop.png` - PENDING owner approval; NOT CAPTURED.
- `auth-recovery-set-password-success-dark-mobile.png` - PENDING owner approval; NOT CAPTURED.

### NOT RUN / operational and acceptance boundaries

No browser, Playwright (including discovery/listing), dev/production server, stub server, live test, SQL/database connection, Supabase CLI, Dashboard action, email sending, Gemini call, deployment, push, snapshot capture/comparison/update/approval or external-asset request. The VS Code extension's owner-run browser checks remain pending. Neither passing jsdom/SSR tests nor authoring a real-click test proves actual Origin/Fetch Metadata, useFormStatus/native navigation behavior, cookie persistence, SMTP delivery, actual TokenHash format or hosted password/session policy.

No .env.local/Test/.env read, new env variable, config/run-script change, Part 2A production edit, protected-page guard change, existing login component refactor, migration or renderer/exporter/template/font/timing/transcription edit occurred. Do not apply the new email templates before deploying these pages and performing the separate owner acceptance. No live readiness or visual approval is claimed.


### Offline results and count delta

- `npm run typecheck`: PASS, exit 0. This includes type-checking the authored Playwright specs without executing them.
- `npm run lint`: PASS, exit 0.
- New/affected Vitest: **6 files, 61 passed, 0 skipped, 0 failed**.
- Full two-worker Vitest: **143 files passed, 6 skipped, 149 total; 1,753 tests passed, 54 skipped, 0 failed, 1,808 total**, 70.57 seconds. Relative to Part 2A's 1,703/54, **+50 passing cases / no skip delta**: copy 2, ContinueButton 2, ForgotPasswordForm 9, SetPasswordForm 13, auth-recovery-pages 19, existing route-protection additions 5. The five new Vitest files account for the file-count increase from 144 to 149. New Playwright specs are not included in these counts and were NOT RUN.
- Initial targeted result was 59 passes and 2 new-test failures. The new form tests' beforeEach arrows returned mock functions, which this Vitest version treated as cleanup callbacks. After the rejection-case tests those callbacks rejected a second time. Braced hooks now return nothing; the full rejection/copy assertions remain intact. No production behavior or existing test/threshold was weakened to make them pass.
- Package scripts, config and live-env loaders were inspected first. The test runner removed every RUN_ opt-in by name without printing values and used Vite envDir:false, run:true, watch:false and maxWorkers:2 (the same worker cap as --maxWorkers=2). No .env.local/Test/.env was loaded. The six opted-in live/paid suites remained skipped.

```javascript
import { startVitest } from 'vitest/node';
for (const key of Object.keys(process.env)) {
  if (key.startsWith('RUN_')) delete process.env[key];
}
const ctx = await startVitest([], {
  run: true, watch: false, maxWorkers: 2, reporters: ['dot'], silent: true,
}, { envDir: false });
await ctx.close();
```

Final staged validation: typecheck/lint pass; existing text-encoding, committed-secret, client/server-import and Auth-stub boundary guards pass **9/9 across 4 files**. git diff --check and staged whitespace checks pass. Scope is exactly 21 allowlisted files; this evidence append preserves all prior content. All Part 2A production files, styles/tokens, original snapshot/config files, real env files and run scripts have no diff.

Commit split: `a6a38b8` (`feat: Phase 5 Stage B recovery pages and forms`) contains the pages/components, login link/footer, shared copy and README. The second commit, `test: Phase 5 Stage B recovery tests and stub`, contains offline tests, synthetic stub, authored-only functional/visual specs and this evidence append; it contains no production source changes.


## Part 2B-fix - recovery spec assertions and visual config placement

Owner-authorized fixes only, following `a6a38b8` / `9d63b46`:

1. The bad-link spec always asserts the URL does not contain token_hash. It asserts absence of the token value only when token.length > 7, avoiding the literal invalid fixture colliding with reason=invalid. All other bad-link behavior is unchanged.
2. Functional-spec alerts now use `.cd-login-error-summary`; success status uses `.cd-login-card [role="status"]`. Assertions retain their focus/copy meanings and cannot select Next's global development route announcer.
3. The production-CSP config includes auth-recovery-visual.spec.ts in testMatch; the default config excludes it through testIgnore. New package script test:visual:auth targets only that spec under the existing production-CSP config. No existing script, timeout, project, expect option, threshold, snapshot name, mask, visual spec or PNG changed. The runner was inspected as source only: it starts the same test-only Auth stub and overrides the public Supabase URL and publishable key. Neither runner was modified or executed.

Owner invocation (written only; NOT RUN):

- Functional: use the **VS Code Testing panel** on `tests/auth-recovery.spec.ts` under the default config; run its counter-dependent checks in isolation as previously documented.
- Visual: `npm run test:visual:auth` (existing production-CSP runner, separate new auth visuals).

The four existing login images and all 24 new auth images listed above remain **PENDING owner review**. No baseline was generated, compared, updated or approved in this fix. After production-config placement, Playwright may include the existing production-csp project suffix in the new baseline paths; screenshot names/options in the visual spec remain unchanged and no files were renamed by the agent.

Next loads .env.local automatically in both runners on the owner's machine. The runners override the Supabase URL and publishable key to point at the local stub, and the new auth pages do not use any other server secret, but other env values from .env.local are present in the test server process. Hardening the runners to ignore .env.local is a separate, unscheduled change.

NOT RUN: browser, Playwright (including discovery/listing), either runner/server/stub, production build/start, live test, SQL/database, Supabase CLI, Dashboard, email, Gemini, deployment, push or snapshot operation. The agent did not open/read/print .env.local or Test/.env. Offline Vitest uses the existing env-safe method: strip every RUN_ variable in the child process, envDir:false and maxWorkers:2. No guard, allowlist or file outside this fix's five paths changed.


Part 2B-fix verification: `npm run typecheck` PASS; `npm run lint` PASS; related offline Vitest 6 files / 61 passed / 0 skipped / 0 failed. Full two-worker Vitest: **143 files passed, 6 skipped, 149 total; 1,753 passed, 54 skipped, 0 failed, 1,808 total**, 49.97 seconds. Delta against the 1,753/54 baseline: **zero**. Test invocation used the installed Vitest Node API with run:true, watch:false, maxWorkers:2 and Vite envDir:false after stripping every RUN_ variable from the child process. No browser spec was executed. git diff --check and staged whitespace checks PASS. Static comparison confirms the only package change is the new script, the only config changes are the two regex alternations, and the evidence change is append-only. Exactly the five approved paths changed.


Part 2B stub-realism fix: the seven error bodies in the new recover/verify/PUT-user handlers now use numeric HTTP code, string error_code and msg so installed auth-js 2.117.2 can recognize the structured errors, with pre-existing handlers, statuses and fixtures unchanged; typecheck/lint and whitespace checks pass, affected Vitest passes 102/102 across six files and full env-safe two-worker Vitest passes 1,753 with 54 skipped and zero failures across 149 files (zero baseline delta).
The owner must rerun the full tests/auth-recovery.spec.ts browser spec to verify the weak/same-password and subsequent cases, since no browser, Playwright, server/stub, live test, SQL, CLI, email, deployment or snapshot operation ran here and neither .env.local nor Test/.env was opened.


## Part 2B-final - confirm origin, navigation links and recovery visuals

Owner diagnostics found that next start reports request.url on localhost while the browser posts with Origin 127.0.0.1:3100. The previous origin rejection and absolute localhost redirect prevented Continue navigation under production CSP. Confirmation now returns a 303 with a relative Location drawn only from fixed paths and allowlisted reason/purpose values. All SAFE_HEADERS, SDK-header precedence, cookie chunks/removals, non-consuming GET/HEAD and 405 behavior are preserved.

An explicit Origin may match request.url or its protocol plus a bounded Host header. Host is comparison input only: it never builds a URL, redirect or email link, and X-Forwarded-Host is ignored. This is an owner-approved narrow exception to the earlier no-Host-input rule about building emailed URLs. Cross-site Fetch Metadata still always rejects; absent/null Origin requires same-origin Fetch Metadata; explicit mismatch cannot be overridden by Fetch Metadata. Live behavior on Vercel Preview remains unverified.

Both form submits use primary styling and generic failure uses the fixed Try again retry label. Resend remains secondary. Navigation retains native anchors with the existing primary/ghost button classes and sizes; sign-out Back remains a ghost Button with its original action. Existing button CSS already supplies inline-flex centering, no underline, focus ring and hover, so no stylesheet addition was necessary. Forgot-password description now belongs to the non-accepted form state, the h1 remains, and the cooldown paragraph uses an existing zero-margin class.

Offline tests extend the existing route/form/page-component coverage for bounded Host handling, ignored forwarded Host, relative token-free redirects, button variants, retry copy, accepted-description removal and native anchors. The new login-page test initially needed the same child-component isolation as the other server-page tests; a local LoginForm mock fixes the test harness without editing LoginForm or weakening assertions.

### Part 2B-final offline and functional results

- npm run typecheck: PASS; npm run lint: PASS; git diff --check: PASS.
- Affected Vitest: 5 files, 97 passed, no failures/skips. Full env-safe Vitest: 143 files passed, 6 skipped (149); 1,760 tests passed, 54 skipped, 1,815 reported total, no failures, 77.40 seconds. Delta from 1,753/54: +7 passing cases (6 Host/forwarded-Host cases and 1 login-page component case), no skip delta. Existing cases gain assertions without increasing their counts. RUN_ variables were stripped in the child process, Vite envDir:false and maxWorkers:2 were used.
- Initial full run: 1,759 passed, 54 skipped, one failure in SetPasswordForm > announces safe failure error because the focus effect had not run when immediately asserted. The assertion now waits for the same required focus; the full rerun passes. No app timing or accessibility behavior changed for this test adjustment.
- Removed exactly 16 stale untracked auth-recovery-*-production-csp-win32.png candidates after checking every resolved path and confirming no tracked file was selected.
- npx playwright test tests/auth-recovery.spec.ts: 17 passed (23.1 seconds), no failures/skips.
- npx playwright test tests/login-shell.spec.ts: 15 passed (23.0 seconds), no failures/skips or assertion edits.
- Ports 3000, 3100 and 54329 were clear before each browser invocation; both functional runners cleaned up their servers and stub.

### Production-CSP first run and pending images

npx playwright test --config=playwright.production.config.ts: 43 tests, 15 passed, 28 failed, no skipped (1.6 minutes). These are precisely the expected first-run failures: 24 recovery tests report "A snapshot doesn't exist ... writing actual"; four login comparisons differ. The CSP check "enforced production policy has no violations across core routes, 404, login error, and editor export" passes. Visual-shell has 14 passed and only the four login failures below; home, editor and scrubber baselines pass. No unexpected failure, navigation failure or difference outside the four login images occurred. No snapshot-update option was used. The runner/stub exited and all three required ports were clear before the stability invocation.

Each recovery failure is named `recovery <state> <theme>` within desktop 1440x900 or mobile 390x844. The following exact candidate names identify all 24 failed tests by state/theme/viewport. Every candidate is **PENDING owner approval**, deliberately UNTRACKED and uncommitted:

- `auth-recovery-continue-recovery-dark-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-continue-recovery-dark-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-continue-recovery-light-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-continue-recovery-light-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-forgot-accepted-dark-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-forgot-accepted-dark-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-forgot-accepted-light-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-forgot-accepted-light-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-forgot-idle-dark-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-forgot-idle-dark-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-forgot-idle-light-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-forgot-idle-light-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-link-error-dark-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-link-error-dark-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-link-error-light-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-link-error-light-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-set-password-idle-dark-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-set-password-idle-dark-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-set-password-idle-light-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-set-password-idle-light-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-set-password-success-dark-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-set-password-success-dark-mobile-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-set-password-success-light-desktop-production-csp-win32.png` - PENDING owner approval.
- `auth-recovery-set-password-success-light-mobile-production-csp-win32.png` - PENDING owner approval.

The four expected existing visual-shell test failures and image differences, all **PENDING owner approval**; tracked baselines remain untouched:

- desktop 1440x900 > login light: `login-light-desktop-production-csp-win32.png` (17,377 differing pixels).
- desktop 1440x900 > login dark: `login-dark-desktop-production-csp-win32.png` (17,574 differing pixels).
- mobile 390x844 > login light: `login-light-mobile-production-csp-win32.png` (10,725 differing pixels).
- mobile 390x844 > login dark: `login-dark-mobile-production-csp-win32.png` (10,885 differing pixels).

### Stability and final boundaries

npm run test:visual:auth: **24 passed**, no failures/skips (24.7 seconds), using the production-CSP config and the 24 untracked candidates above. This is repeatability evidence, not owner visual approval. All 24 new recovery candidates and all four existing login differences remain **PENDING owner approval**. No tracked PNG/snapshot or visual-spec name, option, mask, threshold or baseline was changed. No update-snapshots option was used. All runner/stub servers exited; ports 3000, 3100 and 54329 were verified clear after the final run, with no unrelated process killed.

The only untracked files are the 24 candidates in tests/auth-recovery-visual.spec.ts-snapshots/. Source/test/evidence edits are committed separately from these images. No real env file was opened, read, printed or logged by this agent; the acknowledged existing Next runner env-loading limitation above still applies. SDK/session behavior was exercised only against the local synthetic stub.

NOT RUN: live Supabase, Vercel Preview/hosted behavior, email delivery or template application, SQL/database, Supabase CLI, deployment and push. Owner visual acceptance and the four tracked login baseline updates remain pending; no hosted readiness or visual approval is claimed.


## Part 2B-polish

Reused the existing cd-login-form token gap between the unchanged Account paragraph and password form, and moved the mouse to (0, 0) and blurred the active element immediately before each recovery screenshot without changing names/options/thresholds; typecheck, lint, affected Vitest (33 passed across 2 files), full env-safe two-worker Vitest (1,760 passed / 54 skipped, zero baseline delta) and git diff --check pass, with no component-test or CSS edit needed.
After deleting only the 24 untracked PNG candidates, npm run test:visual:auth reported exactly 24 expected missing-snapshot failures with no other errors, its repeat passed 24/24, and npx playwright test tests/auth-recovery.spec.ts passed 17/17; ports 3000/3100/54329 were clear before each run and after server cleanup, all 24 regenerated PNGs remain untracked/unstaged and PENDING owner approval alongside the four prior login differences, no tracked PNG/config/Part 2A file or real env file was touched, and live Supabase, Vercel, email, SQL, Supabase CLI, deployment, push and other Playwright suites were NOT RUN.
