# Content Security Policy operations

CaptionDeck generates a fresh nonce for every document request in `proxy.ts`.
The same CSP header is forwarded with the request so Next.js can apply that
nonce to framework scripts and the pre-paint theme script.

## Modes

- `NODE_ENV=development` sends `Content-Security-Policy-Report-Only`.
- `NODE_ENV=production` sends enforced `Content-Security-Policy`. This covers
  Vercel Preview, Vercel Production, and local `next start`.
- Setting `CSP_MODE` to the exact value `report-only` switches a production
  build back to `Content-Security-Policy-Report-Only`. Any other value,
  including different casing or surrounding whitespace, keeps enforcement on.

Do not set `CSP_MODE` during normal operation. It is an emergency kill switch,
not a permanent compatibility mode.

## Vercel rollback procedure

If enforcement blocks required application behavior:

1. Set `CSP_MODE=report-only` for the affected Vercel environment and create a
   new deployment. Vercel environment-variable changes apply only to new
   deployments, so changing the setting without redeploying is insufficient.
2. Verify that the new deployment sends only
   `Content-Security-Policy-Report-Only`, then capture the violation reports and
   browser console evidence needed for a permanent policy or application fix.
3. Alternatively, use Vercel Instant Rollback for Production to restore a
   previously known-good deployment without rebuilding. An Instant Rollback
   restores the previous deployment configuration; it does not apply newly
   changed environment variables.
4. After fixing and validating Preview, remove `CSP_MODE` and deploy again to
   restore enforcement. If Production was rolled back, promote the validated
   deployment or undo the rollback according to the Vercel deployment runbook.

References:

- [Managing Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)
- [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback)
