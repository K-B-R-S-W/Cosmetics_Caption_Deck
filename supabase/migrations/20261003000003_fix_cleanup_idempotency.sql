-- Fix cleanup_expired_jobs to only select unexpired active jobs ('reserved', 'uploading', 'queued')
-- Once transitioned to 'expired', they are not picked up again, preserving idempotency.
create or replace function public.cleanup_expired_jobs(p_batch_size integer default 50)
returns table (
  cleaned_job_id uuid,
  audio_path_to_delete text,
  previous_status text
)
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  r record;
begin
  for r in
    select id, audio_path, owner_id, expected_audio_bytes, created_at, status
    from public.transcription_jobs
    where status in ('reserved', 'uploading', 'queued')
      and (expires_at < now() or created_at < now() - interval '1 hour')
    order by created_at asc
    limit p_batch_size
    for update skip locked
  loop
    cleaned_job_id := r.id;
    audio_path_to_delete := r.audio_path;
    previous_status := r.status;

    update public.transcription_jobs
    set status = 'expired',
        updated_at = now()
    where id = r.id;

    update public.user_usage_daily
    set reserved_count = greatest(0, reserved_count - 1),
        reserved_audio_bytes = greatest(0, reserved_audio_bytes - coalesce(r.expected_audio_bytes, 0)),
        updated_at = now()
    where user_id = r.owner_id
      and usage_date = (r.created_at at time zone 'utc')::date;

    return next;
  end loop;
end;
$$;

revoke all on function public.cleanup_expired_jobs(integer) from public, anon, authenticated;
grant execute on function public.cleanup_expired_jobs(integer) to service_role;

notify pgrst, 'reload schema';
