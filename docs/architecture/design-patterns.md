# Design Patterns

Checkout starts with one payment provider. Six months later there are two, then a wallet, then a manual
bank transfer for large orders. The first version was a clean `if` statement. The fourth version is a
180-line method that every developer avoids.

A design pattern is a named solution to a problem that appears repeatedly. The name is useful because it
compresses a design conversation: "use a strategy here" says more than a paragraph. The pattern is only
useful when the problem is real.

## What you will learn

- What a pattern is, and why naming one helps a team
- How strategy removes a growing `if` chain
- How a factory decides which implementation to create
- How an adapter isolates a third-party SDK
- How a decorator adds behaviour without editing the class
- How a facade gives callers one entry point over several services
- How the observer pattern decouples a side effect from the main flow
- How chain of responsibility appears in NestJS guards and pipes
- How CQRS and the mediator idea separate reads from writes
- How a saga recovers from a step that fails halfway
- When a pattern makes the code worse

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Pattern** | A reusable design for a recurring problem, with a name. |
| **Strategy** | Interchangeable algorithms behind one interface. |
| **Factory** | Code that decides which implementation to create. |
| **Adapter** | A wrapper that makes one interface look like another. |
| **Decorator** | A wrapper that adds behaviour around an existing object. |
| **Facade** | One simple interface over several complicated parts. |
| **Observer** | A publisher notifies subscribers without knowing them. |
| **Chain of responsibility** | A request passes through handlers until one handles it. |
| **Command** | An object that represents an action to perform. |
| **Mediator** | A central object that routes requests between components. |
| **CQRS** | Command query responsibility segregation: separate write and read models. |
| **Saga** | A multi-step workflow with compensating actions for failure. |
| **Compensation** | The action that undoes a completed step. |

## Feature map

| Pattern | Problem it solves | NestJS form |
|---|---|---|
| Strategy | Several algorithms behind one call | Interface plus injected implementations |
| Factory | Choosing an implementation at runtime | Provider factory or a registry |
| Adapter | A vendor SDK with an awkward API | A class implementing your port |
| Decorator | Adding behaviour around a method | Interceptor or a wrapper class |
| Facade | Callers need one entry point | An application service |
| Observer | Side effects should not block the main flow | `EventEmitter2` or a queue |
| Chain | Several checks in order | Guards and pipes |
| Command | An action needs to be queued or logged | A command object plus a handler |
| CQRS | Reads and writes need different models | `@nestjs/cqrs` buses |
| Saga | A workflow spans several services | Orchestrator with compensations |

## Strategy

A **strategy** puts several interchangeable algorithms behind one interface. The caller picks one and
calls the same method.

```ts title="src/payments/payment.gateway.ts"
export type PaymentRequest = {
  amountCents: number;
  currency: 'EUR' | 'USD';
  token: string;
};

export type PaymentResult = {
  providerId: string;
  status: 'captured' | 'pending' | 'failed';
};

export interface PaymentGateway {
  readonly provider: string;
  charge(request: PaymentRequest): Promise<PaymentResult>;
}
```

```ts title="src/payments/stripe.gateway.ts"
@Injectable()
export class StripeGateway implements PaymentGateway {
  readonly provider = 'stripe';

  constructor(private readonly stripe: StripeClient) {}

  async charge(request: PaymentRequest) {
    const intent = await this.stripe.paymentIntents.create({
      amount: request.amountCents,
      currency: request.currency,
      payment_method: request.token,
      confirm: true,
    });

    return {
      providerId: intent.id,
      status: intent.status === 'succeeded' ? 'captured' : 'pending',
    };
  }
}
```

```ts title="src/payments/payments.service.ts"
@Injectable()
export class PaymentsService {
  private readonly gateways: Map<string, PaymentGateway>;

  constructor(gateways: PaymentGateway[]) {
    this.gateways = new Map(gateways.map((gateway) => [gateway.provider, gateway]));
  }

  charge(provider: string, request: PaymentRequest) {
    const gateway = this.gateways.get(provider);

    if (!gateway) {
      throw new BadRequestException(`Unknown payment provider: ${provider}`);
    }

    return gateway.charge(request);
  }
}
```

NestJS injects every provider registered under `PaymentGateway`, so a new gateway is one new class and
one module entry. The `if` chain becomes a map.

```ts title="src/payments/payments.module.ts (excerpt)"
@Module({
  providers: [
    PaymentsService,
    { provide: PaymentGateway, useClass: StripeGateway },
    { provide: PaymentGateway, useClass: WalletGateway },
  ],
})
export class PaymentsModule {}
```

The multi-provider injection relies on the gateways being registered with the same token. In a real
module, use a dedicated token such as `PAYMENT_GATEWAYS` and an array provider to make the intent
explicit. [Chapter 10](../nestjs/providers.md) explains multi-provider registration.

Use a strategy when the caller should not know which algorithm runs. Do not use it for two branches that
will never grow; an `if` is clearer.

## Factory

A **factory** decides which implementation to create. The caller asks for a capability, not a class.

```ts title="src/notifications/notifier.ts"
export interface Notifier {
  send(to: string, message: string): Promise<void>;
}
```

```ts title="src/notifications/notifier.factory.ts"
@Injectable()
export class NotifierFactory {
  constructor(
    private readonly email: EmailNotifier,
    private readonly sms: SmsNotifier,
    private readonly push: PushNotifier,
  ) {}

  create(channel: 'email' | 'sms' | 'push'): Notifier {
    switch (channel) {
      case 'email':
        return this.email;
      case 'sms':
        return this.sms;
      case 'push':
        return this.push;
      default:
        throw new BadRequestException(`Unsupported channel: ${channel}`);
    }
  }
}
```

```ts title="src/notifications/notifications.service.ts (excerpt)"
await this.factory
  .create(user.preferredChannel)
  .send(user.address, 'Your order has shipped.');
```

The factory centralises the mapping. A new channel adds one case and one provider, and the caller does not
change.

A factory is different from a strategy: the strategy is chosen by the caller and called through a common
interface; the factory chooses the object. In small code the two often collapse into one map.

### Factory versus `new`

A factory earns its place when construction has a decision, a configuration lookup or a resource that
must be reused. It is unnecessary when the object has no dependencies and one implementation.

```ts title="src/notifications/simple.ts (fine without a factory)"
const notifier = new EmailNotifier(smtpClient);
```

## Adapter

An **adapter** translates your interface into a vendor's interface. The rest of the application depends on
your interface, not on the SDK.

```ts title="src/shipping/shipping.port.ts"
export interface ShippingProvider {
  quote(input: { postalCode: string; weightGrams: number }): Promise<number>;
  label(input: { orderId: number }): Promise<{ trackingCode: string }>;
}
```

```ts title="src/shipping/postnl.adapter.ts"
@Injectable()
export class PostNlAdapter implements ShippingProvider {
  constructor(private readonly client: PostNlClient) {}

  async quote(input: { postalCode: string; weightGrams: number }) {
    const response = await this.client.rates.calculate({
      zip: input.postalCode,
      weight: input.weightGrams / 1000,
    });

    return Math.round(response.amount * 100);
  }

  async label(input: { orderId: number }) {
    const response = await this.client.shipments.create({
      reference: `order-${input.orderId}`,
    });

    return { trackingCode: response.barcode };
  }
}
```

The adapter converts units, names and error shapes. When the vendor changes a field, only this class
changes.

```ts title="src/shipping/shipping.service.ts (excerpt)"
const priceCents = await this.provider.quote({
  postalCode: address.postalCode,
  weightGrams: parcel.weightGrams,
});
```

Keep adapters thin. Business rules such as free shipping over a threshold belong in a service or a domain
object, not in the adapter.

## Decorator

A **decorator** wraps an object and adds behaviour before or after the same method. In NestJS, interceptors
are the built-in form.

```ts title="src/common/cache.interceptor.ts"
@Injectable()
export class HttpCacheInterceptor implements NestInterceptor {
  constructor(
    private readonly cache: CacheService,
    private readonly reflector: Reflector,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const ttl = this.reflector.get<number>(CACHE_TTL, context.getHandler());
    const key = cacheKeyFor(context.switchToHttp().getRequest());

    if (ttl === undefined) {
      return next.handle();
    }

    const cached = await this.cache.get(key);
    if (cached) return of(cached);

    return next.handle().pipe(
      tap((value) => this.cache.set(key, value, ttl)),
    );
  }
}
```

```ts title="src/reports/reports.controller.ts (excerpt)"
@Get('summary')
@SetMetadata(CACHE_TTL, 60)
@UseInterceptors(HttpCacheInterceptor)
summary() {
  return this.reports.summary();
}
```

The controller does not know about Redis, keys or TTLs. The interceptor wraps the handler and returns a
cached observable when one exists.

The same idea works without NestJS:

```ts title="src/pricing/with-vat.ts"
export function withVat(price: Price): Price {
  return new Price(Math.round(price.cents * 1.21), price.currency);
}
```

That is a decorator in the general sense: a function that takes an object of the same shape and returns a
wrapped one. The NestJS `@Injectable()` above is an interceptor, which is a specific implementation of the
idea.

## Facade

A **facade** gives callers one method over several services. It reduces the knowledge a controller needs
and gives the use case one name.

```ts title="src/checkout/checkout.service.ts"
@Injectable()
export class CheckoutService {
  constructor(
    private readonly cart: CartService,
    private readonly inventory: InventoryService,
    private readonly payments: PaymentsService,
    private readonly orders: OrdersService,
  ) {}

  async placeOrder(input: { cartId: string; userId: number; paymentToken: string }) {
    const cart = await this.cart.load(input.cartId, input.userId);
    await this.inventory.reserve(cart.items);

    const total = cart.totalCents;
    const payment = await this.payments.charge('stripe', {
      amountCents: total,
      currency: cart.currency,
      token: input.paymentToken,
    });

    return this.orders.createFromCart(cart, payment.providerId);
  }
}
```

```ts title="src/checkout/checkout.controller.ts (excerpt)"
@Post()
place(@Body() body: PlaceOrderDto, @CurrentUser() user: AuthUser) {
  return this.checkout.placeOrder({
    cartId: body.cartId,
    userId: user.id,
    paymentToken: body.paymentToken,
  });
}
```

A facade is not a god service. It coordinates a use case and delegates the rules. If it starts holding
pricing logic and inventory rules, those belong in their own modules.

## Observer

The **observer** pattern lets a publisher announce something without knowing who listens. NestJS exposes
it through `EventEmitter2`.

```ts title="src/orders/orders.service.ts (excerpt)"
await this.orders.save(order);

this.events.emit('order.cancelled', {
  orderId: order.id,
  customerId: order.customerId,
});
```

```ts title="src/orders/order-cancelled.listener.ts"
@Injectable()
export class OrderCancelledListener {
  @OnEvent('order.cancelled', { async: true })
  async handle(event: { orderId: number; customerId: number }) {
    await this.mailer.sendCancellation(event.customerId, event.orderId);
  }
}
```

The order service no longer imports the mailer. Adding an audit listener or a stock release needs no change
to the publisher.

The trade-off is visibility. A method call is easy to follow; an event is not. [Chapter 32](../messaging/events.md) covers ordering,
error handling and the outbox pattern for events that must not be lost.

| Use a direct call when | Use an event when |
|---|---|
| The caller needs the result | The side effect is independent |
| Failure must stop the main flow | Failure can be retried separately |
| There is one known listener | Several teams or modules listen |
| The order is obvious | The order does not matter |

## Chain of responsibility

A **chain** passes a request through several handlers. NestJS builds one from guards, interceptors and
pipes.

```ts title="src/orders/orders.controller.ts (excerpt)"
@UseGuards(JwtAuthGuard, RolesGuard, OrderOwnerGuard)
@UseInterceptors(LoggingInterceptor)
@Get(':id')
findOne(@Param('id', ParseIntPipe) id: number) {
  return this.orders.findOne(id);
}
```

```mermaid
flowchart LR
    A[Request] --> B[JwtAuthGuard]
    B -->|401| X[Stop]
    B --> C[RolesGuard]
    C -->|403| X
    C --> D[OrderOwnerGuard]
    D -->|403| X
    D --> E[Handler]
```

Each guard answers one question and either stops the request or passes it on. The handler does not repeat
authentication or role checks.

Order matters. The authentication guard must run before a guard that reads `request.user`, or the later
guard sees `undefined`. [Chapter 11](../nestjs/lifecycle.md) covers the full lifecycle order.

## Command and mediator

A **command** is an object that describes an action. A **mediator** receives commands and routes each one
to a handler, so the caller does not know which class performs the work.

```ts title="src/orders/cancel-order.command.ts"
export class CancelOrderCommand {
  constructor(
    readonly orderId: number,
    readonly userId: number,
  ) {}
}
```

```ts title="src/orders/cancel-order.handler.ts"
@CommandHandler(CancelOrderCommand)
export class CancelOrderHandler implements ICommandHandler<CancelOrderCommand> {
  constructor(private readonly orders: OrdersService) {}

  execute(command: CancelOrderCommand) {
    return this.orders.cancel(command.orderId, { id: command.userId, role: 'user' });
  }
}
```

```ts title="src/orders/orders.controller.ts (excerpt)"
@Post(':id/cancel')
cancel(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
  return this.commandBus.execute(new CancelOrderCommand(id, user.id));
}
```

The controller depends on a command and a bus, not on a service method. That makes it easy to add
logging, validation or a queue in one place.

The cost is indirection: a reader must find the handler before seeing the logic. Use commands when the
action needs to be queued, audited, retried or handled by more than one entry point. A CRUD endpoint with
one caller does not need a bus.

## CQRS

**CQRS** separates the write model from the read model. Writes go through commands that enforce rules;
reads use a query handler that returns a shape built for the screen.

```ts title="src/reports/report.queries.ts"
export class GetReportSummaryQuery {
  constructor(readonly reportId: number) {}
}
```

```ts title="src/reports/get-report-summary.handler.ts"
@QueryHandler(GetReportSummaryQuery)
export class GetReportSummaryHandler implements IQueryHandler<GetReportSummaryQuery> {
  constructor(private readonly prisma: PrismaService) {}

  async execute(query: GetReportSummaryQuery) {
    return this.prisma.report.findUnique({
      where: { id: query.reportId },
      select: { id: true, title: true, status: true, publishedAt: true },
    });
  }
}
```

```ts title="src/reports/reports.controller.ts (excerpt)"
@Get(':id/summary')
summary(@Param('id', ParseIntPipe) id: number) {
  return this.queryBus.execute(new GetReportSummaryQuery(id));
}
```

The write side enforces invariants through an aggregate. The read side returns a projection and never
loads the full object. The two can use different models without sharing one overloaded class.

CQRS does not require two databases. Start with one database and separate handlers. A second read store
adds replication lag and a consistency problem, which is a much larger decision.

| CQRS level | What changes | When it is worth it |
|---|---|---|
| Handlers only | Commands and queries have names | The controller is getting crowded |
| Separate read model | A projection or a view | A screen needs a shape the domain cannot provide |
| Separate read database | Replication and sync | Read load or geography demands it |

## Saga

A **saga** coordinates a workflow that spans several services and cannot use one transaction. Each step
has a compensating action for the steps that already completed.

```mermaid
sequenceDiagram
    participant O as Order saga
    participant P as Payments
    participant I as Inventory
    participant S as Shipping
    O->>P: charge
    P-->>O: captured
    O->>I: reserve items
    I-->>O: reserved
    O->>S: create shipment
    S-->>O: failed
    O->>I: release items
    O->>P: refund
```

```ts title="src/checkout/checkout.saga.ts (excerpt)"
async placeOrder(command: PlaceOrderCommand) {
  const payment = await this.payments.charge(command.payment);
  let reservation: Reservation | undefined;

  try {
    reservation = await this.inventory.reserve(command.items);
    const shipment = await this.shipping.create(command.address);

    return this.orders.confirm(command.orderId, {
      paymentId: payment.providerId,
      shipmentId: shipment.id,
    });
  } catch (error) {
    if (reservation) await this.inventory.release(reservation.id);
    await this.payments.refund(payment.providerId);
    await this.orders.markFailed(command.orderId, error);
    throw error;
  }
}
```

The compensation must be idempotent. A retry after a timeout can call `refund` twice, and a refund that
runs twice is a customer complaint. Give every step an idempotency key and record which compensations ran.

A saga is not a transaction. It cannot make the intermediate state invisible. The order is briefly paid
but not reserved, and the UI must be able to show that state. [Chapter 46](advanced-architecture.md) covers the NestJS CQRS saga
building block and the outbox that makes the steps reliable.

## When a pattern hurts

| Symptom | What happened | Fix |
|---|---|---|
| A strategy for two fixed branches | Extra files, no new flexibility | Use an `if` |
| A factory that returns one class | Indirection without a decision | Call the constructor |
| An event for a synchronous read | The caller waits anyway, and errors are harder to trace | Call the method |
| A command for every CRUD route | Handlers duplicate the service | Keep the service |
| CQRS with two databases on day one | Lag and duplication for no load problem | Start with handlers |
| A saga for one service | A local transaction would do | Use a transaction |
| Patterns named in every comment | The code explains the pattern, not the problem | Name the business rule |

The question is always the same: which future change does this make cheaper, and is that change likely?
If the answer is vague, write the simple version.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Selecting a strategy by a string in ten places | One unknown provider crashes one route | Centralise the lookup |
| Adapter contains business rules | The rule disappears when the vendor changes | Keep the adapter thin |
| Decorator hides a required side effect | A caller does not know an email was sent | Document the wrapper, or make it explicit |
| Facade becomes a god service | Every change touches one huge class | Delegate rules to modules |
| Events for everything | The flow is impossible to follow | Use direct calls for synchronous steps |
| Command bus for one handler | Indirection with no benefit | Call the handler directly |
| Saga without idempotency | Retries refund twice | Idempotency keys and recorded steps |
| Copying a pattern from a blog | Code shaped for a problem you do not have | Start from the change you need |

## Practice

!!! example "Exercise 44.1: Replace an `if` chain"

    Write a `shippingCost(provider, weight)` function with three `if` branches. Rewrite it as a strategy
    map. Add a fourth provider and count how many files changed in each version.

!!! example "Exercise 44.2: Wrap a vendor"

    Take a direct SDK call inside a service and move it behind an interface. Make the service depend on
    the interface. Replace the SDK with a fake in a test and confirm the service test no longer needs the
    network.

!!! example "Exercise 44.3: Decide between a call and an event"

    List three side effects of cancelling an order: sending email, releasing stock, writing an audit row.
    Decide which should be a direct call and which should be an event. Explain what happens when each one
    fails.

!!! example "Exercise 44.4: Break a saga"

    In the checkout saga, make the shipment step throw after the payment is captured. Confirm that the
    refund and the stock release run. Then run the compensation twice and explain why it must be
    idempotent.

## Summary

- A pattern is a name for a solution to a recurring problem, not a badge.
- Strategy replaces a growing branch with interchangeable implementations.
- A factory decides which implementation to create; a strategy is chosen by the caller.
- An adapter keeps a vendor SDK at the edge and your interface in the centre.
- A decorator or interceptor adds behaviour around a method without editing it.
- A facade gives one entry point to a use case and delegates the rules.
- An observer decouples side effects; a direct call is clearer when the result is needed.
- A chain of responsibility is how NestJS guards and pipes process a request in order.
- Commands and CQRS add indirection; use them when the action needs queuing, auditing or a separate read
  shape.
- A saga coordinates steps across services and must compensate for failures idempotently.
- The best pattern is the simplest one that makes the next likely change cheaper.

## Related chapters

- Previous: [Architecture Basics](software-architecture.md)
- Next: [Domain-Driven Design](domain-driven-design.md)
- Guards and the request chain: [Guards](../nestjs/guards.md)
- Events: [Events](../messaging/events.md)
- CQRS and sagas in NestJS: [Advanced Architecture](advanced-architecture.md)
