Security problems to fix first
Literal secrets in code.
The migration sets the Vault secret to the fixed text captiondeck-cleanup-vault-secret. Your plan says credentials must not be embedded in migration SQL.
The same text is the fallback in /api/cron/cleanup, and the executor falls back to spike-test-secret-phase2 when SPIKE_SECRET is missing. Routes should fail closed when the env var is missing.
Replace both secrets with random values set through Vault and the dashboard.
Database functions callable by anyone. upsert_vault_secret, recover_stale_leases and trigger_cleanup_edge_function are security-definer functions in the public schema, and the migration has no revoke execute statements. I believe Supabase lets the public anon key call such functions through RPC. If so, anyone could overwrite or delete Vault secrets. Verify it, then revoke from public, anon and authenticated, and add a test that those roles are denied.
Extra public cleanup route. /api/cron/cleanup duplicates the Edge Function, has no production lock, and checks the token with a substring match (includes). The Edge Function also lets any request through if no secret env var is set. Delete the Vercel route and compare tokens exactly.
Cleanup logic bugs
In recover_stale_leases, the failure-history insert sits inside the handler that then re-raises the error. I'm fairly sure the rollback erases that row, so failures are never recorded.
The cleanup doesn't release quota, which your plan requires. It also rewrites failed and timed_out jobs to expired, and has no batch limit or cursor.
I couldn't confirm that expires_at.lt.now() works inside a PostgREST filter, because I believe now() may be treated as text there. The test must prove that a stale reserved job is cleaned through this path.
Fixtures weren't five clean four-minute recordings
fixture_4min_1 and _2 are byte-identical, and fixture_4min_speech has the same audio.
fixture_4min_4 is corrupt. ffmpeg reports invalid AAC packets, and the file decodes to about 186 s of its 240 s.
They're 44.1 kHz stereo m4a files of 1.9–5.7 MB, not the production format of 16 kHz mono WAV.
The 24-second maximum is far below the gate, so I expect a real run to pass. The evidence still has to be real.
What's good

The timed_out status and its unblock test, the double-run test for lease recovery, the Preview-only guard, maxDuration = 300, and the 401 checks all look right.