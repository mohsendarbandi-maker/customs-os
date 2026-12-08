import worker, { type Env } from './index';
import { createCronJobStubs, dispatchCronSchedule } from './cron-dispatcher';

interface ScheduledControllerLike {
  cron: string;
  scheduledTime: number;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  ...worker,
  scheduled(
    controller: ScheduledControllerLike,
    _env: Env,
    context: ExecutionContextLike,
  ): void {
    context.waitUntil(
      dispatchCronSchedule(controller.cron, createCronJobStubs(console, _env)),
    );
  },
};
