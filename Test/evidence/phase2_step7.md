# Phase 2 Step 7 evidence

Status: **PENDING (owner action)**

This file is an evidence template. Empty fields and `PENDING (owner action)`
labels are not results. Do not paste credentials, cookies, signed upload tokens,
private object paths, response bodies, or Vault values here.

## Migration parity

Result: **PENDING (owner action)**

Command:

```powershell
npx supabase migration list --linked
```

- Local Step 7 migration: `20261015074848_phase2_step7_executor_lifecycle.sql`
- Remote migration entry: _owner fill-in_
- Parity conclusion: _owner fill-in_

## Step 7 read-only verification

Result: **PENDING (owner action)**

Command:

```powershell
npx supabase db query --linked --file supabase/verification/step7_readonly.sql
```

- Run date/time UTC: _owner fill-in_
- Checks reported: _owner fill-in_
- PASS count: _owner fill-in_
- FAIL/REVIEW rows: _owner fill-in_

## Opt-in live-suite result

Result: **PENDING (owner action)**

Command:

```powershell
$env:RUN_LIVE_DB_TESTS='1'
npm run test:executor:live
Remove-Item Env:RUN_LIVE_DB_TESTS
```

- Run date/time UTC: _owner fill-in_
- Passed: _owner fill-in_
- Failed: _owner fill-in_
- Skipped: _owner fill-in_
- Cleanup confirmation: _owner fill-in_

## Deployed Preview identity

Result: **PENDING (owner action)**

- Preview URL reviewed without recording query strings: _owner fill-in_
- Deployed commit SHA: _owner fill-in_
- Deployment environment confirmed as Preview: _owner fill-in_
- Configured Vercel function region: `bom1`
- Observed function region: _owner fill-in_

## Authenticated five-fixture executor gate

Result: **PENDING (owner action)**

Command:

```powershell
$env:RUN_LIVE_DB_TESTS='1'
$env:RUN_EXECUTOR_GATE='1'
npm run test:executor:gate
Remove-Item Env:RUN_EXECUTOR_GATE
Remove-Item Env:RUN_LIVE_DB_TESTS
```

| Fixture | HTTP | Terminal status | Download ms | Gemini ms | Parse ms | DB write ms | Cleanup ms | Total ms | Model | Cleanup pending | Edge region | Function region |
|---|---:|---|---:|---:|---:|---:|---:|---:|---|---|---|---|
| `fixture_4min_1.wav` |  |  |  |  |  |  |  |  |  |  |  |  |
| `fixture_4min_2.wav` |  |  |  |  |  |  |  |  |  |  |  |  |
| `fixture_4min_3.wav` |  |  |  |  |  |  |  |  |  |  |  |  |
| `fixture_4min_4.wav` |  |  |  |  |  |  |  |  |  |  |  |  |
| `fixture_4min_5.wav` |  |  |  |  |  |  |  |  |  |  |  |  |

### Latency summary

- p50 total: **PENDING (owner action)**
- p95 total: **PENDING (owner action)**
- max total: **PENDING (owner action)**
- Threshold: p95 must be no more than 240000 ms.

### Cleanup and capacity evidence

- Gate-user `cleanup_pending` rows after cleanup: **PENDING (owner action)**
- Remaining objects under the gate user's Storage prefix, excluding
  `.emptyFolderPlaceholder`: **PENDING (owner action)**
- Starting `transcription_storage_capacity.reserved_bytes`: **PENDING (owner action)**
- Ending `transcription_storage_capacity.reserved_bytes`: **PENDING (owner action)**
- Test project deleted: **PENDING (owner action)**
- Test user deleted: **PENDING (owner action)**

## Known gaps

No Known gap is marked verified or closed by this template. Update the canonical
Known gaps list only after the corresponding owner-run evidence has been
captured and reviewed.

## Owner sign-off

- Evidence recorded by: _owner fill-in_
- Review date: _owner fill-in_
- Step 7 accepted: **PENDING (owner action)**
