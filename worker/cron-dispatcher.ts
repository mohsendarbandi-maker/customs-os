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

export type CronEnvironment = Partial<Record<
  | 'CRON_SEND_CHAT_PUSH_ENABLED'
  | 'CRON_SEND_REMINDERS_ENABLED'
  | 'CRON_MESSENGER_OUTBOX_DELIVERY_ENABLED'
  | 'CRON_TELEGRAM_DOCUMENT_ARCHIVE_ENABLED'
  | 'CRON_KNOWLEDGE_OCR_WORKER_ENABLED'
  | 'CRON_DAILY_REPORT_ENABLED',
  string
>>;

const CRON_ENABLED_FLAGS: Record<CronJobName, keyof CronEnvironment> = {
  'send-chat-push': 'CRON_SEND_CHAT_PUSH_ENABLED',
  'send-reminders': 'CRON_SEND_REMINDERS_ENABLED',
  'messenger-outbox-delivery': 'CRON_MESSENGER_OUTBOX_DELIVERY_ENABLED',
  'telegram-document-archive': 'CRON_TELEGRAM_DOCUMENT_ARCHIVE_ENABLED',
  'knowledge-ocr-worker': 'CRON_KNOWLEDGE_OCR_WORKER_ENABLED',
  'daily-report': 'CRON_DAILY_REPORT_ENABLED',
};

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
  env: CronEnvironment = {},
): CronJobHandlers {
  const notYetPorted = (job: CronJobName) => async () => {
    if (env[CRON_ENABLED_FLAGS[job]] !== 'true') {
      logger.info('[Customs Cron] handler disabled by default:', job);
      return;
    }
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
