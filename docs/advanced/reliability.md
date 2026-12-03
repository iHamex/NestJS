# Reliability

The payment provider has a bad afternoon. Requests time out after 30 seconds, the checkout queue fills,
every Node.js process is waiting on a socket, and the health check still says the application is fine
because it only checks whether the process is running.

Reliability is the ability to keep serving correctly. Resilience is the ability to fail partially and
recover. Both are built from small mechanisms: a timeout, a retry that does not stampede, a breaker that
stops calling a dead dependency, a probe that tells the load balancer the truth, and a shutdown that does
not cut a request in half.

## What you will learn

- Why partial failure is the normal case
- How to set a timeout that bounds a request
- How to retry with backoff and jitter without amplifying an outage
- How a circuit breaker stops calls to a failing dependency
- How a bulkhead limits the blast radius
- How to shed load instead of collapsing
- How to make a write idempotent
- How liveness and readiness probes differ
- How to shut down without dropping in-flight requests
- How to test failure on purpose
- How to set a service level objective and an error budget

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Reliability** | The system does what it promises, for as long as promised. |
| **Resilience** | The ability to absorb failure and recover. |
| **Timeout** | A maximum time to wait before giving up. |
| **Retry** | Trying a failed operation again. |
| **Backoff** | Waiting longer between each retry. |
| **Jitter** | Random variation added to a delay. |
| **Circuit breaker** | A switch that stops calls after repeated failures. |
| **Bulkhead** | A limit that keeps one workload from consuming everything. |
| **Load shedding** | Rejecting work early to protect the system. |
| **Idempotent** | Safe to run more than once with the same result. |
| **Liveness probe** | A check that the process is alive. |
| **Readiness probe** | A check that the process can serve traffic. |
| **Graceful shutdown** | Finishing in-flight work before exiting. |
| **SLO** | Service level objective: a target such as 99.9 percent success. |
| **Error budget** | The allowed amount of failure inside an SLO. |
| **Chaos testing** | Deliberately breaking a dependency to test the response. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Time | Timeouts, deadlines, retries, backoff, jitter |
| Isolation | Circuit breakers, bulkheads, pools |
| Protection | Rate limits, load shedding, degradation |
| State | Idempotency, deduplication, transactions |
| Operations | Probes, shutdown, draining |
| Verification | Failure tests, chaos, SLOs |

## Assume partial failure

In a distributed system, some part is always failing. A dependency is slow, a replica is down, a network
packet is lost, a queue is backed up. The application must decide what to do in each case instead of
waiting forever.

| Failure | What the user should see |
|---|---|
| Recommendation service is down | The product page, without recommendations |
| Payment provider is slow | A clear "try again" after a bounded wait |
| Search index is stale | Results with a note, or a fallback query |
| Database primary is down | An error, because the data is essential |
| Email provider is down | The order succeeds; the email is retried |

Decide which dependencies are essential and which are optional. An optional dependency needs a fallback;
an essential one needs a fast, clear failure.

## Bound every wait

A **timeout** is the cheapest reliability mechanism. Without one, a slow dependency becomes an outage in
your process, because every request holds a socket, a connection and memory.

```ts title="src/payments/stripe.gateway.ts (excerpt)"
const response = await fetch('https://api.stripe.example/v1/payment_intents', {
  method: 'POST',
  headers: { Authorization: `Bearer ${this.apiKey}` },
  body: JSON.stringify(payload),
  signal: AbortSignal.timeout(2_000),
});
```

`AbortSignal.timeout` aborts the request after two seconds. Without it, Node.js waits for the default
socket timeout, which can be minutes.

Every network call needs a timeout: HTTP, database, Redis, message broker, object storage. Set the client
timeout lower than the caller's deadline, so the downstream gives up first and the caller receives a real
error.

```text
Client deadline:      3000 ms
Payments timeout:     2000 ms
Retry budget:         1000 ms
```

| Layer | Timeout |
|---|---|
| Load balancer | Slightly above the application deadline |
| HTTP client to a dependency | Below the handler deadline |
| Database statement | Below the handler deadline |
| Lock wait | Well below the statement timeout |

A timeout that is longer than the caller's deadline is not a timeout; the caller has already given up.

## Retry carefully

A **retry** helps with a transient failure and hurts with a persistent one. Retrying an overloaded service
multiplies the load that caused the failure.

```ts title="src/common/retry.ts"
export async function withRetry<T>(
  operation: () => Promise<T>,
  options: { attempts: number; baseMs: number },
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= options.attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      if (!isRetryable(error) || attempt === options.attempts) {
        throw error;
      }

      const backoff = options.baseMs * 2 ** (attempt - 1);
      const jitter = Math.random() * options.baseMs;
      await sleep(backoff + jitter);
    }
  }

  throw lastError;
}
```

`isRetryable` must be explicit. A `400` from a payment provider will not succeed on the second attempt; a
`503` or a connection reset might.

```ts title="src/common/retry.ts (excerpt)"
function isRetryable(error: unknown): boolean {
  if (error instanceof HttpException) {
    return error.getStatus() === 503 || error.getStatus() === 429;
  }

  const name = (error as { name?: string } | null)?.name;
  return error instanceof TypeError || name === 'TimeoutError' || name === 'AbortError';
}
```

Why check `error.name` instead of `error instanceof TimeoutError`? The error may be created by `fetch`,
by `AbortSignal.timeout()`, or by a library that ships its own class. A `DOMException` named `TimeoutError`
is not an instance of a class from another package, so `instanceof` returns `false` for the very timeout
you meant to catch. The name is part of the public contract; the class identity is not.

**Exponential backoff** doubles the delay: 100 ms, 200 ms, 400 ms. **Jitter** adds randomness so all clients
do not retry at the same instant.

| Strategy | Delay for attempt 1, 2, 3 |
|---|---|
| Fixed | 200, 200, 200 ms |
| Exponential | 200, 400, 800 ms |
| Exponential with full jitter | Random between 0 and 200, 400, 800 ms |
| Decorrelated jitter | Random between base and 3x the previous delay |

```text
Without jitter: 10,000 clients retry at t+200 ms -> a second spike
With jitter:    retries spread across the window -> the dependency recovers
```

Retry only idempotent operations. Retrying a `POST` that charges a card without an idempotency key can
charge twice. [Chapter 29](../infrastructure/http-clients.md) covers retry policy on outbound HTTP in more depth.

A retry budget caps the total retries as a share of requests. If 10 percent of requests may be retried, a
dependency failure cannot turn into a 10x traffic spike.

## Stop calling a dead dependency

A **circuit breaker** tracks failures and opens after a threshold. While open, calls fail immediately
instead of waiting for a timeout. After a cooldown, a few trial calls decide whether to close again.

```ts title="src/common/circuit-breaker.ts"
type State = 'closed' | 'open' | 'half-open';

export class CircuitBreaker {
  private state: State = 'closed';
  private failures = 0;
  private openedAt = 0;

  constructor(
    private readonly threshold = 5,
    private readonly cooldownMs = 30_000,
  ) {}

  async execute<T>(operation: () => Promise<T>): Promise<T> {
    if (this.state === 'open') {
      if (Date.now() - this.openedAt < this.cooldownMs) {
        throw new ServiceUnavailableException('Dependency unavailable.');
      }

      this.state = 'half-open';
    }

    try {
      const result = await operation();
      this.failures = 0;
      this.state = 'closed';
      return result;
    } catch (error) {
      this.failures += 1;

      if (this.failures >= this.threshold) {
        this.state = 'open';
        this.openedAt = Date.now();
      }

      throw error;
    }
  }
}
```

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: failures >= threshold
    Open --> HalfOpen: cooldown elapsed
    HalfOpen --> Closed: trial succeeds
    HalfOpen --> Open: trial fails
```

```ts title="src/payments/payments.service.ts (excerpt)"
private readonly breaker = new CircuitBreaker(5, 30_000);

charge(provider: string, request: PaymentRequest) {
  return this.breaker.execute(() => this.gateway(provider).charge(request));
}
```

The breaker turns a 30-second wait into an immediate `503`. The caller can show "payments are temporarily
unavailable" instead of leaving the user on a spinner.

This implementation is per process and has no metrics. In production, use a library such as `opossum` or
`cockatiel`, which add timeouts, half-open concurrency limits and events you can export. The states and the
trade-offs are the same.

| Setting | Too low | Too high |
|---|---|---|
| Failure threshold | Opens on normal noise | Waits through a real outage |
| Cooldown | Trial calls hammer a dead service | Recovery is slow after it returns |
| Half-open trials | One failure reopens immediately | A broken service gets more traffic |

## Limit the blast radius

A **bulkhead** separates resources so one workload cannot starve the rest. The name comes from a ship: a
flooded compartment does not sink the vessel.

```ts title="src/reports/reports.service.ts (excerpt)"
import pLimit from 'p-limit';

const limit = pLimit(4);

async renderAll(ids: number[]) {
  return Promise.all(ids.map((id) => limit(() => this.render(id))));
}
```

`p-limit` caps concurrent renders at four. A hundred requests queue instead of starting a hundred CPU-heavy
jobs that starve the HTTP server.

| Resource | Bulkhead |
|---|---|
| Database connections | A pool per workload, or a separate replica |
| Outbound HTTP | A cap on concurrent calls per dependency |
| CPU work | A worker pool with a queue |
| Queue consumers | A separate consumer for slow jobs |
| Tenant | Per-tenant rate limits |

A shared pool is the most common leak. A report endpoint that runs ten heavy queries can consume every
connection and make login fail. Give reports their own pool or their own replica.

## Shed load instead of collapsing

**Load shedding** rejects work early when the system is over capacity. A fast `503` is better than a slow
timeout for everyone.

```ts title="src/common/load-shedding.middleware.ts"
@Injectable()
export class LoadSheddingMiddleware implements NestMiddleware {
  private inFlight = 0;

  use(_request: Request, response: Response, next: NextFunction) {
    if (this.inFlight >= 200) {
      response.setHeader('Retry-After', '1');
      response.status(503).json({ message: 'Server busy, try again.' });
      return;
    }

    this.inFlight += 1;

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.inFlight -= 1;
    };

    response.once('finish', release);
    response.once('close', release);
    next();
  }
}
```

The counter is per process. With several replicas, each one sheds independently, which is usually fine.
A shared counter in Redis adds a round trip to every request and a new failure mode.

| Signal | Shed when |
|---|---|
| In-flight requests | Above a fixed cap |
| Event loop lag | Above 100 ms |
| Queue depth | Above a threshold for a bounded time |
| Database pool wait | Requests wait longer than the deadline |

Pair shedding with a `Retry-After` header and a client that respects it. Shedding without backpressure just
moves the retry storm to the next layer.

Rate limiting is the sibling mechanism for abusive clients. `@nestjs/throttler` stores counters and rejects
requests above a limit.

```ts title="src/app.module.ts (excerpt)"
ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }])
```

```ts title="src/app.module.ts (excerpt)"
{ provide: APP_GUARD, useClass: ThrottlerGuard }
```

The limit above allows 100 requests per minute per client. [Chapter 30](../infrastructure/redis-caching.md) covers storage, proxies and
per-route limits.

## Make writes idempotent

An **idempotent** operation produces the same result when repeated. Networks retry, queues redeliver and
users double-click, so a write endpoint must survive a second call.

```ts title="src/payments/idempotency.service.ts (excerpt)"
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(key: string, operation: () => Promise<T>): Promise<T> {
    try {
      await this.prisma.idempotencyKey.create({
        data: { key, status: 'processing' },
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;

      const existing = await this.prisma.idempotencyKey.findUniqueOrThrow({
        where: { key },
      });
      if (existing.status === 'completed') {
        return existing.response as T;
      }
      throw new ConflictException('This request is already being processed.');
    }

    const result = await operation();
    await this.prisma.idempotencyKey.update({
      where: { key },
      data: { status: 'completed', response: result as Prisma.InputJsonValue },
    });
    return result;
  }
}
```

This is an excerpt. `isUniqueConstraintError` must match the database client's unique-key error, not every database error. A unique insert claims the key before the operation starts, so simultaneous requests cannot both charge. If a process crashes after the provider completes the charge but before the result is saved, the provider call must also use this same idempotency key, or reconciliation is required.
```ts title="src/payments/payments.controller.ts (excerpt)"
@Post('charge')
charge(@Headers('idempotency-key') key: string, @Body() body: ChargeDto) {
  if (!key) throw new BadRequestException('Idempotency-Key header is required.');

  return this.idempotency.run(key, () => this.payments.charge(body));
}
```

A unique constraint on `key` is the real guard. Two concurrent requests can both miss the lookup and both
insert; the second insert fails and the handler reads the stored response.

```prisma title="prisma/schema.prisma (excerpt)"
model IdempotencyKey {
  key       String   @id
  status    String
  response  Json?
  createdAt DateTime @default(now())

  @@index([createdAt])
}
```

| Approach | Works for |
|---|---|
| Unique idempotency key | A client-initiated create or charge |
| Natural unique constraint | `(tenantId, email)` or `(orderId, type)` |
| Upsert | A repeated "set to this value" write |
| Processed message table | A queue consumer |

[Chapter 32](../messaging/events.md) covers deduplicating events with the same idea.

## Tell the truth with probes

Kubernetes and load balancers ask two different questions. **Liveness** asks whether the process should be
restarted. **Readiness** asks whether it should receive traffic.

```ts title="src/health/health.controller.ts"
@Controller('health')
export class HealthController {
  private stopping = false;

  constructor(
    private readonly health: HealthCheckService,
    private readonly db: DatabaseHealthIndicator,
  ) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    if (this.stopping) {
      throw new ServiceUnavailableException('Application is shutting down.');
    }
    return this.health.check([
      () => this.db.isHealthy('database'),
    ]);
  }

  beforeApplicationShutdown() {
    this.stopping = true;
  }
}
```

```ts title="src/health/database.health-indicator.ts"
@Injectable()
export class DatabaseHealthIndicator {
  constructor(private readonly prisma: PrismaService) {}

  async isHealthy(key: string) {
    const started = Date.now();

    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { [key]: { status: 'up', responseTimeMs: Date.now() - started } };
    } catch (error) {
      throw new HealthCheckError('Database check failed', {
        [key]: { status: 'down', message: (error as Error).message },
      });
    }
  }
}
```

```bash
curl -s http://localhost:3000/health/live
curl -s http://localhost:3000/health/ready | jq
```

```text
{
  "status": "ok",
  "info": {
    "database": { "status": "up", "responseTimeMs": 3 }
  },
  "error": {},
  "details": { "database": { "status": "up", "responseTimeMs": 3 } }
}
```

| Probe | Checks | On failure |
|---|---|---|
| Liveness | The process responds | Restart the container |
| Readiness | Dependencies needed to serve | Remove from the load balancer |
| Startup | Initial migration or warm-up finished | Wait before probing |

Do not put a database check in liveness. A database outage would restart every healthy container and turn
a dependency problem into a full outage.

Readiness needs a timeout shorter than the probe timeout. A probe that hangs is treated as a failure and
removes the replica, even when the application is fine.

## Shut down gracefully

A container receives `SIGTERM` before it is killed. Without a handler, Node.js exits immediately and
in-flight requests fail.

```ts title="src/main.ts"
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);

  app.enableShutdownHooks();

  await app.listen(process.env.PORT ?? 3000);
}
```

`enableShutdownHooks` listens for `SIGTERM` and `SIGINT` and calls the lifecycle hooks. NestJS stops
accepting new connections and closes the HTTP server before it destroys providers.

```ts title="src/prisma/prisma.service.ts"
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
```

```ts title="src/queue/queue.consumer.ts (excerpt)"
@Processor('reports')
export class ReportsProcessor extends WorkerHost implements BeforeApplicationShutdown {
  private stopping = false;
  private currentJob?: Promise<void>;

  async beforeApplicationShutdown() {
    this.stopping = true;
    await this.currentJob;
  }

  async process(job: Job<{ reportId: string }>): Promise<void> {
    if (this.stopping) {
      throw new Error('Worker is shutting down; allow BullMQ to retry this job.');
    }

    const running = this.processReport(job.data.reportId);
    this.currentJob = running;
    try {
      await running;
    } finally {
      if (this.currentJob === running) this.currentJob = undefined;
    }
  }

  private async processReport(reportId: string): Promise<void> {
    await this.reports.render(reportId);
  }
}
```

This excerpt assumes `reports` is injected and BullMQ owns job retry and acknowledgement. `currentJob` is a promise, so shutdown awaits it directly rather than calling it as a function. Keep the complete worker in the companion project so the injected service and module registration are present.

| Order | Action |
|---|---|
| 1 | Stop accepting new HTTP connections |
| 2 | Fail readiness so the load balancer stops routing |
| 3 | Finish in-flight requests, with a deadline |
| 4 | Stop consumers and release messages |
| 5 | Close pools and flush buffers |
| 6 | Exit |

The orchestrator's grace period must be longer than the shutdown. If Kubernetes sends `SIGKILL` after 30
seconds, the application should finish within 25.

## Test the failure

A resilience mechanism that has never seen a failure is a guess. Test each one deliberately.

```ts title="test/resilience.e2e-spec.ts"
it('returns 503 when the payment provider times out', async () => {
  const timeout = Object.assign(new Error('Request timed out'), { name: 'TimeoutError' });
  paymentClient.charge.mockRejectedValue(timeout);

  await request(app.getHttpServer())
    .post('/checkout')
    .send(validCheckout)
    .expect(503);
});
```

| Test | What it proves |
|---|---|
| Dependency timeout | The handler returns in bounded time |
| Dependency 500 | The error is translated, not leaked |
| Breaker open | Calls fail fast without hitting the dependency |
| Duplicate idempotency key | The second call returns the first result |
| `SIGTERM` during a request | The request completes |
| Readiness with the database down | The replica leaves rotation |

For a realistic test, add latency to a dependency with a proxy such as Toxiproxy, or stop a container in a
local compose file. Chaos testing in production needs a controlled experiment, a small blast radius and a
way to stop it.

## Set a target

An **SLO** is a measurable target. It turns "reliable" into a number the team can track.

```text
Availability SLO: 99.9% of checkout requests succeed over 30 days
Latency SLO:      p95 of checkout under 800 ms
Error budget:     0.1% of 30 days = about 43 minutes of failure
```

| Target | Allowed downtime per 30 days |
|---|---|
| 99% | About 7 hours 12 minutes |
| 99.9% | About 43 minutes |
| 99.95% | About 21 minutes |
| 99.99% | About 4 minutes |

The **error budget** decides behavior. While budget remains, ship features. When it is exhausted, spend the
time on reliability. That rule is more useful than a vague instruction to "be careful".

Measure the SLO from the user's side: success rate and latency at the edge, not CPU inside the process.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| No timeout on an outbound call | A slow dependency exhausts the process | Set a deadline below the caller's |
| Retrying every error | A validation error is retried forever | Retry only transient failures |
| Retry without jitter | All clients retry at once | Add randomized backoff |
| Retrying a non-idempotent write | Double charge or double order | Idempotency key |
| Breaker threshold too low | Opens on normal noise | Tune on real traffic |
| One pool for all workloads | Reports starve checkout | Bulkhead by workload |
| Database check in liveness | A database outage restarts every pod | Check it in readiness |
| No shutdown hook | Deploys drop requests | Enable hooks and drain |
| Grace period shorter than shutdown | The orchestrator kills mid-request | Align the timers |
| No failure test | The breaker was never exercised | Test each mechanism |

## Practice

!!! example "Exercise 48.1: Add a deadline"

    Pick an outbound HTTP call and add `AbortSignal.timeout(2000)`. Make the test server sleep for five
    seconds. Confirm the handler returns a `503` in about two seconds instead of hanging.

!!! example "Exercise 48.2: Retry with jitter"

    Wrap a flaky operation in `withRetry` with three attempts and a 100 ms base. Log each delay. Run ten
    clients at once and confirm the delays differ.

!!! example "Exercise 48.3: Open a breaker"

    Point a `CircuitBreaker` at a fake dependency that always fails. Confirm it opens after five failures
    and returns immediately. After the cooldown, let it succeed and confirm it closes.

!!! example "Exercise 48.4: Drain a request"

    Send a request that takes three seconds, then send `SIGTERM` after 500 ms. With shutdown hooks
    enabled, confirm the response arrives. Disable the hooks and repeat.

## Summary

- Partial failure is normal; decide which dependencies are essential.
- Every outbound call needs a timeout shorter than the caller's deadline.
- Retry only transient, idempotent operations, with exponential backoff and jitter.
- A circuit breaker fails fast after repeated failures and tests recovery with a trial call.
- A bulkhead stops one workload from consuming every shared resource.
- Load shedding rejects work early with a `503` and `Retry-After`.
- Idempotency keys and unique constraints make repeated writes safe.
- Liveness restarts a broken process; readiness removes an unready replica from traffic.
- Graceful shutdown finishes in-flight work before exit.
- Test each mechanism against a real failure.
- An SLO and an error budget turn reliability into a decision rule.

## Related chapters

- Previous: [Performance](performance.md)
- Next: [Observability](observability.md)
- Outbound HTTP and retries: [HTTP Clients](../infrastructure/http-clients.md)
- Queues and redelivery: [RabbitMQ](../messaging/rabbitmq.md)
- Deduplication and outbox: [Events](../messaging/events.md)
- Deployment and probes: [Deployment](production-deployment.md)
