-- Run this read-only query BEFORE applying the Step 6 migration. Any legacy
-- object should be investigated before the capacity counter is initialized.
-- It returns metadata counts only: no object names, URLs, payloads, or secrets.

with checks as (
  select
    'legacy_transcription_audio_objects'::text as check_name,
    case when count(*) = 0 then 'PASS' else 'REVIEW' end as status,
    jsonb_build_object(
      'object_count', count(*),
      'known_bytes', coalesce(sum(
        case
          when coalesce(metadata ->> 'size', '') ~ '^[0-9]+$'
            then (metadata ->> 'size')::bigint
          else 0
        end
      ), 0),
      'instruction', 'Investigate every legacy object before applying Step 6; this query intentionally omits paths.'
    )::text as detail
  from storage.objects
  where bucket_id = 'transcription-audio'

  union all

  select
    'active_legacy_transcription_jobs',
    case when count(*) = 0 then 'PASS' else 'REVIEW' end,
    jsonb_build_object(
      'active_job_count', count(*),
      'instruction', 'Resolve or account for active legacy jobs before applying Step 6.'
    )::text
  from public.transcription_jobs
  where status in ('reserved', 'uploading', 'queued', 'processing')

  union all

  select
    'timed_out_upload_cleanup_gap',
    case when count(*) = 0 then 'PASS' else 'REVIEW' end,
    jsonb_build_object(
      'job_count', count(*),
      'instruction', 'Investigate timed-out upload jobs whose object path remains and whose capacity reservation has not been released.'
    )::text
  from public.transcription_jobs as tj
  where tj.status = 'timed_out'
    and tj.error_code = 'UPLOAD_TIMEOUT'
    and tj.audio_path is not null
    and (to_jsonb(tj) ->> 'storage_budget_released_at') is null

  union all

  select
    'transcription_audio_bucket',
    case when count(*) = 1 then 'PASS' else 'FAIL' end,
    jsonb_build_object(
      'bucket_count', count(*),
      'public', bool_or(public),
      'file_size_limit', max(file_size_limit),
      'allowed_mime_types', max(allowed_mime_types::text)
    )::text
  from storage.buckets
  where id = 'transcription-audio'
)
select check_name, status, detail
from checks
order by check_name;
