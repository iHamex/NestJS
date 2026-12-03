# Advanced Architecture

The application has 40 modules, two deploy pipelines and a team that wants to split it into services. The
first proposal creates six repositories and a message broker. The second proposal changes nothing and
adds a year of work. Neither starts with the actual problem: modules that share tables and import each
other's internals.

This chapter covers the structures that come after the basics: a modular monolith with real boundaries,
a hybrid application that speaks HTTP and messages, CQRS with sagas, and multi-tenancy that cannot leak
between customers.

## What you will learn

- How to keep a modular monolith from becoming a pile of modules
- How to publish a module API and hide its internals
- How a hybrid NestJS application serves HTTP and messages at once
- How `@MessagePattern` differs from `@EventPattern`
- How to call another service with `ClientProxy`
- How to structure commands, queries and events with `@nestjs/cqrs`
- How a saga reacts to events and issues compensating commands
- How an outbox makes event publishing reliable
- How to isolate tenants with a context and a required filter
- When to extract a service, and how to do it without a rewrite

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Modular monolith** | One deployable application split into modules with explicit boundaries. |
| **Public API** | The small set of exports other modules may use. |
| **Shared kernel** | A small module that several modules depend on, kept deliberately tiny. |
| **Hybrid application** | One NestJS process that listens for HTTP and for messages. |
| **Transport** | The protocol a microservice uses, such as TCP, Redis or RabbitMQ. |
| **Message pattern** | A request that expects a reply. |
| **Event pattern** | A notification that expects no reply. |
| **Client proxy** | The object that sends messages to another service. |
| **CQRS** | Separate command and query handlers. |
| **Saga** | A workflow that reacts to events and issues commands. |
| **Outbox** | A table that stores events in the same transaction as the data change. |
| **Tenant** | One customer organisation whose data must stay separate. |
| **Strangler fig** | Replacing a system gradually by routing pieces to a new one. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Boundaries | Module APIs, shared kernel, dependency direction |
| Hybrid apps | HTTP plus a microservice transport in one process |
| Messaging | Message patterns, event patterns, clients, errors |
| CQRS | Commands, queries, events, handlers, buses |
| Sagas | Event-driven workflows and compensations |
| Reliability | Outbox, idempotency, retries |
| Tenancy | Context propagation, required filters, isolation tests |
| Evolution | Extracting a service, routing, data ownership |

## Keep the monolith modular

A modular monolith is one application with clear internal boundaries. It is cheaper to run than several
services and easier to keep consistent, as long as the boundaries are real.

```text
src/
  sales/
    index.ts                 public exports
    sales.module.ts
    application/             use cases
    domain/                  entities and rules
    infrastructure/          Prisma, HTTP, messaging
  shipping/
    index.ts
    ...
  shared/
    kernel/                  ids, Money, Clock
```

The folder layout is not the boundary. The boundary is what other modules are allowed to import.

```ts title="src/sales/index.ts"
export { SalesModule } from './sales.module';
export { SalesService } from './application/sales.service';
export type { OrderSummary } from './application/order-summary';
```

```ts title="src/shipping/shipping.service.ts"
import { SalesService, OrderSummary } from '../sales';
```

```ts title="src/shipping/shipping.service.ts (rejected)"
import { PrismaOrderRepository } from '../sales/infrastructure/prisma-order.repository';
```

The second import reaches into another module's infrastructure. It couples shipping to a Prisma class and
to the sales table layout. Once that import exists, sales cannot change its database without breaking
shipping.

| Rule | Why |
|---|---|
| Import only from a module's `index.ts` | Keeps the public surface small |
| Never import another module's infrastructure | Database and vendor details stay private |
| Never query another module's tables | The owner enforces its own rules |
| Share types, not entities | A DTO is a contract; an entity has behaviour |
| Keep the shared kernel tiny | It becomes a dumping ground otherwise |

A shared kernel holds types with no dependencies: `Money`, `CustomerId`, a `Clock` interface. If it starts
importing Prisma or NestJS modules, it is no longer shared kernel; it is a hidden god module.

```ts title="src/shared/kernel/clock.ts"
export const CLOCK = Symbol('CLOCK');

export interface Clock {
  now(): Date;
}
```

```ts title="src/shared/kernel/system-clock.ts"
@Injectable()
export class SystemClock implements Clock {
  now() {
    return new Date();
  }
}
```

A `Clock` port makes time testable in every module, which [Chapter 40](../testing/testing-fundamentals.md) recommended for deterministic tests.

## Run HTTP and messages together

A **hybrid application** listens for HTTP requests and for messages from a broker in the same process.
This is the smallest step from a monolith toward services: the module boundary becomes a transport, but
the deployment stays simple.

```ts title="src/main.ts"
import { NestFactory } from '@nestjs/core';
import { Transport, MicroserviceOptions } from '@nestjs/microservices';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);

  app.connectMicroservice<MicroserviceOptions>({
    transport: Transport.RMQ,
    options: {
      urls: [process.env.RABBITMQ_URL!],
      queue: 'orders',
      queueOptions: { durable: true },
    },
  });

  await app.startAllMicroservices();
  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
```

`connectMicroservice` registers a second inbound transport on the same Nest application context. Modules,
providers and guards are shared. `startAllMicroservices` starts every registered transport, and `listen`
starts HTTP.

Supported transports include TCP, Redis, NATS, RabbitMQ, Kafka and gRPC. [Chapter 31](../messaging/rabbitmq.md) covers RabbitMQ
options such as durable queues and prefetch. The transport choice is an infrastructure decision; the
handler shape is the same.

### Message pattern versus event pattern

A message pattern is a request that expects one reply. An event pattern is a notification with no reply.

```ts title="src/orders/orders.controller.ts"
@Controller()
export class OrdersConsumer {
  constructor(private readonly orders: OrdersService) {}

  @MessagePattern({ cmd: 'get_order' })
  findOne(@Payload() data: { id: number }) {
    return this.orders.findOne(data.id);
  }

  @EventPattern('order.placed')
  async placed(@Payload() data: { id: number }) {
    await this.orders.markPlaced(data.id);
  }
}
```

| Kind | Decorator | Returns | Failure behavior |
|---|---|---|---|
| Request | `@MessagePattern` | A value or an observable | The caller receives the error |
| Event | `@EventPattern` | Nothing | The broker decides retry or dead-letter |

A message handler that throws sends the error back to the caller. An event handler that throws does not
notify the publisher, because there is no reply channel. That difference decides where you put retries and
dead-letter handling.

```bash
# Send a request and wait for the reply
curl -s http://localhost:3000/orders/42

# Publish an event through the broker CLI
rabbitmqadmin publish exchange=amq.default routing_key=order.placed \
  payload='{"id":42}'
```

The second command is a RabbitMQ management CLI call, useful for a local test. In application code, use
`ClientProxy.emit`, not the CLI.

### Call another service

```ts title="src/shipping/shipping.module.ts"
@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'ORDERS_SERVICE',
        transport: Transport.RMQ,
        options: {
          urls: [process.env.RABBITMQ_URL!],
          queue: 'orders',
          queueOptions: { durable: true },
        },
      },
    ]),
  ],
  providers: [ShippingService],
})
export class ShippingModule {}
```

```ts title="src/shipping/shipping.service.ts (excerpt)"
@Injectable()
export class ShippingService {
  constructor(
    @Inject('ORDERS_SERVICE') private readonly orders: ClientProxy,
  ) {}

  async loadOrder(id: number) {
    return lastValueFrom(
      this.orders.send<OrderSummary>({ cmd: 'get_order' }, { id }),
    );
  }

  notifyPacked(id: number) {
    this.orders.emit('order.packed', { id });
  }
}
```

`send` returns an observable that emits the reply and completes. `lastValueFrom` turns it into a promise.
`emit` returns an observable that completes when the message is published, not when a consumer handles it.

`connectMicroservice` and the client do not have to live in the same application. The sender only needs
the transport and the queue name; the receiver only needs a matching pattern.

| Symptom | Likely cause |
|---|---|
| `send` never resolves | No consumer, wrong queue or wrong pattern |
| `send` rejects with a timeout | Consumer threw, or the broker is unreachable |
| `emit` resolves but nothing happens | No bound queue or no matching `@EventPattern` |
| Messages disappear after a restart | Queue or message is not durable |
| One consumer gets all the work | Prefetch or consumer count is wrong |

Timeouts belong on the client, not only on the broker. A `send` that waits forever holds a request and a
connection. Wrap it with `timeout()` from RxJS or a client-side deadline, as [Chapter 29](../infrastructure/http-clients.md) explained for HTTP.

## Structure a use case with CQRS

`@nestjs/cqrs` provides three buses and decorators for handlers. The pattern separates a request that
changes state from a request that reads it.

```bash
npm install @nestjs/cqrs
```

```ts title="src/orders/application/cancel-order.command.ts"
export class CancelOrderCommand {
  constructor(
    readonly orderId: number,
    readonly reason: string,
  ) {}
}
```

```ts title="src/orders/application/cancel-order.handler.ts"
@CommandHandler(CancelOrderCommand)
export class CancelOrderHandler implements ICommandHandler<CancelOrderCommand> {
  constructor(private readonly orders: OrdersService) {}

  execute(command: CancelOrderCommand) {
    return this.orders.cancel(command.orderId, command.reason);
  }
}
```

```ts title="src/orders/orders.module.ts (excerpt)"
@Module({
  imports: [CqrsModule],
  controllers: [OrdersController],
  providers: [OrdersService, CancelOrderHandler, GetOrderHandler],
})
export class OrdersModule {}
```

```ts title="src/orders/orders.controller.ts (excerpt)"
@Post(':id/cancel')
@HttpCode(204)
async cancel(@Param('id', ParseIntPipe) id: number, @Body() body: CancelOrderDto) {
  await this.commandBus.execute(new CancelOrderCommand(id, body.reason));
}
```

The controller builds a command and hands it to the bus. The bus finds the handler by the command's class.
The handler contains the use case.

A query works the same way:

```ts title="src/orders/application/get-order.handler.ts"
@QueryHandler(GetOrderQuery)
export class GetOrderHandler implements IQueryHandler<GetOrderQuery> {
  constructor(private readonly prisma: PrismaService) {}

  execute(query: GetOrderQuery) {
    return this.prisma.order.findUnique({
      where: { id: query.id },
      select: { id: true, status: true, totalCents: true },
    });
  }
}
```

| Bus | Method | Returns | Use it for |
|---|---|---|---|
| `CommandBus` | `execute` | The handler result | Writes that enforce rules |
| `QueryBus` | `execute` | The handler result | Reads shaped for a screen |
| `EventBus` | `publish` | Nothing | Side effects after a change |

CQRS adds a lookup step. Use it when the action needs one place for logging, authorisation or queueing, or
when the read shape is genuinely different from the write model. Do not wrap every service method.

## Coordinate with a saga

A **saga** listens for events and issues commands. It is the coordination layer for a workflow that spans
several handlers or services.

```ts title="src/checkout/checkout.saga.ts"
@Injectable()
export class CheckoutSaga {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Saga()
  orderPlaced = (events$: Observable<unknown>): Observable<unknown> => {
    return events$.pipe(
      ofType(OrderPlacedEvent),
      mergeMap((event) =>
        this.commandBus.execute(new ReserveStockCommand(event.orderId)),
      ),
    );
  };
}
```

`@Saga()` marks a method that receives the event stream and returns a stream of commands. `ofType` filters
the events; `mergeMap` runs the command for each one.

A compensation is another command, issued when a later step fails:

```ts title="src/checkout/checkout.saga.ts (excerpt)"
paymentFailed = (events$: Observable<unknown>): Observable<unknown> => {
  return events$.pipe(
    ofType(PaymentFailedEvent),
    mergeMap((event) =>
      this.commandBus.execute(new ReleaseStockCommand(event.orderId)),
    ),
  );
};
```

The saga is not a transaction. It records progress and compensates. Make each command idempotent, because
a redelivered event can run the same compensation twice. [Chapter 44](design-patterns.md) showed the same rule at the method
level.

## Publish through an outbox

An event published inside a request can be lost between the database commit and the broker publish. The
process can crash, the broker can be down, or the network can fail after the row was written.

An **outbox** stores the event in the same transaction as the data change. A separate worker reads the
outbox and publishes it.

```prisma title="prisma/schema.prisma (excerpt)"
model OutboxMessage {
  id          BigInt   @id @default(autoincrement())
  type        String
  payload     Json
  createdAt   DateTime @default(now()) @map("created_at")
  publishedAt DateTime? @map("published_at")

  @@index([publishedAt, createdAt])
  @@map("outbox_messages")
}
```

```ts title="src/orders/orders.service.ts (excerpt)"
await this.prisma.$transaction(async (tx) => {
  await tx.order.update({
    where: { id: orderId },
    data: { status: 'placed' },
  });

  await tx.outboxMessage.create({
    data: { type: 'order.placed', payload: { orderId } },
  });
});
```

```ts title="src/outbox/outbox.worker.ts"
@Interval(1000)
async publishPending() {
  const messages = await this.outbox.findUnpublished(50);

  for (const message of messages) {
    await this.broker.emit(message.type, message.payload);
    await this.outbox.markPublished(message.id);
  }
}
```

The transaction guarantees that the row and the event exist together. The worker guarantees eventual
delivery. If the worker publishes and crashes before `markPublished`, the event is published twice, which
is why consumers must deduplicate by event id.

| Failure | Outbox result |
|---|---|
| Database commit fails | No row, no event |
| Broker is down | Row waits; the worker retries |
| Worker crashes after publish | Possible duplicate; consumer deduplicates |
| Worker is slow | Events are delayed, not lost |

Use `SELECT ... FOR UPDATE SKIP LOCKED` when several workers read the outbox, so two workers do not claim
the same row. [Chapter 23](../databases/advanced-database-engineering.md) covers that query pattern.

## Isolate tenants

Multi-tenancy means one application serves several customer organisations. There are three isolation
levels, and the right one depends on the contract and the risk.

| Model | Isolation | Cost | Use it when |
|---|---|---|---|
| Shared database, `tenant_id` column | Logical | Lowest | Many small tenants |
| Schema per tenant | Stronger | Medium | Dozens of tenants, shared database |
| Database per tenant | Strongest | Highest | Regulated or large customers |

For the shared model, every query needs the tenant. A missing filter is a data leak, and it looks like a
normal query in review.

### Carry the tenant in a context

```ts title="src/tenancy/tenant-context.ts"
import { AsyncLocalStorage } from 'node:async_hooks';

export type TenantStore = { tenantId: string; userId: string };

export const tenantStore = new AsyncLocalStorage<TenantStore>();

export function currentTenant(): TenantStore {
  const store = tenantStore.getStore();

  if (!store) {
    throw new Error('No tenant context. Is the request authenticated?');
  }

  return store;
}
```

```ts title="src/tenancy/tenant.middleware.ts"
@Injectable()
export class TenantMiddleware implements NestMiddleware {
  use(request: RequestWithUser, _response: Response, next: NextFunction) {
    const tenantId = request.user?.tenantId;

    if (!tenantId) {
      return next(new UnauthorizedException('A tenant is required.'));
    }

    tenantStore.run({ tenantId, userId: request.user.id }, () => next());
  }
}
```

`run` executes the rest of the request inside the store. Every async call in that chain, including a
database query, can read `currentTenant()`.

The store must come from the authenticated user, never from a header or a query parameter that the client
controls.

### Require the tenant in the data layer

A context is only useful if the query uses it. Wrap the repository calls that must be scoped.

```ts title="src/orders/tenant-orders.repository.ts"
@Injectable()
export class TenantOrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findMany() {
    return this.prisma.order.findMany({
      where: { tenantId: currentTenant().tenantId },
    });
  }

  async findOne(id: number) {
    const order = await this.prisma.order.findFirst({
      where: { id, tenantId: currentTenant().tenantId },
    });

    if (!order) throw new NotFoundException('Order not found.');
    return order;
  }
}
```

`findFirst` with both conditions returns `null` for another tenant's order, and the response is `404`
rather than `403`. That avoids confirming that the id exists.

PostgreSQL row-level security adds a second layer. The application sets the tenant on the connection, and
the policy filters rows even if a query forgets the condition.

```sql
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY orders_tenant_isolation ON orders
  USING (tenant_id = current_setting('app.tenant_id', true));
```

```ts title="src/prisma/prisma.service.ts (excerpt)"
async setTenant(tenantId: string) {
  await this.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
}
```

`true` makes the setting local to the transaction. Set it on the same connection that runs the query;
a pooled connection can otherwise carry the previous tenant's value. This is an advanced control: test it
with two tenants before trusting it.

### Test the isolation

```ts title="test/tenancy.e2e-spec.ts"
it('does not return another tenant\'s order', async () => {
  const own = await createOrder({ tenantId: 'shop-a' });
  const other = await createOrder({ tenantId: 'shop-b' });

  await request(app.getHttpServer())
    .get(`/orders/${other.id}`)
    .set('Authorization', `Bearer ${tokenForShopA}`)
    .expect(404);

  await request(app.getHttpServer())
    .get(`/orders/${own.id}`)
    .set('Authorization', `Bearer ${tokenForShopA}`)
    .expect(200);
});
```

This test is not optional. Tenant isolation is the one bug that can end a contract.

## Extract a service without a rewrite

A service extraction is justified by a force, not by a diagram.

| Force | Extraction makes sense |
|---|---|
| Independent scaling | One module needs 10x the CPU |
| Different runtime | A Python model or a Go proxy |
| Team ownership | A team deploys on its own schedule |
| Failure isolation | A crash must not take down checkout |
| Compliance | Data must live in another region |

If none of these apply, keep the module and fix the boundary. A service split adds network failure,
distributed transactions, versioned contracts and a second deploy pipeline.

The **strangler fig** approach moves traffic piece by piece:

```mermaid
flowchart LR
    C[Client] --> G[Gateway]
    G -->|/orders| O[Existing monolith]
    G -->|/search| S[New search service]
    O -->|events| S
```

1. Put a gateway or router in front of the monolith.
2. Extract one capability behind a stable interface.
3. Route a small share of traffic to the new service.
4. Move the data ownership, then delete the old code path.

The gateway can be Nginx, an API gateway or a NestJS controller that forwards. Start with a read-only
capability, because reads are easier to roll back than writes.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Deep imports across modules | A schema change breaks unrelated code | Import from the public `index.ts` |
| Shared kernel imports Prisma | Every module depends on the database | Keep the kernel free of infrastructure |
| `@EventPattern` used for a request | The caller waits forever | Use `@MessagePattern` |
| No client timeout | A stuck request holds a connection | Add a deadline |
| CQRS on every CRUD route | Handlers duplicate services | Use CQRS for real use cases |
| Saga without idempotency | Retries double-charge or double-release | Idempotency keys |
| Event published before commit | A listener reacts to a rolled-back change | Outbox or publish after commit |
| Tenant from a header | A client can choose another tenant | Read it from the authenticated user |
| Tenant filter in some queries | Silent data leak | One scoped repository plus RLS |
| Splitting services too early | Distributed monolith | Fix module boundaries first |

## Practice

!!! example "Exercise 46.1: Draw the module graph"

    List every import between the modules in your project. Mark deep imports and shared tables. Pick one
    deep import and replace it with a method on the module's public service.

!!! example "Exercise 46.2: Add one message handler"

    Add a `@MessagePattern({ cmd: 'health' })` to an application that already listens on HTTP. Start it as
    a hybrid app and call the handler from another NestJS app with `ClientProxy.send`.

!!! example "Exercise 46.3: Break the tenant filter"

    Remove the tenant condition from `findOne` and run the isolation test. Confirm it returns another
    tenant's order. Restore the condition and add a unit test that asserts the filter is present.

!!! example "Exercise 46.4: Design an outbox"

    Write the transaction that changes an order to `placed` and inserts an outbox row. Then write the
    worker loop that publishes unpublished rows. Explain what happens if the worker crashes after the
    publish and before the update.

## Summary

- A modular monolith is one deploy with real module boundaries: a small public API and no deep imports.
- Keep the shared kernel tiny and free of infrastructure.
- A hybrid application serves HTTP and messages from one NestJS process.
- `@MessagePattern` returns a reply; `@EventPattern` does not.
- `ClientProxy.send` waits for a reply; `emit` only publishes.
- CQRS gives commands, queries and events a bus and a handler.
- A saga reacts to events and issues commands, with compensations for failure.
- An outbox writes the event with the data, so a crash cannot lose it.
- Tenant isolation needs a context from the authenticated user, a required filter and an end-to-end test.
- Extract a service when a real force demands it, and move traffic gradually.

## Related chapters

- Previous: [Domain-Driven Design](domain-driven-design.md)
- Next: [Performance](../advanced/performance.md)
- Modules and dynamic modules: [Modules](../nestjs/modules.md)
- RabbitMQ transport: [RabbitMQ](../messaging/rabbitmq.md)
- Events and the outbox: [Events](../messaging/events.md)
- Request context: [Middleware](../nestjs/middleware.md)
