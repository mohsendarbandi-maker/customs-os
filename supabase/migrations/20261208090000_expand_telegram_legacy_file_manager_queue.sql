begin;

-- Keep the existing secret and Edge Function transport. Only broaden the
-- scheduler's discovery query: the worker now scans eligible file-manager
-- rows directly, rather than requiring a linked shipment_documents queue flag.
do $do$
declare
  existing_job record;
begin
  for existing_job in
    select jobid
    from cron.job
    where jobname = 'customs-os-shipment-document-telegram-archive-every-minute'
  loop
    perform cron.unschedule(existing_job.jobid);
  end loop;

  perform cron.schedule(
    'customs-os-shipment-document-telegram-archive-every-minute',
    '* * * * *',
    $job$
      select net.http_post(
        url := 'https://bjngfgiecvihofemptub.supabase.co/functions/v1/messenger-gateway',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-messenger-path', '/api/messenger/archive/legacy/process',
          'x-messenger-outbox-cron-secret',
            (select decrypted_secret
             from vault.decrypted_secrets
             where name = 'messenger_outbox_cron_secret'
             limit 1)
        ),
        body := jsonb_build_object(
          'organizationId', pending.organization_id::text,
          'limit', 3,
          'retryFailed', false
        ),
        timeout_milliseconds := 30000
      )
      from (
        select distinct organization_id
        from public.file_manager_files
        where is_archived = false
          and file_asset_id is null
          and storage_path is not null
          and metadata->>'legacyStorageBackend' = 'supabase'
          and coalesce(metadata->>'legacyStorageBucket', 'customs_documents') = 'customs_documents'
        order by organization_id
        limit 50
      ) as pending;
  end;
end;
$do$;

commit;
