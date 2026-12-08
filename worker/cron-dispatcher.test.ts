import { describe, expect, it, vi } from 'vitest';
import {
  createCronJobStubs,
  dispatchCronSchedule,
  getCronJobs,
  type CronJobHandlers,
} from './cron-dispatcher';

describe('Worker Cron dispatcher', () => {
  it('dispatches the five minute jobs for the every-minute trigger', () => {
    expect(getCronJobs('* * * * *')).toEqual([
      'send-chat-push',
      'send-reminders',
      'messenger-outbox-delivery',
      'telegram-document-archive',
      'knowledge-ocr-worker',
    ]);
  });

  it('dispatches only the daily report at 15:00 UTC', () => {
    expect(getCronJobs('0 15 * * *')).toEqual(['daily-report']);
  });

  it('does not dispatch jobs for an unknown schedule', async () => {
    const handler = vi.fn(async () => undefined);
    const handlers = Object.fromEntries(
      [
        'send-chat-push',
        'send-reminders',
        'messenger-outbox-delivery',
        'telegram-document-archive',
        'knowledge-ocr-worker',
        'daily-report',
      ].map((name) => [name, handler]),
    ) as CronJobHandlers;

    await dispatchCronSchedule('*/5 * * * *', handlers);
    expect(handler).not.toHaveBeenCalled();
  });

  it('runs only the handlers selected by the received cron expression', async () => {
    const calls: string[] = [];
    const handlers = Object.fromEntries(
      [
        'send-chat-push',
        'send-reminders',
        'messenger-outbox-delivery',
        'telegram-document-archive',
        'knowledge-ocr-worker',
        'daily-report',
      ].map((name) => [name, async () => { calls.push(name); }]),
    ) as CronJobHandlers;

    await dispatchCronSchedule('0 15 * * *', handlers);
    expect(calls).toEqual(['daily-report']);
  });

  it('logs individual failures without preventing other scheduled jobs', async () => {
    const calls: string[] = [];
    const error = vi.fn();
    const handlers = Object.fromEntries(
      [
        'send-chat-push',
        'send-reminders',
        'messenger-outbox-delivery',
        'telegram-document-archive',
        'knowledge-ocr-worker',
        'daily-report',
      ].map((name) => [
        name,
        async () => {
          calls.push(name);
          if (name === 'send-reminders') throw new Error('expected test failure');
        },
      ]),
    ) as CronJobHandlers;

    await dispatchCronSchedule('* * * * *', handlers, { error });
    expect(calls).toHaveLength(5);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      '[Customs Cron] job failed:',
      'send-reminders',
      expect.any(Error),
    );
  });

  it('keeps not-yet-ported jobs as explicit no-op stubs', async () => {
    const info = vi.fn();
    const handlers = createCronJobStubs({ info });
    await handlers['telegram-document-archive']();
    expect(info).toHaveBeenCalledWith(
      '[Customs Cron] handler not ported yet:',
      'telegram-document-archive',
    );
  });
});
