import worker, { type Env } from './index';
import { createCronJobStubs, dispatchCronSchedule } from './cron-dispatcher';

interface ScheduledControllerLike {
  cron: string;
  scheduledTime: number;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

type WorkerWithScheduled = typeof worker & {
  scheduled?: (
    controller: ScheduledControllerLike,
    env: Env,
    context: ExecutionContextLike,
  ) => void;
};

const workerWithScheduled = worker as WorkerWithScheduled;

export default {
  ...worker,
  scheduled(
    controller: ScheduledControllerLike,
    env: Env,
    context: ExecutionContextLike,
  ): void {
    // Preserve feature-specific scheduled handlers added by independently
    // reviewed ports (for example Messenger D1 outbox and daily report).
    // Their own feature flags remain the final execution gate.
    workerWithScheduled.scheduled?.(controller, env, context);

    // Keep the generic no-op dispatcher for jobs that have not been ported.
    // It does not replace or swallow the Worker's own scheduled handler.
    context.waitUntil(
      dispatchCronSchedule(controller.cron, createCronJobStubs(console, env)),
    );
  },
};
