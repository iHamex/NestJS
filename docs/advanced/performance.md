# Performance

A page takes four seconds. The team adds a cache, and it takes 3.8. Someone rewrites the ORM query and it
drops to 3.5. Two weeks later the real cause turns out to be a missing index on a column that the query
never showed in the ORM log, because the page also made 41 small queries in a loop.

Performance work without measurement is guessing. This chapter is about finding the actual bottleneck,
fixing the smallest thing that explains it, and proving the change with a number.

## What you will learn

- Why averages hide the problem, and what p95 and p99 tell you
- How latency and throughput relate
- Where request time usually goes
- How to measure before changing anything
- How to read an `EXPLAIN ANALYZE` plan
- How to find and fix an N+1 query
- How indexes, pagination and projections change the cost
- How the connection pool and the event loop become bottlenecks
- How to load test and interpret the result
- How to keep a performance gain from regressing

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Latency** | How long one request takes. |
| **Throughput** | How many requests finish per second. |
| **Percentile** | The value below which a share of requests fall, such as p95. |
| **Tail latency** | The slow end of the distribution, such as p99. |
| **Bottleneck** | The part that limits the whole system. |
| **Profiler** | A tool that records where time is spent. |
| **N+1 query** | One query for a list, then one more per row. |
| **Index** | A lookup structure that avoids scanning a whole table. |
| **Query plan** | The database's chosen steps for a query. |
| **Connection pool** | A fixed set of reusable database connections. |
| **Event loop lag** | How long the Node.js event loop is blocked. |
| **Load test** | Generated traffic used to measure behaviour under load. |
| **Budget** | A performance target that a change must not exceed. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Measure | Percentiles, load tests, profiling |
| Database | Plans, indexes, N+1, projections, pagination |
| Application | Serialisation, event loop, concurrency |
| Infrastructure | Pools, compression, keep-alive |
| Guard | Budgets and regression checks |

## Measure the right number

An average of 200 ms can hide a p99 of 4 seconds. Users remember the slow requests, and a retry storm is
built from them.

```text
Requests: 10,000
Average:  180 ms
p50:      120 ms
p95:      900 ms
p99:      3,400 ms
```

The average looks fine. One request in a hundred waits 3.4 seconds, and the browser gives up at 30
seconds, so the visible experience is much worse than the average suggests.

| Metric | What it answers |
|---|---|
| p50 | What a typical request sees |
| p95 | What a slow request sees |
| p99 | What the worst common request sees |
| Max | The single worst request; useful for spotting outliers |
| Throughput | How much work the system completes per second |
| Error rate | How many requests fail under that load |

Report percentiles with the load level. "p95 is 200 ms at 50 requests per second" is a measurement. "The
API is fast" is not.

### Latency and throughput

Latency and throughput are related but not the same. A system can have low latency at low load and collapse
at high load when a queue forms.

**Little's law** connects them: the average number of requests in the system equals throughput multiplied
by average latency. If 200 requests per second each take 100 ms, about 20 requests are in flight.

```text
concurrency = throughput x latency
20 = 200/s x 0.1s
```

When concurrency is capped, for example by a pool of 10 connections, throughput cannot exceed
`10 / latency`. A 50 ms query with 10 connections allows at most 200 queries per second, regardless of CPU.

## Find where the time goes

A request passes through several stages. Each one can dominate.

```mermaid
flowchart LR
    A[Client] -->|network| B[Node.js]
    B -->|parse, auth| C[Controller]
    C -->|query| D[Database]
    D --> C
    C -->|serialise| B
    B -->|network| A
```

| Stage | Typical cause | How to see it |
|---|---|---|
| Network | Distance, TLS, large payload | Server timing minus client timing |
| Node.js | JSON parsing, crypto, templates | Profiler, event loop lag |
| Application | Loops, N+1, repeated work | Spans and query logs |
| Database | Missing index, lock, scan | `EXPLAIN ANALYZE` |
| Serialisation | Huge response objects | Response size, CPU profile |

Add timing before optimising. A log line with a duration per stage is enough to start.

```ts title="src/common/timing.interceptor.ts"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { finalize } from 'rxjs';

export const slowRequestMs = 200;

@Injectable()
export class TimingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(TimingInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler) {
    const started = performance.now();
    const route = context.switchToHttp().getRequest().route?.path ?? 'unknown';

    return next.handle().pipe(
      finalize(() => {
        const duration = performance.now() - started;
        if (duration > slowRequestMs) {
          this.logger.warn(
            { event: 'request.slow', route, durationMs: Math.round(duration) },
            'Slow request',
          );
        }
      }),
    );
  }
}
```

Register it once in `main.ts` with `app.useGlobalInterceptors(new TimingInterceptor())`, or in the module
providers with an `APP_INTERCEPTOR` token when it needs dependencies. [Interceptors](../nestjs/interceptors.md)
owns the registration forms.

Log the route and duration, not the body. [Chapter 49](observability.md) covers turning these into metrics and traces.

### Profile the process

Node.js has a built-in profiler. Run the workload, then inspect the output.

```bash
node --cpu-prof --cpu-prof-dir=./profiles dist/main.js
```

The command writes a `.cpuprofile` file that Chrome DevTools can open from the Performance panel. Look for
functions with a wide bar: that is where CPU time went.

### Profile memory

A CPU profile answers "what is slow". A memory profile answers "what is growing until the process is
killed". The command is the same profiler with a different flag.

```bash
node --heap-prof --heap-prof-dir=./profiles dist/main.js
```

```text
[HeapProfiler] Written heap profile to ./profiles/Heap.20261203.101500.51204.heapprofile
```

Open the `.heapprofile` in Chrome DevTools from the **Memory** panel. The tree groups retained memory by
where it was allocated, so an unbounded `Map` or an array that is never trimmed appears as a branch that
grows with traffic.

For a live process, read the numbers without a profiler:

```ts title="src/health/memory.health.ts (excerpt)"
const { heapUsed, heapTotal, rss } = process.memoryUsage();
this.logger.log({
  event: 'process.memory',
  heapUsedMb: Math.round(heapUsed / 1e6),
  heapTotalMb: Math.round(heapTotal / 1e6),
  rssMb: Math.round(rss / 1e6),
});
```

| Signal | Usual cause | First check |
|---|---|---|
| `heapUsed` rises and never falls | A cache or array with no limit | The key set and its TTL |
| `rss` rises but the heap is flat | Buffers, native addons, many worker threads | Buffer sizes and worker count |
| Memory spikes under load, then recovers | Large request or response bodies | Body limits and streaming |
| A slow climb over days | A listener or timer added per request | `MaxListenersExceededWarning` in logs |
| The process dies at a round number | The V8 heap limit | `--max-old-space-size` and the real usage |

The default old-space limit depends on the Node version and the machine. A container with a 512 MB limit
and a heap limit of 4 GB will be killed by the container before V8 collects. Set `--max-old-space-size` below
the container limit, and alert on `heapUsed` as a ratio of the limit, not only on the raw number.

A heap snapshot on a production process pauses it. Take one from one replica, after the memory has grown,
and remove the replica from rotation first. The garbage collection chapter of the Node.js documentation owns
the collector internals; this section is the operator's view.

For a quick event loop check, measure the delay directly:

```ts title="src/common/event-loop.ts"
import { monitorEventLoopDelay } from 'node:perf_hooks';

const histogram = monitorEventLoopDelay({ resolution: 20 });
histogram.enable();

setInterval(() => {
  console.log({
    p50Ms: histogram.percentile(50) / 1e6,
    p99Ms: histogram.percentile(99) / 1e6,
    maxMs: histogram.max / 1e6,
  });
  histogram.reset();
}, 10_000).unref();
```

The histogram reports nanoseconds, so divide by one million for milliseconds. A p99 above roughly 100 ms
means something is blocking the loop, and every request pays for it.

## Read the query plan

`EXPLAIN ANALYZE` runs the query and reports the actual plan. It is the fastest way to see whether an index
is used.

```sql
EXPLAIN ANALYZE
SELECT id, status, total_cents
FROM orders
WHERE tenant_id = 'shop-a' AND status = 'pending'
ORDER BY created_at DESC
LIMIT 20;
```

```text
Limit  (cost=0.43..8.12 rows=20 width=24) (actual time=0.041..0.092 rows=20 loops=1)
  ->  Index Scan using orders_tenant_status_created_idx on orders
        (cost=0.43..3821.10 rows=980 width=24) (actual time=0.039..0.084 rows=20 loops=1)
        Index Cond: ((tenant_id = 'shop-a') AND (status = 'pending'))
```

Read it from the inside out:

| Line | Meaning |
|---|---|
| `Index Scan` | The database used an index |
| `Seq Scan` | It read the whole table; usually a missing index |
| `actual time` | Milliseconds for the first row and for all rows |
| `rows` | Estimated versus actual row count |
| `loops` | How many times this node ran |
| `Buffers` | Pages read from cache or disk, when enabled |

A large gap between estimated and actual rows often means stale statistics. Run `ANALYZE` on the table.

```sql
-- Add the index the query needs
CREATE INDEX orders_tenant_status_created_idx
  ON orders (tenant_id, status, created_at DESC);
```

Column order matters. The index above serves a filter on `tenant_id` and `status` and a sort on
`created_at`. An index on `(created_at)` alone would still scan every tenant's rows and sort them.

| Query shape | Useful index |
|---|---|
| `WHERE tenant_id = ? AND status = ?` | `(tenant_id, status)` |
| `WHERE customer_id = ? ORDER BY created_at DESC` | `(customer_id, created_at DESC)` |
| `WHERE lower(email) = ?` | An expression index on `lower(email)` |
| `WHERE tags @> ARRAY['a']` | A GIN index on `tags` |

Indexes cost write time and disk. Add one for a query you have measured, and check that the plan changes.

## Fix the N+1 query

An **N+1** happens when code loads a list and then queries once per row. It is invisible in a single
request with one row and fatal with two hundred.

```ts title="src/orders/orders.service.ts (bad)"
const orders = await this.prisma.order.findMany({ take: 50 });

for (const order of orders) {
  order.customer = await this.prisma.customer.findUnique({
    where: { id: order.customerId },
  });
}
```

That is 51 queries. The ORM can load the relation in one query, or in two when it uses a separate query
for the relation.

```ts title="src/orders/orders.service.ts (good)"
const orders = await this.prisma.order.findMany({
  take: 50,
  include: { customer: { select: { id: true, name: true } } },
});
```

```sql
-- What the ORM should send, or what a manual join looks like
SELECT o.id, o.status, c.name
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.tenant_id = 'shop-a'
ORDER BY o.created_at DESC
LIMIT 50;
```

Verify with the query log. Set `log: ['query']` in the Prisma client during development, or enable statement
logging in PostgreSQL, and count the queries for one request.

| Sign | Meaning |
|---|---|
| Query count grows with page size | N+1 |
| Same query repeated with different ids | N+1 |
| A join returns duplicate parent rows | Use a separate batched query instead |
| Slow only with many rows | Probably N+1 or a missing index |

NestJS does not fix this automatically. A `DataLoader` batches ids into one query per tick, which helps
when several resolvers request the same relation. For a REST list, an `include` or a join is simpler.

## Send less data

Most slow endpoints return more than the client needs. Three changes usually help more than any cache.

```ts title="src/orders/orders.controller.ts (before)"
@Get()
findAll() {
  return this.orders.findAll(); // returns every column of every order
}
```

```ts title="src/orders/orders.controller.ts (after)"
@Get()
findAll(@Query() query: ListOrdersQuery) {
  return this.orders.list({
    tenantId: query.tenantId,
    cursor: query.cursor,
    limit: Math.min(query.limit ?? 20, 100),
  });
}
```

```ts title="src/orders/orders.service.ts"
list(input: { tenantId: string; cursor?: number; limit: number }) {
  return this.prisma.order.findMany({
    where: { tenantId: input.tenantId },
    select: {
      id: true,
      status: true,
      totalCents: true,
      createdAt: true,
    },
    orderBy: { id: 'desc' },
    take: input.limit,
    ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
  });
}
```

`@CurrentUser()` is a small parameter decorator that returns `request.user`, the object the authentication
guard attached to the request. `AuthUser` is that object's type: an id and a shop id, never a password.
[Decorators](../nestjs/decorators.md) shows how to write the decorator, and
[Passport Auth](../security/nestjs-authentication.md) shows what fills it.

The `tenantId` comes from the authenticated user, not from the query string. A tenant id in the URL is a
client input, and a client can change it to read another shop's orders. [Authorization](../security/authorization.md)
owns the policy check; this chapter only depends on it.

```ts title="src/orders/orders.controller.ts (after, tenant from the token)"
@Get()
findAll(@CurrentUser() user: AuthUser, @Query() query: ListOrdersQuery) {
  return this.orders.list({
    tenantId: user.shopId,
    cursor: query.cursor,
    limit: Math.min(query.limit ?? 20, 100),
  });
}
```

| Change | Effect |
|---|---|
| `select` instead of all columns | Less database I/O and a smaller JSON body |
| A hard `limit` | Bounded response time and memory |
| Cursor pagination | No growing `OFFSET` cost |
| Field selection from the client | Only what the screen uses |

`OFFSET 100000` makes the database read and discard 100,000 rows. A cursor on an indexed, unique column
starts at the right place.

```bash
# Compare body sizes
curl -s -o /dev/null -w '%{size_download}\n' http://localhost:3000/orders
```

Compression helps text but costs CPU. It is worth it above roughly a kilobyte and pointless for small JSON.
[Chapter 15](../nestjs/middleware.md) shows where to add `compression()` in `main.ts`; measure before enabling it globally.

## Use the pool correctly

A **connection pool** keeps a fixed number of database connections open. Too few and requests wait for a
connection; too many and PostgreSQL spends its time switching between them.

```text title=".env"
DATABASE_URL="postgresql://book:book@localhost:5432/book?connection_limit=10&pool_timeout=20"
```

```ts title="src/prisma/prisma.service.ts (excerpt)"
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
```

The pool size must be counted across replicas. Four application replicas with `connection_limit=10` open
40 connections. If PostgreSQL allows 100, that leaves room for migrations, workers and an admin session.

| Symptom | Likely cause |
|---|---|
| `Timed out fetching a new connection` | Pool too small or queries too slow |
| Database CPU high, app idle | Too many connections or missing indexes |
| Latency rises with replicas | Total pool exceeds the database limit |
| Connections stuck `idle in transaction` | A transaction is waiting on application code |

[Chapter 23](../databases/advanced-database-engineering.md) covers the sizing formula and transaction timeouts in more depth.

## Keep the event loop free

Node.js runs JavaScript on one thread. A synchronous call blocks every request, not just the one that made
it.

```ts title="src/common/blocking.ts (bad)"
import { readFileSync } from 'node:fs';

const template = readFileSync('./templates/invoice.html', 'utf8');
```

Reading a file once at startup is fine. Reading it per request is not:

```ts title="src/common/blocking.ts (good)"
const template = await readFile('./templates/invoice.html', 'utf8');
```

| Blocking work | Alternative |
|---|---|
| `readFileSync`, `writeFileSync` | `fs/promises` |
| `crypto.pbkdf2Sync`, `scryptSync` | The async version, or a worker |
| `bcrypt.hashSync` | `bcrypt.hash` |
| Huge `JSON.parse` per request | Stream, cache, or reduce the payload |
| Image resizing | A worker thread or a separate service |
| A long report query | A background job |

CPU-bound work that must run in-process can use a worker thread:

```ts title="src/reports/pdf.worker.ts"
import { parentPort, workerData } from 'node:worker_threads';

async function main() {
  const pdf = await buildPdf(workerData.rows);
  parentPort?.postMessage(pdf);
}

void main();
```

```ts title="src/reports/pdf.service.ts (excerpt)"
import { Worker } from 'node:worker_threads';
import { join } from 'node:path';

const worker = new Worker(join(__dirname, 'pdf.worker.js'), {
  workerData: { rows },
});

const pdf = await new Promise<Buffer>((resolve) => {
  worker.once('message', resolve);
});
```

A worker has its own memory and event loop, so the main thread keeps serving requests. It also has startup
cost, so pool workers for repeated work.

## Reuse connections

**Keep-alive** lets one TCP connection carry several HTTP requests instead of opening a new connection for
each one. A new connection costs a TCP handshake and, over HTTPS, a TLS handshake. At 1,000 requests per
second that cost is paid 1,000 times a second when keep-alive is off, and once per connection when it is on.

```ts title="src/main.ts (excerpt)"
const server = await app.listen(3000, '0.0.0.0');
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
```

A load balancer usually keeps idle connections for 60 seconds. If the application closes them at 5
seconds, the balancer can send a request on a connection that is closing, and the client sees a sporadic
502. Setting the application timeout slightly above the balancer's avoids that race. `headersTimeout` must
stay above `keepAliveTimeout`, because it bounds how long the server waits for the rest of the request.

| Setting | Default | Why you change it |
|---|---|---|
| `server.keepAliveTimeout` | 5 seconds | Match the load balancer's idle timeout, plus a margin |
| `server.headersTimeout` | 60 seconds | Keep it above `keepAliveTimeout` |
| `server.requestTimeout` | 300 seconds | Bound a slow client that never finishes |
| Outbound agent `keepAlive` | Version dependent | Reuse connections to a dependency |

Measure before changing these. A timeout change that is shorter than the proxy's turns a performance
setting into a source of random 502 responses. [Deployment](production-deployment.md) covers the proxy
side, and [HTTP Clients](../infrastructure/http-clients.md) covers outbound connection reuse.

This book uses CommonJS, where `__dirname` resolves the folder of the compiled file. In an ESM project the
same path is written with `import.meta.url`. Do not mix the two forms in one project: `import.meta` is a
syntax error in a CommonJS build, and `__dirname` is undefined in an ESM module. [TypeScript](../typescript/from-zero.md)
explains the module formats.

## Load test

A **load test** sends traffic at a known rate and records latency and errors. `autocannon` is a small
Node.js tool that needs no configuration.

```bash
npm install --save-dev autocannon
npx autocannon -c 50 -d 20 -p 10 http://localhost:3000/orders
```

```text
Running 20s test @ http://localhost:3000/orders
50 connections

┌─────────┬──────┬──────┬───────┬───────┬─────────┬─────────┐
│ Stat    │ 2.5% │ 50%  │ 97.5% │ 99%   │ Avg     │ Stdev   │
├─────────┼──────┼──────┼───────┼───────┼─────────┼─────────┤
│ Latency │ 12ms │ 18ms │ 61ms  │ 120ms │ 24.1 ms │ 38.2 ms │
└─────────┴──────┴──────┴───────┴───────┴─────────┴─────────┘
┌─────────┬─────────┬─────────┬─────────┐
│ Stat    │ 1%      │ 2.5%    │ 50%     │
├─────────┼─────────┼─────────┼─────────┤
│ Req/Sec │ 1,820   │ 1,740   │ 1,510   │
└─────────┴─────────┴─────────┴─────────┘
```

`-c` is connections, `-d` is duration in seconds, `-p` is pipelining. Start with `-c 10`, then double it
until latency rises faster than throughput. That knee is the useful capacity number.

```bash
# Compare two versions of the endpoint
npx autocannon -c 50 -d 20 http://localhost:3000/orders > before.txt
# change the code, restart
npx autocannon -c 50 -d 20 http://localhost:3000/orders > after.txt
```

Run against a production-like database with realistic row counts. A test on an empty table measures the
framework, not the query.

| Observation | Meaning |
|---|---|
| Throughput flat, latency rising | A resource is saturated |
| Errors near a round number | A pool or limit was reached |
| p99 much higher than p50 | Queueing, locks or GC |
| First run slower than later runs | Cold caches; warm up before measuring |

Do not load test a shared staging database without warning the team, and never point it at production.

## Keep the gain

A performance fix that is not guarded comes back. Put the number in CI.

```ts title="test/performance.e2e-spec.ts (sketch)"
it('lists 50 orders under 150 ms at p95', async () => {
  const samples: number[] = [];

  for (let i = 0; i < 100; i++) {
    const started = performance.now();
    await request(app.getHttpServer()).get('/orders?limit=50').expect(200);
    samples.push(performance.now() - started);
  }

  samples.sort((a, b) => a - b);
  expect(samples[94]).toBeLessThan(150);
});
```

In-process timings are noisy on CI. A generous budget that catches a 10x regression is more useful than a
tight one that fails randomly. For a real gate, run the load test against a fixed environment and compare
the median of several runs.

```text
Budget:      p95 < 150 ms at 50 connections
Baseline:    62 ms
Regression:  fail if p95 is more than 2x the baseline
```

Record the query count too. A refactor that turns 3 queries into 60 should fail review before it reaches a
load test.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Optimising without a profile | The change misses the bottleneck | Measure first |
| Reporting averages only | Tail latency stays invisible | Report p95 and p99 |
| Adding a cache to hide a slow query | Stale data and the same query on a miss | Fix the query, then cache |
| `SELECT *` on a large table | Extra I/O and a huge body | Select the fields you use |
| `OFFSET` pagination on a big table | Cost grows with the page number | Cursor pagination |
| Index on every column | Slow writes and wasted disk | Index measured queries |
| Pool size per replica ignored | The database runs out of connections | Count total connections |
| Sync file or crypto calls per request | The whole process stalls | Use async or a worker |
| Load test on an empty database | Numbers look great, production does not | Seed realistic data |
| No budget | The gain disappears in a quarter | Add a regression check |
| CommonJS build with `import.meta.url` | The worker file throws at startup | Use `__dirname` or move to ESM |
| Tenant id read from the query | One shop reads another shop's rows | Read it from the authenticated user |

## Practice

!!! example "Exercise 47.1: Find the slow endpoint"

    Add the timing interceptor and send 200 requests to three endpoints. Rank them by p95. Pick the
    slowest and list its stages with a duration before changing anything.

!!! example "Exercise 47.2: Read a plan"

    Run `EXPLAIN ANALYZE` on a filtered list query. Note whether it uses a `Seq Scan` or an `Index Scan`.
    Add the index that matches the filter and sort, then run the plan again.

!!! example "Exercise 47.3: Remove an N+1"

    Write a list endpoint that loads a relation in a loop. Count the queries with Prisma query logging.
    Replace the loop with `include` and count again.

!!! example "Exercise 47.4: Load test the knee"

    Run `autocannon` at 10, 25 and 50 connections. Record throughput and p99 for each. Identify the point
    where latency rises faster than throughput, and explain which resource you suspect.

## Summary

- Measure before changing anything, and report p95 and p99, not just the average.
- Little's law connects concurrency, throughput and latency.
- Time is split between network, Node.js, application code, the database and serialisation.
- `EXPLAIN ANALYZE` shows whether a query uses an index and how many rows it actually reads.
- An N+1 query grows with the page size; fix it with a join, an `include` or batching.
- Select only the fields you need, cap the page size and prefer cursor pagination.
- Size the pool across replicas, and keep transactions short.
- Synchronous work blocks every request; move it to async I/O or a worker.
- A CPU profile finds slow code; a heap profile finds memory that never stops growing.
- Keep-alive removes repeated handshakes, but its timeout must match the proxy.
- A load test finds the knee where latency rises faster than throughput.
- Guard a real gain with a budget so it does not regress.

## Related chapters

- Previous: [Advanced Architecture](../architecture/advanced-architecture.md)
- Next: [Reliability](reliability.md)
- Caching with Redis: [Redis Caching](../infrastructure/redis-caching.md)
- Database performance: [Advanced Databases](../databases/advanced-database-engineering.md)
- Compression and middleware: [Middleware](../nestjs/middleware.md)
- Observability: [Observability](observability.md)
