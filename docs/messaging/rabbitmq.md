# RabbitMQ

An HTTP call waits for an answer. Some work should not wait: sending a receipt, resizing an image,
recalculating a report. The caller needs the job accepted, not finished.

A **message broker** accepts a message, stores it and delivers it to another process later. RabbitMQ is
the broker this book uses. This chapter runs it locally, publishes from NestJS, consumes in a worker,
and covers the parts that break in production: acknowledgements, retries, dead letters and ordering.

## What you will learn

- How an exchange, a binding and a queue route one message
- How to run RabbitMQ and inspect it from the command line
- How a NestJS consumer connects with `Transport.RMQ`
- When to use `@MessagePattern()` and when `@EventPattern()`
- Who acknowledges a message, and what happens when a handler throws
- How to retry, dead-letter and inspect failed messages
- Which settings make a message survive a broker restart
- Why quorum queues exist and what they cost
- How prefetch changes fairness
- How to make a consumer idempotent and why ordering is harder than it looks
- How to test a consumer without a broker

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Producer** | The code that publishes a message. |
| **Consumer** | The process that receives and handles it. |
| **Exchange** | The routing rule that decides which queues receive a copy. |
| **Binding** | A link between an exchange and a queue, with a key to match. |
| **Routing key** | A label on the message that the binding matches. |
| **Queue** | The ordered store of messages waiting for a consumer. |
| **Acknowledgement** | The consumer telling the broker it finished the message. |
| **Prefetch** | How many unacknowledged messages one consumer may hold. |
| **Dead letter** | A message moved aside after it could not be handled. |
| **Quorum queue** | A replicated queue that survives the loss of a node. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Model | Exchanges, bindings, queues, routing keys |
| Setup | Local broker, management UI, `rabbitmqctl`, HTTP API |
| NestJS | `Transport.RMQ`, `ClientProxy`, `@MessagePattern()`, `@EventPattern()` |
| Delivery | Acknowledgements, prefetch, retries, dead letters |
| Durability | Durable queues, persistent messages, publisher confirms |
| Reliability | Quorum queues, idempotency, ordering |
| Operations | Queue depth, consumer count, purge, inspection |
| Testing | Handler tests and a real broker test |

## Run RabbitMQ locally

The management image includes the web UI and the `rabbitmqadmin` tool:

```bash
docker run -d --name rabbitmq \
  -p 5672:5672 \
  -p 15672:15672 \
  rabbitmq:4-management
```

```text
Unable to find image 'rabbitmq:4-management' locally
Status: Downloaded newer image for rabbitmq:4-management
```

- `5672` is the AMQP port your application connects to.
- `15672` is the management UI and HTTP API.
- The tag `4-management` pins a major version and enables the management plugin.

Open `http://localhost:15672` and sign in with `guest` / `guest`. The default account only works from
`localhost`, which is why a container on another host cannot use it.

Wait until the broker is ready:

```bash
docker exec rabbitmq rabbitmq-diagnostics -q ping
```

```text
Ping succeeded
```

Then look at the broker:

```bash
docker exec rabbitmq rabbitmqctl status
docker exec rabbitmq rabbitmqctl list_queues name messages consumers
docker exec rabbitmq rabbitmqctl list_exchanges name type
docker exec rabbitmq rabbitmqctl list_bindings
```

```text
name           messages  consumers
orders_queue   0         1
```

`list_queues` is the first command to run when messages seem stuck. No consumers means nobody is
listening. A growing `messages` count means the consumer is slower than the producer.

Create a queue without writing code:

```bash
docker exec rabbitmq rabbitmqadmin declare queue name=orders_queue durable=true
```

```text
queue declared
```

Publish one message to it:

```bash
docker exec rabbitmq rabbitmqadmin publish routing_key=orders_queue payload='{"orderId":17}'
docker exec rabbitmq rabbitmqctl list_queues name messages
```

```text
name           messages
orders_queue   1
```

Read the queue through the HTTP API when you want JSON in a script:

```bash
curl -s -u guest:guest http://localhost:15672/api/queues/%2F/orders_queue | jq '.messages, .consumers'
```

`%2F` is the URL encoding of the default virtual host `/`.

## The commands you will use every day

| Command | What it does |
|---|---|
| `rabbitmqctl status` | Broker version, listeners and resource alarms |
| `rabbitmqctl list_queues name messages consumers` | Queue depth and consumer count |
| `rabbitmqctl list_queues name type` | Queue type, such as `quorum` or `classic` |
| `rabbitmqctl list_consumers` | Which channels consume from which queue |
| `rabbitmqctl list_bindings` | Exchange to queue bindings |
| `rabbitmqctl purge_queue orders_queue` | Delete every message in one queue |
| `rabbitmqctl delete_queue orders_queue` | Delete the queue itself |
| `rabbitmqadmin declare queue name=q durable=true` | Create a queue from the shell |
| `rabbitmqadmin publish routing_key=q payload='{}'` | Publish one message |
| `rabbitmqadmin get queue=q count=1` | Read messages without a consumer |
| `rabbitmq-diagnostics -q ping` | Check that the node answers |

`rabbitmqadmin get` removes the message it returns unless you pass `ackmode=reject_requeue_true`. Use it
for inspection, not for production consumption.

## How a message is routed

A producer publishes to an **exchange**, never to a queue. The exchange compares the routing key with
its bindings and copies the message into every queue that matches.

```mermaid
flowchart LR
    P[Producer] -->|publish, routing key| X[orders exchange]
    X -->|binding orders.*| Q1[orders_queue]
    X -->|binding orders.created| Q2[audit_queue]
    Q1 --> C1[Order worker]
    Q2 --> C2[Audit worker]
```

| Exchange type | Routing rule | Typical use |
|---|---|---|
| `direct` | Binding key equals routing key | One known worker |
| `fanout` | Every bound queue, key ignored | Broadcast to all subscribers |
| `topic` | Key matches a pattern with `*` and `#` | Several services filter one stream |
| `headers` | Match on headers instead of the key | Routing on several attributes |

The default exchange is a nameless direct exchange. Every queue is bound to it under its own name, so
publishing with routing key `orders_queue` delivers to that queue. That is why simple examples look
like they publish straight to a queue.

NestJS publishes without a named exchange unless you enable `wildcards`. Without it, the queue name is
the routing key and one message reaches exactly one queue. With `wildcards: true`, the transport uses
a topic exchange where `*` matches one word and `#` matches zero or more words.

## Connect a consumer

Install the clients that the transport uses:

```bash
npm i --save amqplib amqp-connection-manager
```

A consumer is a Nest application with no HTTP server:

```ts title="src/worker.ts"
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { WorkerModule } from './worker.module.js';

const app = await NestFactory.createMicroservice<MicroserviceOptions>(
  WorkerModule,
  {
    transport: Transport.RMQ,
    options: {
      urls: ['amqp://localhost:5672'],
      queue: 'orders_queue',
      noAck: false,
      prefetchCount: 10,
      queueOptions: {
        durable: true,
        deadLetterExchange: 'orders.dlx',
        deadLetterRoutingKey: 'orders.failed',
      },
    },
  },
);

await app.listen();
```

Register the same module in `WorkerModule`. The worker has no `listen(3000)` call, because it serves
no HTTP.

| Option | Effect |
|---|---|
| `urls` | One broker URL, or several for a cluster |
| `queue` | The queue this consumer reads |
| `noAck` | `true` by default: the broker treats a message as delivered immediately |
| `prefetchCount` | Unacknowledged messages allowed on this channel |
| `queueOptions.durable` | The queue survives a broker restart |
| `queueOptions.deadLetterExchange` | Where rejected or expired messages go |
| `persistent` | Marks published messages for disk storage |

`noAck` defaults to `true`. That default is easy to miss and it silently disables retries: the message
is gone from the broker before the handler runs.

## Handlers: request or event

NestJS has two decorators, and the choice decides whether the caller waits.

```ts title="src/orders/orders.controller.ts"
import { Controller } from '@nestjs/common';
import { EventPattern, MessagePattern, Payload } from '@nestjs/microservices';

@Controller()
export class OrdersController {
  @MessagePattern('order.find')
  find(@Payload() body: { id: number }) {
    return this.orders.findOne(body.id);
  }

  @EventPattern('order.created')
  async created(@Payload() body: { id: number }) {
    await this.reports.refresh(body.id);
  }
}
```

| Decorator | Caller | Return value | Use for |
|---|---|---|---|
| `@MessagePattern()` | Waits for a reply | Sent back as the response | A query or a command with a result |
| `@EventPattern()` | Does not wait | Ignored | A fact that other code reacts to |

A `@MessagePattern()` handler that throws sends an error to the caller. An `@EventPattern()` handler
that throws has nobody to tell, so the failure must be logged, retried or dead-lettered.

## Publish from another service

The API publishes through a `ClientProxy`:

```ts title="src/orders/orders.service.ts"
import { Inject, Injectable } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class OrdersService {
  constructor(@Inject('ORDERS_CLIENT') private readonly client: ClientProxy) {}

  async create(dto: CreateOrderDto) {
    const order = await this.orders.save(dto);

    this.client.emit('order.created', { id: order.id });
    return order;
  }

  findReport(id: number) {
    return firstValueFrom(this.client.send('order.find', { id }));
  }
}
```

Register the client in the module:

```ts title="src/orders/orders.module.ts"
import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';

@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'ORDERS_CLIENT',
        transport: Transport.RMQ,
        options: {
          urls: ['amqp://localhost:5672'],
          queue: 'orders_queue',
          persistent: true,
          queueOptions: { durable: true },
        },
      },
    ]),
  ],
  providers: [OrdersService],
})
export class OrdersModule {}
```

`emit()` publishes and returns immediately. `send()` publishes and returns an `Observable` that
resolves with the handler's reply, which is why `firstValueFrom` converts it to a promise.

`emit()` does not confirm that the broker stored the message. A crash between the database commit and
the publish loses the event. [Chapter 32](events.md) covers the outbox pattern that fixes this.

## Acknowledgement: who owns the message

An acknowledgement is the consumer saying "I finished this". Until then, the broker keeps the message.

With `noAck: true`, there is nothing to acknowledge. The broker considers the message delivered as
soon as it writes it to the socket, so a crash during the handler loses it.

With `noAck: false`, NestJS acknowledges after the handler resolves. When the handler throws, no
acknowledgement is sent, and the message stays unacknowledged on the channel:

```ts title="src/workers/orders.consumer.ts"
@EventPattern('order.created')
async created(@Payload() body: { id: number }) {
  try {
    await this.reports.refresh(body.id);
  } catch (error) {
    this.logger.error(`report failed for order ${body.id}`, error);
    throw error;
  }
}
```

The message is not retried instantly. It stays unacknowledged until the channel closes, which happens
when the connection drops. Then the broker requeues it, and the same failing message can return.

| Situation | With `noAck: false` |
|---|---|
| Handler resolves | Message acknowledged and removed |
| Handler throws | No acknowledgement; requeued when the channel closes |
| Consumer process crashes | Connection closes; message requeued |
| Message rejected with `requeue: false` | Sent to the dead-letter exchange |

An unacknowledged message never reaches a dead-letter queue. Dead lettering happens on reject, expiry
or overflow, not on silence.

## Retry and dead letters

Create the dead-letter exchange and queue once, at deploy time:

```bash
docker exec rabbitmq rabbitmqadmin declare exchange name=orders.dlx type=direct
docker exec rabbitmq rabbitmqadmin declare queue name=orders_failed durable=true
docker exec rabbitmq rabbitmqadmin declare binding \
  source=orders.dlx destination=orders_failed routing_key=orders.failed
```

Then point the main queue at it:

```ts title="src/worker.ts (excerpt)"
queueOptions: {
  durable: true,
  deadLetterExchange: 'orders.dlx',
  deadLetterRoutingKey: 'orders.failed',
  messageTtl: 60_000,
}
```

`messageTtl` expires a message that waits too long in the queue. An expired message is dead-lettered,
so a queue that nobody consumes does not grow forever.

Inspect the result:

```bash
docker exec rabbitmq rabbitmqctl list_queues name messages
docker exec rabbitmq rabbitmqadmin get queue=orders_failed count=5
```

A message in `orders_failed` is evidence, not a fix. Read its headers to see why it failed, then either
fix the consumer and republish or discard it deliberately.

Design retries with a limit. A consumer that always throws and always requeues is a poison message
loop that never ends.

## Durability: queue, message, confirm

Three separate settings are needed for a message to survive a broker restart:

| Setting | Where | What it protects |
|---|---|---|
| `durable: true` | Queue declaration | The queue definition survives |
| `persistent: true` | Publish | The message is written to disk |
| Publisher confirm | Broker and channel | The producer knows the broker stored it |

A durable queue does not make its messages persistent, and a persistent message in a non-durable queue
is still lost when the queue is deleted. Set both.

```ts title="src/worker.ts (excerpt)"
options: {
  urls: ['amqp://localhost:5672'],
  queue: 'orders_queue',
  persistent: true,
  queueOptions: { durable: true },
}
```

Verify the queue type and its durability:

```bash
docker exec rabbitmq rabbitmqctl list_queues name type durable messages
```

```text
name           type      durable  messages
orders_queue   quorum    true     0
```

## Quorum queues

A classic queue lives on one node. If that node is lost, the queue and its messages go with it.

A **quorum queue** replicates its contents across the cluster using Raft. It is always durable and
never exclusive, and it never keeps messages only in memory. Declare one with `queueType`:

```ts title="src/worker.ts (excerpt)"
queueOptions: {
  durable: true,
  queueType: 'quorum',
  deadLetterExchange: 'orders.dlx',
  deadLetterRoutingKey: 'orders.failed',
}
```

| Property | Quorum queue |
|---|---|
| Replication | Across cluster nodes, by Raft |
| Durability | Always durable |
| Exclusive | Never |
| Memory-only messages | Not supported |
| Default group size | 3, which needs at least 3 nodes |
| Default delivery limit | 20 attempts since RabbitMQ 4.0 |

The group size is why a single-node development broker is a poor test of quorum behaviour: with fewer
than three nodes, the cluster cannot place three replicas.

## Prefetch and fair dispatch

Prefetch limits how many unacknowledged messages one consumer holds. Without a limit, RabbitMQ pushes
everything it can, and one busy consumer sits on a large pile while another is idle.

```ts title="src/worker.ts (excerpt)"
options: {
  urls: ['amqp://localhost:5672'],
  queue: 'orders_queue',
  noAck: false,
  prefetchCount: 10,
}
```

Compare the queue depth with the consumer count:

```bash
docker exec rabbitmq rabbitmqctl list_queues name messages messages_unacknowledged consumers
```

```text
name           messages  messages_unacknowledged  consumers
orders_queue   420       10                       2
```

Ten unacknowledged messages out of 420 is a healthy sign that prefetch is working. A prefetch that is
too large makes one consumer look busy while others starve; too small wastes round trips.

## Idempotency

Delivery is at least once. A consumer can receive the same message twice after a crash, a requeue or a
network failure, so the handler must tolerate a repeat.

The cheapest protection is a database constraint:

```ts title="src/reports/reports.service.ts"
async recordProcessed(messageId: string, orderId: number) {
  try {
    await this.processed.insert({ messageId });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return;
    }
    throw error;
  }

  await this.reports.refresh(orderId);
}
```

`messageId` needs a unique index. The second delivery loses the race, sees the conflict and returns
without doing the work twice.

Use the message's ID, not the order ID, when one order legitimately produces several events.

## Ordering

RabbitMQ delivers messages in the order they reach a queue, but completion order is not delivery order.
Two consumers, or a redelivery, can finish out of sequence.

If the order matters:

- Use one consumer per queue, which limits throughput.
- Use **single active consumer**, so only one consumer receives at a time.
- Use a **stream**, which keeps an append-only log with explicit offsets.
- Partition by key, so all messages for one order go to one queue.
- Carry a version or sequence number and reject an older one.

```bash
docker exec rabbitmq rabbitmqctl list_queues name consumers
```

A queue with two consumers has no ordering guarantee, no matter how the handler is written.

## Test a consumer

Call the handler as a plain method with a fake payload:

```ts title="src/workers/orders.consumer.spec.ts"
it('refreshes the report once', async () => {
  const refresh = vi.fn().mockResolvedValue(undefined);
  const consumer = new OrdersConsumer({ refresh } as never, { record: vi.fn() } as never);

  await consumer.created({ id: 17 });

  expect(refresh).toHaveBeenCalledWith(17);
});
```

Then test the real path: a broker, one published message and one assertion that the side effect
happened. Start the broker in CI, publish through `ClientProxy` and wait for the handler with a short
timeout. Keep the wait bounded, or a broken consumer makes the suite hang.

Also test the failure branch: a handler that throws must leave the message unacknowledged, and a
handler that sees a duplicate must not repeat the side effect.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Leaving `noAck` at its default | Messages are lost when a handler crashes | Set `noAck: false` |
| Durable queue, non-persistent publish | Messages vanish on restart | Set `persistent: true` |
| Expecting a thrown error to dead-letter | The message stays unacknowledged | Reject, or let the channel close |
| Unlimited requeue | The same poison message loops forever | Add a retry limit and a dead-letter queue |
| No prefetch limit | One consumer hoards messages | Set `prefetchCount` |
| Depending on order with several consumers | Results appear out of sequence | Single consumer, or partition by key |
| Handling a duplicate as new work | Double charge or double email | Unique key or idempotency check |
| Publishing before the transaction commits | The event describes a row that does not exist | Outbox, [Chapter 32](events.md) |
| Testing only the happy path | Failure and duplicate paths stay broken | Test throw, requeue and duplicate |

## Practice

!!! example "Exercise 31.1: Watch the queue"

    Start the broker, publish five messages with `rabbitmqadmin` and no consumer. Record
    `list_queues` before and after. Start the worker and watch the count drop. Explain what
    `messages_unacknowledged` means when the worker is halfway through a batch.

!!! example "Exercise 31.2: Lose a message on purpose"

    Set `noAck: true`, throw inside the handler and kill the worker. Restart it and check whether the
    message returns. Repeat with `noAck: false`. Record both results and the reason.

!!! example "Exercise 31.3: Dead-letter a message"

    Declare `orders.dlx` and `orders_failed`, point the queue at them, then publish a message that
    makes the handler throw with `noAck: false`. Read `orders_failed` and explain why nothing arrived
    until the channel closed.

!!! example "Exercise 31.4: Break the order"

    Publish three events for the same order with a sequence number. Run two consumer instances and log
    the completion order. Then use one consumer and compare. State which setting you would choose for
    payments and why.

## Summary

- Producers publish to an exchange; bindings route copies into queues.
- `rabbitmqctl list_queues name messages consumers` answers most "where is my message" questions.
- NestJS consumes with `Transport.RMQ` and handles messages with `@MessagePattern()` or `@EventPattern()`.
- `noAck` defaults to `true`, so a crash loses the message unless you change it.
- With `noAck: false`, an error leaves the message unacknowledged until the channel closes.
- Dead lettering needs a reject, an expiry or an overflow, not silence.
- Durable queue, persistent message and publisher confirm are three separate settings.
- A quorum queue replicates across nodes and is always durable.
- Prefetch decides fairness between consumers.
- Delivery is at least once, so consumers must be idempotent.
- Ordering needs one consumer, a stream, or partitioning by key.

## Related chapters

- Previous: [Redis Caching](../infrastructure/redis-caching.md)
- Next: [Events](events.md)
- [Security](../security/application-security.md)
- [Redis Caching](../infrastructure/redis-caching.md)
- [Docker](../infrastructure/docker.md)
