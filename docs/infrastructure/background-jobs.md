# Background Jobs

A customer clicks **Place order**. The server writes the order, sends a receipt email, generates a PDF
invoice and updates a search index. The email provider is slow, so the customer waits eleven seconds and
clicks again. Now there are two orders and two invoices.

Some work does not belong inside the request. A receipt email, a PDF, a nightly cleanup or a report can
finish a minute later without changing what the customer sees. Moving that work to a **background job**
makes the request fast, makes the slow part retryable, and stops a failing email provider from failing the
checkout.

## What you will learn

- How to decide whether work belongs in the request or in a job
- How a queue, a job, a producer and a worker fit together
- How to run a BullMQ queue in NestJS
- How to set retries, backoff and a deterministic job id
- How to run a job on a schedule with cron
- Why every instance running the same cron is a bug
- How to keep exactly one scheduler across many instances
- How time zones and daylight saving break schedules
- How to make a job idempotent and observable
- How to test a worker without a live queue

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Background job** | Work that runs outside the request that caused it. |
| **Queue** | A waiting line of jobs, stored until a worker takes one. |
| **Producer** | The code that adds a job to a queue. |
| **Worker** | The process that takes a job and runs it. |
| **Consumer** | Another name for a worker that reads from a queue. |
| **Job id** | The unique name of a job, used to prevent duplicates. |
| **Retry** | Running a failed job again. |
| **Backoff** | Waiting longer before each retry. |
| **Idempotent** | Safe to run more than once with the same result. |
| **Cron** | A five-field schedule: minute, hour, day of month, month, day of week. |
| **Repeatable job** | A job produced again on a schedule. BullMQ now calls this a Job Scheduler. |
| **Leader election** | Choosing one instance to perform a shared task. |
| **Dead letter** | A job kept after it failed every attempt, for inspection. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Decide | What to move out of the request, and what must stay |
| Produce | Adding a job, naming it, preventing duplicates |
| Consume | Work, concurrency, retries, backoff, failure |
| Schedule | Cron fields, intervals, time zones, daylight saving |
| Coordinate | One scheduler across many instances |
| Safety | Idempotency, ordering, shutdown, limits |
| Observe | Queue depth, failures, job duration |
| Test | Workers without a broker, schedules without waiting |

## Decide what belongs in a job

A request should do only what the response depends on. Anything else can be queued.

| Work | In the request? | Why |
|---|---|---|
| Validate the order | Yes | The response must report an invalid order |
| Write the order and items | Yes | The customer must see a confirmed order |
| Charge the card | Yes, or a deliberate async flow | Money needs a clear result |
| Send the receipt email | No | The customer does not wait for it |
| Generate a PDF invoice | No | Slow and retryable |
| Update a search index | No | Eventual consistency is acceptable |
| Nightly cleanup | No | It has no request |

If a job fails, the user must still get a correct answer. That means the request cannot depend on the job
result, unless the job is the product itself, such as a video export with a status endpoint.

## Choose the tool

Three tools appear in this book. They solve different problems.

| Tool | Best for | Storage | Survives a restart |
|---|---|---|---|
| `@nestjs/schedule` | Work inside one application on a timer | None | The schedule re-registers on boot |
| BullMQ | Jobs that need retries, concurrency and a queue | Redis | Yes |
| RabbitMQ | Messages between services, routing and fan-out | Broker | Yes |

Use `@nestjs/schedule` for a small interval task in a single instance. Use BullMQ when the work must
survive a crash, retry with backoff, or run on a dedicated worker. Use RabbitMQ when the message is a
business event that other services consume. [RabbitMQ](../messaging/rabbitmq.md) owns the message routing
model.

## Install and register the queue

```bash
npm install @nestjs/bullmq bullmq
```

```ts title="src/app.module.ts (excerpt)"
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ReportsModule } from './reports/reports.module';

@Module({
  imports: [
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST ?? '127.0.0.1',
        port: Number(process.env.REDIS_PORT ?? 6379),
      },
    }),
    ReportsModule,
  ],
})
export class AppModule {}
```

`forRoot` stores the Redis connection once for the whole application. `registerQueue` below creates the
queue named `reports`, and other providers inject it by that name.

```ts title="src/reports/reports.module.ts"
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ReportsController } from './reports.controller';
import { ReportsProcessor } from './reports.processor';
import { ReportsService } from './reports.service';

@Module({
  imports: [BullModule.registerQueue({ name: 'reports' })],
  controllers: [ReportsController],
  providers: [ReportsService, ReportsProcessor],
})
export class ReportsModule {}
```

```bash
docker run --rm -p 6379:6379 redis:7-alpine
```

```text
1:C 03 Dec 2026 10:14:02.118 # Server initialized
1:M 03 Dec 2026 10:14:02.119 * Ready to accept connections tcp
```

## Produce a job

The controller returns immediately. The producer adds one job and does not wait for the work.

```ts title="src/reports/reports.service.ts"
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';

@Injectable()
export class ReportsService {
  constructor(@InjectQueue('reports') private readonly reports: Queue) {}

  async requestReport(reportId: string) {
    await this.reports.add(
      'render',
      { reportId },
      {
        jobId: `report-${reportId}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 1_000 },
        removeOnComplete: 1_000,
        removeOnFail: 5_000,
      },
    );

    return { status: 'queued', reportId };
  }
}
```

```ts title="src/reports/reports.controller.ts (excerpt)"
@Post(':id/render')
@HttpCode(202)
request(@Param('id') id: string) {
  return this.reports.requestReport(id);
}
```

`202 Accepted` says "I took the work, it is not finished". The response body tells the client what to
poll.

`jobId` is the important line. Adding a job with an id that already exists does nothing, so a double click
or a retried request produces one job. Two rules come with it:

- A custom job id must not contain `:`. BullMQ uses the colon inside its Redis keys. Use `report-42`, not
  `report:42`.
- If the old job was removed by `removeOnComplete` or `removeOnFail`, the id is free again and the job can
  be added a second time.

## Consume a job

A worker extends `WorkerHost` and implements `process`. Returning normally marks the job complete;
throwing marks it failed and schedules a retry.

```ts title="src/reports/reports.processor.ts"
import { Processor, WorkerHost, OnWorkerEvent } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';

@Processor('reports')
export class ReportsProcessor extends WorkerHost {
  private readonly logger = new Logger(ReportsProcessor.name);

  constructor(private readonly renderer: ReportRenderer) {
    super();
  }

  async process(job: Job<{ reportId: string }>): Promise<{ bytes: number }> {
    this.logger.log({ event: 'report.started', jobId: job.id, reportId: job.data.reportId });

    const pdf = await this.renderer.render(job.data.reportId);
    return { bytes: pdf.length };
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error) {
    this.logger.error({
      event: 'report.failed',
      jobId: job.id,
      attemptsMade: job.attemptsMade,
      error: error.message,
    });
  }
}
```

```ts title="src/reports/report.renderer.ts (excerpt)"
import { Injectable } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';

@Injectable()
export class ReportRenderer {
  constructor(private readonly storage: StorageService) {}

  async render(reportId: string): Promise<Buffer> {
    const existing = await this.storage.find(reportId);
    if (existing) return existing;

    return this.storage.put(reportId, await this.build(reportId));
  }

  private async build(reportId: string): Promise<Buffer> {
    return Buffer.from(`pdf for ${reportId}`);
  }
}
```

`attempts: 5` means the job can fail four times and succeed on the fifth. `backoff` waits 1 second, then
2, then 4, then 8. A permanent failure, such as a missing report, should not be retried. BullMQ exports an
`UnrecoverableError` for exactly that case: throwing it fails the job immediately and skips the remaining
attempts.

### Make the job idempotent

A retry can happen after the work already succeeded but before the result was recorded. The worker must
be safe to run again.

```ts title="src/reports/report.renderer.ts (excerpt)"
async render(reportId: string) {
  const existing = await this.storage.find(reportId);
  if (existing) return existing;

  const pdf = await this.build(reportId);
  return this.storage.put(reportId, pdf);
}
```

`find` then `put` is not atomic under concurrency. If two workers can run the same job, use a unique
constraint or a conditional write in storage, not only a read first. [Reliability](../advanced/reliability.md)
covers idempotency keys in depth. To skip retries for a permanent failure, throw BullMQ's
`UnrecoverableError` instead of a plain `Error`.

### Limit concurrency

```ts title="src/reports/reports.processor.ts (excerpt)"
@Processor('reports', { concurrency: 2 })
export class ReportsProcessor extends WorkerHost {
```

Two jobs per worker at a time. A PDF render is CPU heavy, so a high concurrency makes every request slower
instead of faster. Keep heavy work in a separate process from the HTTP server when the load grows.

## Run work on a schedule

Cron is a five-field pattern. Read it left to right.

```text
*  *  *  *  *
|  |  |  |  |
|  |  |  |  +-- day of week (0 = Sunday)
|  |  |  +----- month (1 to 12)
|  |  +-------- day of month (1 to 31)
|  +----------- hour (0 to 23)
+-------------- minute (0 to 59)
```

| Pattern | Meaning |
|---|---|
| `0 3 * * *` | Every day at 03:00 |
| `*/15 * * * *` | Every 15 minutes |
| `0 9 * * 1` | Every Monday at 09:00 |
| `0 0 1 * *` | First day of each month at midnight |

For a task that belongs to one application and does not need retries, `@nestjs/schedule` is enough.

```bash
npm install @nestjs/schedule
```

```ts title="src/app.module.ts (excerpt)"
import { ScheduleModule } from '@nestjs/schedule';

@Module({
  imports: [ScheduleModule.forRoot()],
})
export class AppModule {}
```

```ts title="src/jobs/cleanup.job.ts"
@Injectable()
export class CleanupJob {
  private readonly logger = new Logger(CleanupJob.name);

  constructor(private readonly drafts: DraftService) {}

  @Cron('0 3 * * *', { timeZone: 'UTC' })
  async closeStaleDrafts() {
    const closed = await this.drafts.closeOlderThan(30);
    this.logger.log({ event: 'drafts.closed', closed });
  }
}
```

`timeZone: 'UTC'` matters. Without it, the schedule uses the server's local zone, and three replicas in
different regions run at different moments.

## One scheduler across many instances

`@Cron` runs in every process that loads the module. Three replicas send three emails, close three sets of
drafts and log three times. This is the most common scheduling bug in production.

There are three honest fixes.

| Fix | How it works | Trade-off |
|---|---|---|
| Queue scheduler | One job is produced for the whole system | Needs Redis |
| Leader lock | One instance holds a lease and runs the task | Lease bugs can duplicate work |
| Separate scheduler process | Only one process loads the schedule | One more deployment unit |

The queue option is the simplest correct one. A BullMQ Job Scheduler is stored once in Redis, keyed by its
scheduler id, so every replica calling `upsertJobScheduler` with the same id updates the same scheduler
instead of creating a second one.

```ts title="src/jobs/scheduler.service.ts"
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { Queue } from 'bullmq';

@Injectable()
export class SchedulerService implements OnApplicationBootstrap {
  constructor(@InjectQueue('maintenance') private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    await this.queue.upsertJobScheduler(
      'close-stale-drafts',
      { pattern: '0 0 3 * * *', tz: 'UTC' },
      {
        name: 'close-stale-drafts',
        data: { olderThanDays: 30 },
        opts: { attempts: 3, backoff: { type: 'exponential', delay: 5_000 } },
      },
    );
  }
}
```

```ts title="src/jobs/maintenance.processor.ts"
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { DraftService } from '../drafts/draft.service';

@Processor('maintenance')
export class MaintenanceProcessor extends WorkerHost {
  constructor(private readonly drafts: DraftService) {
    super();
  }

  async process(job: Job<{ olderThanDays: number }>) {
    if (job.name === 'close-stale-drafts') {
      return { closed: await this.drafts.closeOlderThan(job.data.olderThanDays) };
    }

    throw new Error(`Unknown job: ${job.name}`);
  }
}
```

The pattern has six fields here: second, minute, hour, day of month, month, day of week. BullMQ also
accepts five fields. Every replica calls `upsertJobScheduler` on boot, and because the scheduler id is the
same, the second call updates the first rather than adding a duplicate.

Register `SchedulerService` and `MaintenanceProcessor` as providers of the module that imports
`BullModule.registerQueue({ name: 'maintenance' })`. A scheduler with no worker produces jobs that nothing
consumes, which looks exactly like a schedule that never ran.

!!! note "Check before publishing"

    BullMQ 6 removed the legacy `repeat` option in favour of Job Schedulers, and
    `upsertJobScheduler` is the documented replacement. Confirm that the `@nestjs/bullmq` version in your
    project supports the BullMQ version you install before copying this section.

A worker can still run the same job twice if two workers pick up two different produced jobs. Idempotency
is still required. The scheduler removes duplicate production, not duplicate execution.

### A leader lock, if you cannot use a queue

```ts title="src/jobs/leader.service.ts (excerpt)"
async tryBecomeLeader(): Promise<boolean> {
  const result = await this.redis.set(
    'jobs:cleanup:leader',
    this.instanceId,
    'PX',
    60_000,
    'NX',
  );

  return result === 'OK';
}
```

The instance that wins runs the task and renews the lease. If it dies, the lease expires and another
instance takes over. Renewal must happen well before expiry, and the task must be idempotent anyway,
because a pause longer than the lease allows a second instance to start. [Distributed Systems](../advanced/distributed-systems.md)
explains leases and fencing tokens.

## Time zones and daylight saving

A schedule at 02:30 local time does not exist on the day a clock jumps forward. A schedule at 01:30 runs
twice when it jumps back.

- Store and schedule in UTC for infrastructure work: cleanup, reports, backups.
- Use a named zone only for a business rule tied to a place, such as "09:00 in the shop's time zone".
- Test the days around a clock change, not only a normal day.

```ts title="src/jobs/daily-summary.job.ts (excerpt)"
@Cron('0 9 * * *', { timeZone: 'Europe/Berlin' })
async sendDailySummary() {
  await this.summaries.sendForYesterday();
}
```

## Observe the queue

A job queue fails quietly. Jobs pile up, nothing crashes, and a customer waits for an email that will
never arrive.

| Signal | Why it matters |
|---|---|
| Waiting count | A growing backlog means too little capacity |
| Active count | How much work is running now |
| Failed count | Work that needs a human |
| Oldest waiting job age | Better than depth for spotting a stall |
| Job duration | Finds the slow job before it blocks the queue |
| Retry rate | A dependency failing intermittently |

```ts title="src/jobs/queue.health.ts"
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';

@Injectable()
export class QueueHealth {
  private readonly logger = new Logger(QueueHealth.name);

  constructor(@InjectQueue('reports') private readonly queue: Queue) {}

  async logCounts() {
    const counts = await this.queue.getJobCounts('waiting', 'active', 'failed', 'delayed');
    this.logger.log({ event: 'queue.counts', queue: 'reports', ...counts });
  }
}
```

Alert on the oldest waiting job, not the raw count. A depth of 500 can be normal at noon and a stall at
midnight. [Observability](../advanced/observability.md) covers metrics and alerting.

## Shut down without losing work

A worker that exits mid job leaves the job locked until its lock expires. That is safe, but the customer
waits for the lock timeout.

```ts title="src/main.ts (excerpt)"
const app = await NestFactory.create(AppModule);
app.enableShutdownHooks();
await app.listen(3000, '0.0.0.0');
```

`enableShutdownHooks` makes NestJS call `onModuleDestroy` on providers, and the BullMQ module closes its
workers so they stop taking new jobs. The grace period in the deployment must be longer than the longest
job, or the orchestrator kills the process mid work. [Deployment](../advanced/production-deployment.md)
covers the timers.

## Test a worker

A worker is a class. Test it without Redis by calling `process` with a fake job.

```ts title="test/reports.processor.spec.ts"
const renderer = { render: jest.fn().mockResolvedValue(Buffer.from('pdf')) };
const processor = new ReportsProcessor(renderer as never);

it('renders the report named in the job', async () => {
  const job = { id: 'report-1', data: { reportId: 'r-1' } } as Job<{ reportId: string }>;

  await expect(processor.process(job)).resolves.toEqual({ bytes: 3 });
  expect(renderer.render).toHaveBeenCalledWith('r-1');
});
```

```ts title="test/reports.processor.spec.ts (retry case)"
it('lets the queue retry when rendering fails', async () => {
  renderer.render.mockRejectedValueOnce(new Error('storage unavailable'));
  const job = { id: 'report-2', data: { reportId: 'r-2' } } as Job<{ reportId: string }>;

  await expect(processor.process(job)).rejects.toThrow('storage unavailable');
});
```

For a real retry and schedule test, run Redis in Compose and use a test queue with a unique name. Delete
the queue in `afterAll` so the next run starts clean.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Sending email inside the request | A slow provider makes checkout slow | Enqueue a job |
| No deterministic job id | A double click sends two emails | `jobId` per business event |
| A colon in the job id | BullMQ rejects or miskeys the job | Use `-` as the separator |
| Retrying a permanent error | Five attempts for a missing record | Classify errors, or inspect failures |
| Unbounded retries | A broken dependency retries forever | Cap `attempts` and keep failures |
| `@Cron` in every replica | Duplicate work three times over | One scheduler, a lock, or one process |
| Local time zone by accident | Jobs run at the wrong hour after a deploy | Set `timeZone: 'UTC'` |
| No job timeout | One stuck job blocks a slot forever | Bound the work inside the job |
| Removing failed jobs immediately | No evidence for the next incident | Keep a bounded number |
| No queue metrics | A backlog is discovered by users | Track depth and oldest job age |

## Practice

!!! example "Exercise 1: Move the email out of the request"

    Add a `POST /orders/:id/confirm` route that writes the order and enqueues a receipt job. Time the
    route before and after. Stop the worker and confirm the route still returns quickly.

!!! example "Exercise 2: Prove deduplication"

    Send the same report request twice with the same `jobId`. Count the jobs in the queue. Then remove the
    job with `removeOnComplete` and send again. Explain why the second pair produced two jobs.

!!! example "Exercise 3: Break the colon rule"

    Use `jobId: 'report:42'` and record the error. Change it to `report-42` and confirm the job is
    accepted. Write one sentence explaining where the colon is used internally.

!!! example "Exercise 4: One scheduler, three replicas"

    Start three copies of the application with `@Cron` and count how many times the task runs in an hour.
    Replace the decorator with `upsertJobScheduler` and count again. Explain the difference.

!!! example "Exercise 5: See the backlog"

    Stop the worker, enqueue 50 jobs, and read `getJobCounts`. Start the worker and watch the counts
    change. Record the oldest waiting job age at its peak.

## Summary

- Move work out of the request when the response does not depend on it.
- A queue stores jobs, a producer adds them and a worker runs them.
- A deterministic job id prevents duplicates, and it must not contain a colon.
- Retries need a cap, backoff and idempotent work.
- Five-field cron means minute, hour, day, month and weekday. BullMQ also accepts a seconds field.
- `@Cron` runs in every instance; use one scheduler, a lock or a separate process for shared work.
- BullMQ Job Schedulers are stored once per scheduler id, so replicas update rather than duplicate them.
- Schedule infrastructure work in UTC and test clock changes.
- Watch the oldest waiting job, not only the queue depth.
- Shut down workers through the framework so jobs are released cleanly.

## Related chapters

- [RabbitMQ](../messaging/rabbitmq.md): messages between services, routing and dead letters
- [Events](../messaging/events.md): in-process events and the outbox pattern
- [Redis Caching](redis-caching.md): the store behind BullMQ
- [Reliability](../advanced/reliability.md): retries, idempotency and graceful shutdown
- [Observability](../advanced/observability.md): queue metrics and alerts
- [Deployment](../advanced/production-deployment.md): grace periods and separate workers
- [Distributed Systems](../advanced/distributed-systems.md): leases, locks and fencing tokens
