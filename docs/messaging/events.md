# Events

Not every event needs to leave the process. When an order is
created, the same application may need to update a report, send a notification and clear a cache. Making
the order service call all three turns one action into three dependencies, and adding a fourth means
editing the order code again.

An **event** describes something that already happened: `order.created`, `user.registered`,
`invoice.paid`. The code that records the fact publishes it. The code that reacts listens. Neither side
imports the other, and a new listener can be added without touching the publisher.

This chapter covers events inside one NestJS process with `@nestjs/event-emitter`, then the harder case:
events that cross a service boundary, where the network can fail between the database write and the
publish.

## What you will learn

- When an event is a better boundary than a direct call
- How `EventEmitterModule`, `EventEmitter2` and `@OnEvent()` work
- How to name events and shape payloads
- Listener order, errors and asynchronous listeners
- What changes when events cross a process boundary
- The dual-write problem and the transactional outbox
- Idempotent consumers, retries and dead letters
- Choreography and orchestration, and when each fits
- How to test event handlers

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Event** | A record that something happened. |
| **Publisher** | The code that emits the event. |
| **Listener** | The code that reacts to the event. |
| **In-process event** | An event delivered inside one application, in memory. |
| **Domain event** | An event named in the language of the business, such as `order.paid`. |
| **Outbox** | A database table that stores events until they are published. |
| **Idempotent** | Safe to run more than once with the same result. |
| **Choreography** | Services react to each other's events with no central coordinator. |
| **Saga** | A multi-step process with compensations for steps that already happened. |
| **Eventual consistency** | Different parts agree after a delay, not at the same instant. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Basics | Events as facts, publishers and listeners |
| NestJS | `EventEmitterModule`, `EventEmitter2`, `@OnEvent()` |
| Design | Naming, payload shape, versioning |
| Ordering | Priority, synchronous and deferred listeners, errors |
| Boundaries | In-process versus broker events |
| Delivery | Outbox, retries, idempotency and dead letters |
| Workflow | Choreography, orchestration and compensation |
| Testing | Listener tests and outbox tests |

## Events inside one process

Start with the package:

```bash
npm i --save @nestjs/event-emitter
```

Register the module once in the root module:

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';

@Module({
  imports: [
    EventEmitterModule.forRoot({
      wildcard: true,
      delimiter: '.',
    }),
  ],
})
export class AppModule {}
```

`EventEmitterModule` wraps the `eventemitter2` package. `forRoot()` registers the declarative listeners
during the `onApplicationBootstrap` lifecycle hook, after every module has loaded. The module is global
by default, so providers can inject the emitter without importing it again. Set `global: false` to change
that.

`wildcard: true` enables namespace patterns. With it, an event name can be a dot-separated string such as
`order.created` or an array such as `['order', 'created']`.

## Publish and listen

Inject `EventEmitter2` and emit the event after the business change is complete:

```ts title="src/orders/orders.service.ts"
import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { OrderCreatedEvent } from './order-created.event.js';

@Injectable()
export class OrdersService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly events: EventEmitter2,
  ) {}

  async create(input: CreateOrderDto): Promise<Order> {
    const order = await this.orders.create(input);

    this.events.emit(
      'order.created',
      new OrderCreatedEvent(order.id, order.customerId),
    );

    return order;
  }
}
```

The listener decorates a method with the same event name:

```ts title="src/notifications/order-created.listener.ts"
import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { OrderCreatedEvent } from '../orders/order-created.event.js';

@Injectable()
export class OrderCreatedListener {
  private readonly logger = new Logger(OrderCreatedListener.name);

  @OnEvent('order.created')
  async sendConfirmation(event: OrderCreatedEvent): Promise<void> {
    await this.mailer.sendOrderConfirmation(event.orderId);
    this.logger.log(`Confirmation sent for ${event.orderId}`);
  }
}
```

The listener is a provider. Register it in a module and Nest will discover the decorator. The publisher
knows only the event name and payload, not who listens.

## Naming and payloads

An event name should read as a fact in the past tense: `order.created`, `payment.captured`,
`user.email_changed`. Avoid commands such as `send_email`, which describe what the publisher wants
instead of what happened. A command has one intended receiver and can fail; an event has any number of
listeners and has already happened.

Payloads should carry identifiers and the minimum data a listener needs:

```ts title="src/orders/order-created.event.ts"
export class OrderCreatedEvent {
  constructor(
    readonly orderId: string,
    readonly customerId: string,
  ) {}
}
```

Prefer ids over copies of the whole record. A listener that needs more can load the current state, and
the payload does not carry stale fields. Include a version when the shape will change, and keep old
listeners working while they catch up.

An in-process event is delivered immediately, so the payload is the same object the publisher passed.
A cross-process event is serialized, so class instances arrive as plain objects. Keep payloads plain
data.

## Listener order, errors and timing

Several listeners can handle the same event. Nest sorts them by `priority` before registering them, and
a higher number runs first. Listeners without the option use `0`, so a positive priority runs before
them and a negative one after.

```ts title="src/orders/order-created.listener.ts (excerpt)"
@OnEvent('order.created', { priority: 10 })
checkInventory(event: OrderCreatedEvent) {
  // runs before the listeners with priority 0
}

@OnEvent('order.created', { priority: -5 })
recordAnalytics(event: OrderCreatedEvent) {
  // runs last
}
```

Four rules make priority safe to use:

- Priority only orders `@OnEvent` listeners of the same event name. A wildcard listener and an exact
  listener keep the order `eventemitter2` calls them in.
- A listener registered with `async: true` is deferred, so it runs after every synchronous listener
  regardless of priority.
- Listeners in request-scoped or durable providers resolve their instance first, so their body may
  start after lower-priority listeners.
- A higher-priority listener that throws does not stop later listeners. Priority decides call order,
  not whether the next listener runs.

That last rule matters for security. Do not put an authorization check in a high-priority listener and
assume a thrown error blocks the rest. Use a guard for that.

By default, errors thrown by a listener are logged rather than rethrown, because `suppressErrors`
defaults to `true`. Set it to `false` when the publisher must see the failure:

```ts
@OnEvent('order.created', { suppressErrors: false })
async reserveStock(event: OrderCreatedEvent): Promise<void> {
  await this.stock.reserve(event.orderId);
}
```

That choice has a cost. With `suppressErrors: false`, one failing listener can make the publisher's
`emit()` throw after the database write has already committed. Decide per listener whether the publisher
should care.

## Wildcards

With `wildcard: true`, `order.*` matches exactly one segment, so it matches `order.created` and
`order.shipped` but not `order.delayed.stock`. The `**` pattern matches multiple segments, and `**` alone
matches everything:

```ts title="src/audit/audit.listener.ts"
@OnEvent('order.*')
recordOrderEvent(event: unknown) {
  // order.created, order.shipped, order.cancelled
}

@OnEvent('**')
recordEverything(event: unknown) {
  // every event, useful for logging during development
}
```

A catch-all listener is convenient while debugging and expensive in production. Every event now pays for
it, and a slow catch-all delays the events after it.

## Events before the application is ready

Listeners are registered during `onApplicationBootstrap`. An event emitted from a constructor or
`onModuleInit()` can therefore be missed, because the listener does not exist yet.

When the event must not be lost, wait for registration:

```ts title="src/app.service.ts"
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { EventEmitter2, EventEmitterReadinessWatcher } from '@nestjs/event-emitter';

@Injectable()
export class AppService implements OnApplicationBootstrap {
  constructor(
    private readonly events: EventEmitter2,
    private readonly readiness: EventEmitterReadinessWatcher,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.readiness.waitUntilReady();
    this.events.emit('app.ready', {});
  }
}
```

`EventEmitterReadinessWatcher` is exported from `@nestjs/event-emitter`. The wait is only needed for
events emitted before bootstrap completes.

## When the event must leave the process

An in-process event is fast and simple, and it disappears when the process dies. That is fine for
clearing a cache or writing an audit line that can be rebuilt. It is not fine for charging a card or
telling a warehouse to ship.

Crossing a process boundary changes the guarantees. Delivery becomes at least once, so duplicates are
normal. The network can fail between the database commit and the publish, so the event can be lost even
though the data was saved. That gap is the **dual-write problem**.

```mermaid
sequenceDiagram
    participant S as Order service
    participant DB as Database
    participant B as Broker
    S->>DB: COMMIT order
    Note over S,B: process crashes here
    S--xB: publish order.created
```

The order exists and no one was told. Retrying the publish without a record of what was pending is
guesswork. The usual fix is the **transactional outbox**:

```mermaid
sequenceDiagram
    participant S as Order service
    participant DB as Database
    participant R as Relay
    participant B as Broker
    participant C as Consumer
    S->>DB: BEGIN
    S->>DB: INSERT order
    S->>DB: INSERT outbox row
    S->>DB: COMMIT
    R->>DB: read unpublished rows
    R->>B: publish order.created
    B->>C: deliver
    C->>C: handle idempotently
    R->>DB: mark row published
```

The order and the event are written in one transaction, so either both exist or neither does. A separate
relay reads unpublished rows and publishes them, retrying until the broker accepts them. Consumers must
be idempotent because the relay can publish a row twice if it crashes after publishing and before
marking it.

The table only needs a few columns:

```sql
CREATE TABLE outbox (
  id uuid PRIMARY KEY,
  type text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
```

Keep the relay simple. Poll unpublished rows in order, publish, then mark them. A row that keeps failing
needs an alert and a decision, not an infinite loop. Delete or archive old rows on a schedule.

## Choreography and orchestration

Once several services react to events, two styles emerge.

**Choreography** has no coordinator. The order service publishes `order.created`, the payment service
listens and publishes `payment.captured`, and the shipping service listens to that. Each service knows
only the events it consumes. It is easy to add a listener and hard to see the whole flow.

**Orchestration** puts one component in charge. A saga or process manager tells each service what to do
and decides what happens when a step fails. The flow is visible in one place, at the cost of a central
component that must be maintained.

```mermaid
flowchart LR
    O[Order] -->|order.created| P[Payment]
    P -->|payment.captured| S[Shipping]
    S -->|order.shipped| N[Notification]
```

Neither style gives atomicity across services. A saga compensates: if payment succeeded and shipping
fails, it refunds the payment. A compensation is another business action, not a rollback, so it must be
idempotent and must be recorded.

Choose choreography for simple flows with few steps. Choose orchestration when the process has many
steps, needs a timeout, or must be inspected by support. Either way, persist the state of the process so
a restart does not lose track of where it was.

## Delivering events reliably

The rules from chapter 31 apply to every cross-process event:

- Consumers acknowledge after the work is committed.
- A failed handler is retried, so it must be idempotent.
- Messages that always fail go to a dead letter queue with enough context to investigate.
- A queue with several consumers does not preserve order.
- Payloads are versioned, and old consumers keep working during a deploy.

Add one more rule for events: a consumer should not publish its own event before its database write
commits. Otherwise the next service reacts to work that may still roll back.

## Testing

Call the listener directly to test its logic. It is a method on a provider, so no emitter is needed:

```ts title="src/notifications/order-created.listener.spec.ts"
it('sends one confirmation per order', async () => {
  const mailer = { sendOrderConfirmation: vi.fn() };
  const listener = new OrderCreatedListener(mailer as never);

  await listener.sendConfirmation(new OrderCreatedEvent('o1', 'c1'));

  expect(mailer.sendOrderConfirmation).toHaveBeenCalledWith('o1');
});
```

Test the emitter wiring separately, because a wrong event name fails silently:

```ts title="src/orders/orders.service.spec.ts"
it('emits order.created after the order is stored', async () => {
  const orders = { create: vi.fn().mockResolvedValue({ id: 'o1', customerId: 'c1' }) };
  const events = { emit: vi.fn() };
  const service = new OrdersService(orders as never, events as never);

  await service.create({ sku: 'book', quantity: 1 });

  expect(events.emit).toHaveBeenCalledWith(
    'order.created',
    expect.objectContaining({ orderId: 'o1' }),
  );
});
```

For the outbox, test that the row is written in the same transaction as the order, and that the relay
marks it published only after the broker accepts it.

## Common mistakes

- **Emitting before the commit.** A rollback leaves a listener reacting to work that never happened.
- **Publishing to a broker after the commit without an outbox.** A crash between the two loses the event.
- **Using a command name for an event.** `send_email` hides whether it already happened.
- **Assuming listeners are ordered.** Only synchronous listeners with priority are, and only within one
  event name.
- **Relying on a thrown listener error for security.** Later listeners still run.
- **Assuming in-process events survive a restart.** They do not.
- **Forgetting idempotency.** At least once delivery produces duplicates.
- **A catch-all listener in production.** It adds cost to every event.

## Practice

!!! example "Exercise 32.1: Replace a direct call"

    Find a service method that calls three unrelated helpers in a row. Convert one of them into an
    event listener and confirm the endpoint still behaves the same.

!!! example "Exercise 32.2: Prove the ordering rules"

    Register two listeners for one event, one with `priority: 10` and one with `async: true`. Log the
    order and explain why the async listener runs last.

!!! example "Exercise 32.3: Build an outbox"

    Add an `outbox` table and write one row in the same transaction as an order. Add a relay that
    publishes unpublished rows and marks them. Kill the process between the two steps and confirm the
    event is still published after restart.

!!! example "Exercise 32.4: Break a listener"

    Make a listener throw with `suppressErrors` left at its default. Confirm the publisher succeeds and
    the error is logged. Then set `suppressErrors: false` and observe the difference.

## Summary

- An event records something that happened; a command asks for something to happen.
- `EventEmitterModule.forRoot()` registers `@OnEvent()` listeners during application bootstrap.
- `EventEmitter2.emit()` delivers in memory, and the publisher does not know its listeners.
- Listener priority orders synchronous listeners; deferred listeners run afterwards.
- A throwing listener does not stop later listeners, so it cannot enforce authorization.
- In-process events are lost on restart and are not a delivery guarantee.
- Crossing a process boundary introduces the dual-write problem; use an outbox.
- Consumers of cross-process events must be idempotent and must handle retries.
- Choreography is simple and distributed; orchestration is visible and central.
- Compensation is a business action, not a rollback.

## Related chapters

- Previous: [RabbitMQ](rabbitmq.md)
- Next: [Docker](../infrastructure/docker.md)
- [Advanced Databases](../databases/advanced-database-engineering.md)
- [Security](../security/application-security.md)
- [Redis Caching](../infrastructure/redis-caching.md)
- [Advanced Architecture](../architecture/advanced-architecture.md)
