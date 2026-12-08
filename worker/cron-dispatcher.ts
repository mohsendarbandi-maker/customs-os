export const CRON_SCHEDULES = {
  '* * * * *': [
    'send-chat-push',
    'send-reminders',
    'messenger-outbox-delivery',
    'telegram-document-archive',
    'knowledge-ocr-worker',
  ],
  '0 15 * * *': ['daily-report'],
} as const;

export type CronJobName = (typeof CRON_SCHEDULES)[keyof typeof CRON_SCHEDULES][number];
export type CronJobHandlers = Record<CronJobName, () => Promise<void>>;

export function getCronJobs(cron: string): readonly CronJobName[] {
  return CRON_SCHEDULES[cron as keyof typeof CRON_SCHEDULES] ?? [];
}

export async function dispatchCronSchedule(
  cron: string,
  handlers: CronJobHandlers,
  logger: Pick<Console, 'error'> = console,
): Promise<void> {
  const jobs = getCronJobs(cron);
  if (jobs.length === 0) return;

  const results = await Promise.allSettled(jobs.map((job) => handlers[job]()));
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      logger.error('[Customs Cron] job failed:', jobs[index], result.reason);
    }
  });
}

/**
 * Ported implementations replace these no-op handlers in subsequent PRs.
 * Keeping the schedule active before a job is ported is safe: it does not
 * call Supabase, mutate D1, or claim that the underlying work completed.
 */
export function createCronJobStubs(
  logger: Pick<Console, 'info'> = console,
): CronJobHandlers {
  const notYetPorted = (job: CronJobName) => async () => {
    logger.info('[Customs Cron] handler not ported yet:', job);
  };

  return {
    'send-chat-push': notYetPorted('send-chat-push'),
    'send-reminders': notYetPorted('send-reminders'),
    'messenger-outbox-delivery': notYetPorted('messenger-outbox-delivery'),
    'telegram-document-archive': notYetPorted('telegram-document-archive'),
    'knowledge-ocr-worker': notYetPorted('knowledge-ocr-worker'),
    'daily-report': notYetPorted('daily-report'),
  };
}
