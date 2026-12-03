# Distributed Systems

The order service writes an order, then publishes an event. The inventory service consumes it, but the
broker redelivers after a timeout, so stock is reserved twice. Meanwhile the read replica is 400 ms behind,
so the customer sees "pending" after paying, and a retry creates a second order.

None of these are bugs in one service. They are the normal behaviour of a system with a network, several
processes and no shared clock. This chapter is about the rules that make such a system predictable.

## What you will learn

- Why a network makes failure partial and ambiguous
- What CAP and PACELC actually choose between
- The consistency models a client can observe
- How quorum reads and writes work
- What at-most-once, at-least-once and effectively-once delivery mean
- How to make a consumer idempotent
- Why ordering is per key, not global
- How a distributed transaction differs from a saga
- How to take a lock safely, and why a lock needs a fencing token
- Why wall clocks cannot order events across machines
- How to design and test for partial failure

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Distributed system** | Several processes on different machines that cooperate over a network. |
| **Partial failure** | One part fails while others keep working. |
| **Partition** | A network split that stops two groups of machines from reaching each other. |
| **Broker** | The server that stores and forwards messages between processes. |
| **Primary** | The database node that accepts writes. |
| **Replica** | A copy of the database that follows the primary and can serve reads. |
| **CAP** | Under a partition, choose consistency or availability. |
| **PACELC** | Else, choose latency or consistency. |
| **Consistency model** | What a client is allowed to observe after a write. |
| **Linearizable** | Every read sees the latest committed write. |
| **Eventual consistency** | Replicas converge, but reads may be stale for a while. |
| **Quorum** | A majority of replicas that must agree. |
| **Replication lag** | How far a replica is behind the primary. |
| **At-least-once** | A message is delivered one or more times. |
| **Idempotent consumer** | A consumer that produces the same result on redelivery. |
| **Fencing token** | A number that lets a resource reject an old lock holder. |
| **Consensus** | Agreement among nodes on one value or order. |
| **Clock skew** | A difference between two machines' clocks. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Failure | Partial failure, ambiguity, timeouts |
| Consistency | CAP, PACELC, models, quorums, lag |
| Messaging | Delivery guarantees, deduplication, ordering |
| Transactions | Two-phase commit, sagas, outbox |
| Coordination | Locks, leases, fencing, consensus |
| Time | Clocks, skew, ordering |
| Design | Backpressure, ownership, testing |

## The network is not reliable

The fallacies of distributed computing are a short list of assumptions that are false:

- The network is reliable.
- Latency is zero.
- Bandwidth is infinite.
- The network is secure.
- Topology does not change.
- There is one administrator.
- Transport cost is zero.
- The network is homogeneous.

The practical consequence is **partial failure**. A call can succeed, fail, or return no answer at all. The
caller cannot tell whether the server did the work and the reply was lost, or never did the work.

```text
Client sends "charge card"
  -> server charges
  -> reply is lost
Client sees a timeout
```

A retry may charge twice. Not retrying may leave the order unpaid. The only safe design is an operation
that can be retried: an idempotency key that lets the server recognise the second attempt.

Every remote call needs a deadline. Without one, the client waits forever and cannot even classify the
failure. [Chapter 48](reliability.md) covers timeouts, retries and circuit breakers in detail.

## CAP and PACELC

**CAP** says that when a network partition occurs, a system can be consistent or available, not both.

| Choice | During a partition | Example behavior |
|---|---|---|
| CP | Reject writes it cannot confirm | A quorum write fails without a majority |
| AP | Accept writes and reconcile later | A replica accepts and syncs when it can |

CAP applies only during a partition. Most of the time there is no partition, and the real trade-off is
latency versus consistency: **PACELC** adds "else, latency or consistency".

| System | Partition | Else |
|---|---|---|
| PostgreSQL primary with sync replica | CP | Higher write latency for durability |
| PostgreSQL async replica | AP for reads | Stale reads, lower latency |
| Redis with async replication | AP | Possible data loss on failover |
| etcd | CP | Quorum write latency |

Do not say "we chose AP" without naming the operation. A single application can be strongly consistent
for payments and eventually consistent for a product view count.

## Consistency models

A **consistency model** describes what a client may observe. It is a promise, not an implementation detail.

| Model | Guarantee | Cost |
|---|---|---|
| Linearizable | A read sees the latest committed write | Coordination on every operation |
| Sequential | All clients see operations in one order | Coordination |
| Read-your-writes | A client sees its own write | Sticky sessions or a token |
| Monotonic reads | A client never goes backwards in time | Sticky replica |
| Eventual | Replicas converge eventually | Cheapest, stalest |

```text
Write to primary:  order 42 status = paid
Read from replica: order 42 status = pending   <- replication lag
```

**Replication lag** is the delay between a write on the primary and its appearance on a replica. It is
usually milliseconds and occasionally seconds during a spike.

Fixes for a user who must see their own write:

```ts title="src/orders/orders.service.ts (excerpt)"
async findForCustomer(id: number, customerId: number) {
  const order = await this.reader.findOrder(id);

  if (order?.customerId === customerId) {
    // The owner reads the primary, so their own write is visible.
    return this.writer.findOrder(id);
  }

  return order;
}
```

| Symptom | Likely cause | Fix |
|---|---|---|
| A user does not see their edit | Read from a lagging replica | Read-your-writes routing |
| A list flickers between old and new | Different replicas per request | Sticky replica or a version token |
| A dashboard is a few seconds behind | Eventual consistency by design | Show "as of" and accept it |
| Money is wrong after failover | Async replication lost writes | Synchronous commit or a quorum |

### Quorums

With `N` replicas, a write acknowledged by `W` and a read served by `R` overlap when `R + W > N`.

```text
N = 3 replicas
W = 2
R = 2
R + W = 4 > 3  -> a read quorum always includes the latest write
```

| N | W | R | Behaviour |
|---|---|---|---|
| 3 | 2 | 2 | Strong overlap; tolerates one failure |
| 3 | 1 | 1 | Fast, but a read may miss the write |
| 3 | 3 | 1 | Slow writes; reads see the latest |
| 5 | 3 | 3 | Tolerates two failures |

A quorum is not free. A write waits for the second replica, and a slow replica slows every write. Quorum
systems also need conflict handling for concurrent writes; a last-write-wins rule silently loses data when
clocks disagree.

## Delivery guarantees

| Guarantee | Meaning | Failure mode |
|---|---|---|
| At-most-once | Send and forget | A message can be lost |
| At-least-once | Retry until acknowledged | A message can be handled twice |
| Effectively-once | At-least-once plus deduplication | Requires stored ids |

Most brokers give at-least-once. The application turns it into effectively-once by recording which
messages it has handled.

```prisma title="prisma/schema.prisma (excerpt)"
model ProcessedMessage {
  id          String   @id
  consumer    String
  processedAt DateTime @default(now())

  @@unique([consumer, id])
}
```

```ts title="src/orders/order-placed.consumer.ts"
@Injectable()
export class OrderPlacedConsumer {
  constructor(private readonly prisma: PrismaService) {}

  async handle(message: { id: string; orderId: number }) {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.processedMessage.create({
          data: { id: message.id, consumer: 'order-placed' },
        });

        await tx.order.update({
          where: { id: message.orderId },
          data: { status: 'confirmed' },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) return; // already handled
      throw error;
    }
  }
}
```

The insert and the update commit together. A redelivery hits the unique constraint and is ignored. If the
transaction rolls back, neither the marker nor the update exists, so the retry does real work.

`isUniqueViolation` must check the specific constraint. A unique violation on another column is a real bug,
not a duplicate message.

| Deduplication key | Works when |
|---|---|
| Message id | The broker assigns a stable id |
| `(consumer, id)` | Several consumers process the same stream |
| A natural key, such as `orderId` | The operation is "set state", not "increment" |
| An idempotency key from the client | The client retries the request |

## Ordering is local

Global ordering across a distributed system is expensive. Most systems guarantee order only within a
partition or a key.

```ts title="src/orders/order.publisher.ts (excerpt)"
// Kafka: the key decides the partition, and a partition is ordered.
await this.kafka.send({
  topic: 'orders',
  messages: [{ key: String(order.id), value: JSON.stringify(event) }],
});
```

```ts title="src/orders/order.consumer.ts (excerpt)"
// RabbitMQ: one queue with one consumer preserves order per queue.
@RabbitSubscribe({ queue: 'order-events', queueOptions: { durable: true } })
async handle(event: OrderEvent) {
  await this.project(event);
}
```

| Broker | Ordering unit | How to keep related events together |
|---|---|---|
| Kafka | Partition | Use the entity id as the key |
| RabbitMQ | Queue | One queue per entity stream, or a single consumer |
| SQS FIFO | Message group | `MessageGroupId` |
| Redis Streams | Stream | One stream per entity |

Two events for the same order must go to the same partition. Two events for different orders may arrive in
any order. If the business needs a global order, it needs a single writer or a sequence number assigned by
one authority.

Even with ordered delivery, a consumer can process concurrently and finish out of order. Limit concurrency
to one per key, or store a version and reject an older one.

```ts title="src/orders/order.projection.ts (excerpt)"
await this.prisma.order.updateMany({
  where: { id: event.orderId, version: { lt: event.version } },
  data: { status: event.status, version: event.version },
});
```

The `version < event.version` condition makes an out-of-order update a no-op.

## Transactions across services

A local transaction is easy: the database guarantees all or nothing. Across services there is no shared
transaction manager in most architectures.

**Two-phase commit** asks every participant to prepare, then commit. It gives atomicity but blocks on a
coordinator failure and couples every service's availability.

| Approach | Atomic | Availability | Use it for |
|---|---|---|---|
| Local transaction | Yes, within one database | High | One service, one database |
| Two-phase commit | Yes, across participants | Low during failure | Rare, tightly coupled systems |
| Saga | No, but compensatable | High | Business workflows |
| Outbox plus events | No, but durable | High | Event publication |

A **saga** runs steps and compensates when a later step fails. [Chapter 44](../architecture/design-patterns.md) showed the method-level version;
[Chapter 46](../architecture/advanced-architecture.md) showed the NestJS `@Saga()` form.

The key property is that every step and every compensation is idempotent. A saga can retry a step after a
timeout, and the step may already have succeeded.

```text
1. Create order        (pending)
2. Charge payment      (idempotency key = order id)
3. Reserve stock       (idempotency key = order id)
4. Confirm order
   on failure: refund, release stock, mark failed
```

A saga cannot hide intermediate state. The order is briefly paid but not reserved. The UI must show a
state that explains that, and support must be able to find it.

The **outbox** pattern from [Chapter 46](../architecture/advanced-architecture.md) makes the event publication part of the local transaction. Without
it, a crash between the commit and the publish loses the event permanently.

## Locks and leases

A **distributed lock** stops two processes from doing the same work at once. It is a lease with an expiry,
because a crashed holder must not block the resource forever.

```ts title="src/common/redis-lock.ts"
@Injectable()
export class RedisLock {
  constructor(private readonly redis: Redis) {}

  async acquire(key: string, ttlMs: number): Promise<{ token: string; fence: number }> {
    const token = randomUUID();

    // Set the lock and take the next fence number in one atomic step.
    const fence = await this.redis.eval(
      `local ok = redis.call("set", KEYS[1], ARGV[1], "PX", ARGV[2], "NX")
       if not ok then return nil end
       return redis.call("incr", KEYS[2])`,
      2,
      key,
      `${key}:fence`,
      token,
      ttlMs,
    );

    if (fence === null) {
      throw new ConflictException('Another worker holds the lock.');
    }

    return { token, fence: Number(fence) };
  }

  async release(key: string, token: string): Promise<void> {
    await this.redis.eval(
      `if redis.call("get", KEYS[1]) == ARGV[1] then
         return redis.call("del", KEYS[1])
       else
         return 0
       end`,
      1,
      key,
      token,
    );
  }
}
```

`SET key token PX ttl NX` is one atomic command: set only if absent, with an expiry. The UUID makes release
safe: the script deletes the key only if the token still matches, so a worker whose lease expired cannot
delete a lock now held by someone else.

```ts title="src/reports/report.worker.ts (excerpt)"
const lease = await this.lock.acquire(`report:${reportId}`, 30_000);

try {
  const result = await this.render(reportId);
  await this.store.save(reportId, result, lease.fence);
} finally {
  await this.lock.release(`report:${reportId}`, lease.token);
}
```

A lock alone is not enough. If the work outlives the lease, another worker can start while the first is
still running. The resource must reject stale writers with a **fencing token**.

The token must be issued inside the acquisition, in the same atomic step as the lock. If the worker asks
for a number later, a stalled worker can wake up after a newer worker acquired the lock and receive a
larger number, and the resource would accept its stale write. The Lua script above sets the lock key and
increments the fence key without another command in between. The SQL below compares the number it receives
with the one already stored.

```sql
-- The store rejects a write from an older lease holder.
UPDATE reports
SET content = $1, fence = $2
WHERE id = $3 AND fence < $2;
```

| Lock detail | Why it matters |
|---|---|
| Expiry | A crashed holder cannot block forever |
| Unique token | Release only your own lock |
| Fencing token | A stale holder cannot overwrite newer work |
| Short critical section | Less chance of expiring mid-work |
| No lock across a network call | The lease expires while waiting |

Redis replication is asynchronous. A lock written to a primary can be lost in a failover before it
replicates, so two workers can believe they hold it. Redlock tries to reduce this with several
independent Redis instances, but it still depends on timing assumptions. For correctness, use a system
with consensus such as etcd or ZooKeeper, or make the operation safe without a lock.

### Consensus, briefly

**Consensus** is agreement among several nodes on one value or one order of events, even when some nodes
are slow or unreachable. A consensus system such as etcd, ZooKeeper or Consul elects one leader, and a
write is accepted only after a **quorum** (a majority) of nodes stores it.

| Property | What it gives you | What it costs |
|---|---|---|
| Majority writes | A minority cannot make decisions during a partition | Write latency to the slowest quorum member |
| Leader election | One node owns the lock or the sequence | A short election pause when the leader dies |
| Ordered log | Every node applies the same operations in the same order | More coordination than a single Redis |

You rarely implement consensus. You choose a system that already does, and you use it for the small number
of facts that must have one truth: who holds a lease, which node is the scheduler, what the next config
version is. Do not put your order data behind a consensus write on every request; the cost is latency and
availability.

A **partition** is also why a consensus system needs a majority. If five nodes split into three and two,
the group of three can elect a leader and the group of two cannot. That is the deliberate choice: stay
correct and lose availability on the minority side, rather than run two leaders that both accept writes.

PostgreSQL advisory locks are a good fit for work inside one database:

```sql
SELECT pg_try_advisory_lock(8412);
-- do work
SELECT pg_advisory_unlock(8412);
```

The lock is tied to the session, so a pooled connection must release it or return cleanly. A transaction
advisory lock (`pg_advisory_xact_lock`) releases automatically at commit or rollback.

## Clocks lie

Every machine has its own clock, and NTP corrects them gradually. Two events can be 50 ms apart and get
timestamps in the wrong order, or the same timestamp.

| Clock | Behaviour | Use for |
|---|---|---|
| Wall clock | Can jump forward or back | Human-readable timestamps |
| Monotonic clock | Always moves forward | Measuring durations |
| Database `now()` | One authority for the database | Ordering writes in one database |

```ts title="src/common/duration.ts"
const started = process.hrtime.bigint();
await work();
const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
```

Use `performance.now()` or `process.hrtime.bigint()` for durations. `Date.now()` can move backwards when
the clock is adjusted, and a negative duration breaks timeouts and metrics.

For ordering across services, do not compare wall-clock timestamps. Use a version number per entity, a
sequence assigned by one authority, or a logical clock such as Lamport timestamps when you only need
causality.

## Backpressure

A fast producer and a slow consumer create an unbounded queue. Memory grows until the process dies.

| Signal | Backpressure response |
|---|---|
| Queue depth | Slow producers or scale consumers |
| Consumer lag | Alert and add capacity |
| Database pool wait | Reject or queue with a limit |
| Event loop lag | Shed load |
| Disk usage | Stop accepting uploads |

```ts title="src/queue/consumer.ts (excerpt)"
if (await this.queue.depth('orders') > 10_000) {
  await this.broker.pause('orders');
  this.logger.warn('Paused orders consumption: backlog too deep.');
}
```

Pausing is better than reading everything into memory. A bounded queue with a rejection policy makes the
limit explicit.

## Design for failure

A few rules prevent most distributed bugs:

- Make every write idempotent with a key or a natural unique constraint.
- Publish events through an outbox, in the same transaction as the state change.
- Keep one owner per piece of data; other services call or subscribe.
- Order by key, and reject older versions.
- Use deadlines everywhere, and retry only transient failures.
- Prefer a saga to a distributed transaction.
- Treat a lock as an optimization, and fence the resource.
- Test with a stopped dependency, not only with a fast one.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Retrying a non-idempotent write | Duplicate charge or order | Idempotency key |
| Assuming a timeout means failure | The work may have succeeded | Reconcile by id |
| Reading your own write from a replica | The user sees stale data | Route the owner to the primary |
| `R + W <= N` with strong consistency expected | A read can miss the latest write | Use a quorum that overlaps |
| Deduplicating in memory | A restart reprocesses everything | Store processed ids |
| Relying on global message order | Events arrive out of order | Order by key |
| Two-phase commit across services | A coordinator failure blocks everyone | Saga with compensations |
| Lock without a fencing token | A stale holder overwrites data | Fence the write |
| Ordering by wall-clock timestamps | Clock skew reverses events | Versions or logical clocks |
| Unbounded queues | Memory exhaustion | Backpressure and limits |

## Test partial failure

A distributed design is a claim about what happens when a dependency stops answering. Test the claim, not
the happy path. The cheap version runs on one machine.

| Failure to inject | How to inject it | What to assert |
|---|---|---|
| Dependency timeout | A proxy that delays responses, or a fake client that rejects with `name: 'TimeoutError'` | The request returns in bounded time with a `503` |
| Connection reset | Stop the dependency container mid-request | The error is retried or translated, not leaked |
| Duplicate message | Send the same message twice | The effect happens once |
| Lock lease expiry | Acquire a 1 second lease, work for 3 seconds | The stale write is rejected by the fence |
| Replica lag | Pause replication, then read | The owner still reads the primary |
| Process kill | Kill the worker during a job | The job is retried and completes once |

```ts title="test/partial-failure.e2e-spec.ts (excerpt)"
it('does not charge twice when the first reply is lost', async () => {
  const key = randomUUID();

  const first = await request(app.getHttpServer())
    .post('/checkout')
    .set('Idempotency-Key', key)
    .send(validCheckout);

  const second = await request(app.getHttpServer())
    .post('/checkout')
    .set('Idempotency-Key', key)
    .send(validCheckout);

  expect(first.status).toBe(201);
  expect(second.body).toEqual(first.body);
  expect(paymentClient.charge).toHaveBeenCalledTimes(1);
});
```

Run the duplicate test against a real broker with a test consumer, and run the timeout test with the
real HTTP client rather than a mock, so the timeout configuration is exercised too. A mock proves your
branch, not your wiring.

## Practice

!!! example "Exercise 51.1: Make a consumer idempotent"

    Write a consumer that increments a counter from a message. Send the same message twice and observe
    the double count. Add a processed-message table and confirm the second delivery is ignored.

!!! example "Exercise 51.2: Observe replication lag"

    Run PostgreSQL with a read replica and write a row. Read it immediately from the replica and record
    whether it is visible. Add a read-your-writes path for the owner and repeat.

!!! example "Exercise 51.3: Break a lock"

    Acquire a Redis lock with a 1-second TTL and make the work take 3 seconds. Start a second worker after
    the TTL and confirm both run. Add a fencing token and confirm the stale write is rejected.

!!! example "Exercise 51.4: Order by key"

    Publish two events for the same order and two for different orders. Consume them with concurrency 2.
    Record the finish order. Add a version check and confirm an older event cannot overwrite a newer one.

## Summary

- A network makes failure partial and outcomes ambiguous; make writes retryable.
- CAP applies during a partition; PACELC covers the normal case of latency versus consistency.
- A consistency model is a promise about what a client can observe.
- Quorums overlap when `R + W > N`; replication lag makes reads stale.
- Most brokers deliver at least once; deduplicate with a stored message id.
- Ordering is per key, not global; use a version to reject older updates.
- A saga replaces a distributed transaction with compensations.
- A lock needs an expiry, a unique token and a fencing token issued with the lock.
- Consensus gives one truth at the cost of a quorum write; use it sparingly.
- Wall clocks cannot order events across machines; use versions or logical clocks.
- Backpressure keeps a slow consumer from exhausting memory.
- Test timeouts, duplicates, lease expiry and process kills, not only the happy path.

## Related chapters

- Previous: [Deployment](production-deployment.md)
- Next: [Advanced TypeScript](advanced-typescript.md)
- Timeouts, retries and breakers: [Reliability](reliability.md)
- Outbox and sagas: [Advanced Architecture](../architecture/advanced-architecture.md)
- Message delivery and dead letters: [RabbitMQ](../messaging/rabbitmq.md)
- Events: [Events](../messaging/events.md)
