# Architecture Basics

A small report endpoint starts as forty lines in a controller. Two years later it validates input, checks
a permission, calls three services, writes an audit row, sends an email and formats a PDF. Changing the
PDF library requires reading nine files, and nobody can test the permission rule without starting the
whole application.

Architecture is the set of decisions that are expensive to change later: where the business rules live,
which direction dependencies point, and what a module is allowed to know about its neighbours. This
chapter builds those decisions around one order feature.

## What you will learn

- What architecture is, and what it is not
- How separation of concerns turns a large method into named parts
- The dependency rule, and why it decides how testable the code is
- What coupling and cohesion mean in practice
- How to apply each SOLID principle without turning the codebase into interfaces
- How a layered design differs from a hexagonal design
- How ports and adapters let a provider change without touching business rules
- When a modular monolith is the right answer, and when a service boundary is
- How to record an architectural decision so it survives the next rewrite
- How to recognise over-engineering before it slows the team down

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Architecture** | The large decisions about structure that are costly to reverse. |
| **Concern** | One reason to change, such as pricing, persistence or email. |
| **Separation of concerns** | Keeping different responsibilities in different places. |
| **Layer** | A group of code with the same role, such as HTTP, application or domain. |
| **Dependency** | Code that one part needs from another. |
| **Dependency rule** | Inner business code must not depend on outer tools or frameworks. |
| **Coupling** | How much one part must know about another. |
| **Cohesion** | How closely the parts inside one module belong together. |
| **SOLID** | Five design principles about responsibilities, extension and dependencies. |
| **Port** | An interface that the business code defines for something it needs. |
| **Adapter** | Code that implements a port using a specific tool. |
| **Hexagonal architecture** | A design that puts the domain in the centre and tools at the edge. |
| **Modular monolith** | One deployable application split into modules with clear boundaries. |
| **ADR** | Architecture decision record: a short note explaining a choice and its trade-offs. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Structure | Concerns, layers, modules and boundaries |
| Dependencies | The dependency rule, inversion and injection |
| Principles | Coupling, cohesion and the five SOLID ideas |
| Styles | Layered, hexagonal, clean, modular monolith |
| Boundaries | Public module APIs and cross-module calls |
| Decisions | Trade-offs, ADRs, reversible choices |
| Failure | Over-abstraction, leaky layers, distributed monoliths |

## What architecture decides

Architecture is not the folder names and it is not the framework. It is the answers to a small number of
questions:

- Where does the business rule live?
- Who is allowed to call whom?
- What must change together?
- What can be replaced without touching the rule?
- Where does a request enter and leave?

```text
Question: where is the rule "an order can only be cancelled before it ships"?
Answer:   in the domain entity, not in the controller, the repository or the ORM.
```

Once that rule has one home, every caller gets the same behaviour and one test proves it. When the rule is
copied into a controller, a cron job and a queue consumer, three copies drift and one of them is wrong.

## Separate the concerns

A controller that does everything is easy to write and impossible to reuse.

```ts title="src/orders/orders.controller.ts (before)"
@Post(':id/cancel')
async cancel(@Param('id') id: string, @Req() request: Request) {
  const order = await this.prisma.order.findUnique({
    where: { id: Number(id) },
    include: { items: true },
  });

  if (!order) throw new NotFoundException();
  if (order.status === 'shipped') throw new ConflictException();
  if (order.customerId !== request.user.id) throw new ForbiddenException();

  await this.prisma.order.update({
    where: { id: order.id },
    data: { status: 'cancelled' },
  });

  await this.mailer.send(order.customerEmail, 'Order cancelled');
  return { ok: true };
}
```

The method parses input, queries the database, enforces three rules, writes and sends email. It cannot be
called from a queue consumer without copying it, and it cannot be tested without a database and a mail
server.

Split it by concern:

```ts title="src/orders/orders.controller.ts (after)"
@Post(':id/cancel')
@HttpCode(204)
cancel(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
  return this.orders.cancel(id, user);
}
```

```ts title="src/orders/orders.service.ts"
@Injectable()
export class OrdersService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly events: OrderEvents,
  ) {}

  async cancel(id: number, user: AuthUser) {
    const order = await this.orders.findById(id);

    if (!order) throw new NotFoundException('Order not found.');

    order.assertCanBeCancelledBy(user);

    await this.orders.save(order.cancel());
    await this.events.cancelled(order);

    return order;
  }
}
```

```ts title="src/orders/order.entity.ts"
export class Order {
  constructor(
    readonly id: number,
    readonly customerId: number,
    private status: OrderStatus,
  ) {}

  assertCanBeCancelledBy(user: { id: number; role: string }) {
    if (this.status === 'shipped') {
      throw new ConflictException('A shipped order cannot be cancelled.');
    }

    if (this.customerId !== user.id && user.role !== 'admin') {
      throw new ForbiddenException('This order belongs to another customer.');
    }
  }

  cancel(): Order {
    return new Order(this.id, this.customerId, 'cancelled');
  }
}
```

Now the controller parses HTTP, the service coordinates the use case, the entity enforces the rule and the
repository handles storage. Each part has one reason to change.

| Part | Knows about | Does not know about |
|---|---|---|
| Controller | HTTP, status codes, DTOs | SQL, email, business rules |
| Service | The use case and its order of steps | HTTP details, the database engine |
| Entity | The rule and its valid states | Prisma, Express, NestJS |
| Repository | The database and its queries | Controllers, HTTP |

### Cohesion and coupling

**Cohesion** is how strongly the parts inside one module belong together. A module named `OrdersModule`
that contains orders, invoices and email templates has low cohesion: three reasons to change.

**Coupling** is how much one module must know about another. A service that imports another module's
Prisma model is tightly coupled: a schema change breaks both.

| Smell | What it means | Fix |
|---|---|---|
| One module, many unrelated folders | Low cohesion | Split by business capability |
| Reaching into another module's tables | Tight coupling | Call its public service |
| A change touches five modules | Wrong boundary | Move the shared rule into one owner |
| A module exports everything | No boundary at all | Export only what callers need |

## Point dependencies inward

The **dependency rule** says source code dependencies point toward the business rules. The domain does not
import the framework, the ORM or the HTTP library.

```mermaid
flowchart LR
    A[Controllers, gateways, consumers] --> B[Application services]
    B --> C[Domain entities and rules]
    D[Prisma, HTTP clients, mail] --> B
    style C fill:#ea2845,color:#fff
```

The arrows on the left and right are adapters. They may depend on the centre. The centre must not depend
on them.

```ts title="src/orders/orders.repository.ts"
export const ORDERS_REPOSITORY = Symbol('ORDERS_REPOSITORY');

export interface OrdersRepository {
  findById(id: number): Promise<Order | null>;
  save(order: Order): Promise<void>;
}
```

```ts title="src/orders/prisma-orders.repository.ts"
@Injectable()
export class PrismaOrdersRepository implements OrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: number) {
    const row = await this.prisma.order.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async save(order: Order) {
    await this.prisma.order.update({
      where: { id: order.id },
      data: { status: order.status },
    });
  }
}
```

```ts title="src/orders/orders.module.ts (excerpt)"
@Module({
  providers: [
    OrdersService,
    { provide: ORDERS_REPOSITORY, useClass: PrismaOrdersRepository },
  ],
})
export class OrdersModule {}
```

The service depends on the interface, not on Prisma. The module chooses the implementation. A test can
provide an in-memory implementation, and a future move to another database changes one module file.

This is the same mechanism as [Chapter 10](../nestjs/providers.md), used for a structural reason rather than a testing trick.

### When the interface is worth it

An interface costs a file, a token and a mental lookup. Add one when at least one of these is true:

- The dependency is external and slow: a payment provider, an email service, an object store.
- The business rule must be tested without that dependency.
- Two implementations exist or are genuinely planned.
- The dependency is unstable or likely to be replaced.

Do not add an interface for every class. A repository that wraps one query and will never have a second
implementation is fine as a concrete class.

## SOLID without ceremony

SOLID is five principles, usually explained with abstractions. Here is each one with a concrete mistake
and a small fix.

### Single responsibility

A class should have one reason to change.

```ts title="src/reports/report.service.ts (bad)"
class ReportService {
  buildPdf() {}
  sendByEmail() {}
  saveToDisk() {}
}
```

Three reasons to change: PDF layout, email provider, storage location. Split them into `ReportBuilder`,
`ReportMailer` and `ReportStorage`, and let a use case call all three.

### Open for extension, closed for modification

Adding a payment method should not require editing a growing `if` chain.

```ts title="src/payments/payment.gateway.ts"
export interface PaymentGateway {
  charge(amountCents: number, token: string): Promise<PaymentResult>;
}
```

```ts title="src/payments/payments.service.ts"
@Injectable()
export class PaymentsService {
  constructor(private readonly gateways: Map<Provider, PaymentGateway>) {}

  charge(provider: Provider, amountCents: number, token: string) {
    return this.gateways.get(provider)!.charge(amountCents, token);
  }
}
```

A new provider registers another implementation. The service does not change. The `!` is acceptable only
because the provider list is validated at startup; otherwise return a clear error.

### Liskov substitution

A subtype must be usable anywhere its parent is expected. A class that throws for a method the parent
supports breaks every caller that trusts the parent.

```ts title="src/storage/storage.ts (bad)"
class ReadOnlyStorage extends Storage {
  save() {
    throw new Error('Not supported');
  }
}
```

If callers only know `Storage`, they expect `save` to work. Either make `save` part of a separate
`WritableStorage` interface, or do not use inheritance for a capability the subtype lacks.

### Interface segregation

Do not force a class to implement methods it does not use. A `UserRepository` with `find`, `save`,
`exportCsv` and `sendNewsletter` makes a read-only cache implement three methods it cannot support.

Split by caller: `UserReader` with `find`, `UserWriter` with `save`. Each implementation declares only the
capability it has.

### Dependency inversion

High-level policy should not depend on low-level detail. Both should depend on an abstraction.

```ts title="src/orders/orders.service.ts (bad)"
class OrdersService {
  private readonly mailer = new SmtpMailer();
}
```

The service creates a concrete SMTP client, so a test opens a connection and a provider change edits the
service. Inject the port instead:

```ts title="src/orders/orders.service.ts (good)"
class OrdersService {
  constructor(@Inject(MAILER) private readonly mailer: Mailer) {}
}
```

| Principle | One-line test |
|---|---|
| Single responsibility | Can you name one reason this class changes? |
| Open and closed | Does a new variant edit an existing `if` or add a class? |
| Liskov | Can every subtype replace the parent without surprises? |
| Interface segregation | Does any implementer leave a method empty? |
| Dependency inversion | Does policy import a tool, or a tool import policy? |

## Layered and hexagonal

A **layered** design groups code by technical role: controllers, services, repositories. It is simple and
familiar, and it works well for a CRUD application.

A **hexagonal** design groups code by the business capability and puts the domain at the centre. Tools
are adapters at the edge. It costs more files and pays off when the application has real rules, several
entry points or a dependency that will change.

| Concern | Layered | Hexagonal |
|---|---|---|
| First split | By technical role | By business capability |
| Business rules | Often inside services | In domain entities and value objects |
| Entry points | Controllers | Controllers, consumers, CLI, scheduled jobs |
| Database | A repository folder | An adapter implementing a port |
| Best for | CRUD, small teams | Complex rules, several entry points |
| Cost | Lower | More files and mapping |

```text
src/orders/
  domain/          order.entity.ts, money.ts, order-status.ts
  application/     cancel-order.service.ts, orders.repository.ts (port)
  infrastructure/  prisma-orders.repository.ts, order.controller.ts
```

The folder names are less important than the direction. A `domain` folder that imports `@nestjs/common`
is not a domain layer; it is a service layer with a new name. Keeping HTTP exceptions out of the entity
is the real test.

The example above uses `ConflictException` inside the entity for brevity. A strict hexagonal design would
throw a domain error and translate it in the adapter. Choose one style and apply it consistently; a
mixture is harder to follow than either.

## Modular monolith first

A **modular monolith** is one deployable application with clear internal boundaries. It is the default
choice for most teams, and it is not a failure to stay there.

| Approach | Strength | Cost |
|---|---|---|
| Modular monolith | One deploy, simple transactions, easy debugging | Boundaries are conventions, not network |
| Microservices | Independent scaling and deployment | Network failure, distributed data, more operations |
| Serverless functions | Scale to zero, small units | Cold starts, local limits, harder local setup |

A monolith becomes a problem when modules share tables, call each other's internals and deploy together
for unrelated reasons. Splitting it into services before fixing those boundaries produces a distributed
monolith: all the coupling, plus network failures.

### Make the boundary visible

Inside a module, keep the files that callers may use in one place. A common NestJS pattern is a `public`
folder or an explicit barrel file.

```ts title="src/orders/index.ts"
export { OrdersModule } from './orders.module';
export { OrdersService } from './orders.service';
export type { OrderSummary } from './order-summary';
```

```ts title="src/billing/billing.service.ts"
import { OrdersService } from '../orders';
```

Anything not exported from `../orders` is private to the module. A review rule that rejects deep imports
such as `../orders/infrastructure/prisma-orders.repository` keeps the boundary real.

```text
Allowed:   import { OrdersService } from '../orders';
Rejected:  import { PrismaOrdersRepository } from '../orders/infrastructure/...';
```

### Talk through a public API

Two modules should not share a database table. If billing needs order totals, it asks the orders module.

```ts title="src/orders/order-summary.ts"
export type OrderSummary = {
  id: number;
  totalCents: number;
  status: 'pending' | 'paid' | 'cancelled';
  customerId: number;
};
```

```ts title="src/billing/billing.service.ts (excerpt)"
const summary = await this.orders.summaryFor(orderId);

if (summary.status !== 'paid') {
  throw new ConflictException('Only a paid order can be invoiced.');
}
```

A shared type is cheaper than a shared table. The orders module can change its schema without breaking
billing, as long as the summary shape stays the same.

## Record the decision

An **architecture decision record** is a short file that explains one choice. It is written when the
decision is made, not after the rewrite.

```markdown title="docs/adr/0003-use-a-modular-monolith.md"
# 3. Use a modular monolith

## Context

Three teams deploy one API. Order volume is under 100 requests per second.
The main pain is slow deploys, not independent scaling.

## Decision

Keep one deployable application, split into modules with public APIs.
Extract a service only when a module needs independent scaling or a different runtime.

## Consequences

- One migration job and one deploy pipeline.
- Transactions across modules stay simple.
- Module boundaries are enforced by review, not by the network.
- A future split needs a data ownership plan.
```

The file records the context, the decision and the consequences. Six months later, a new engineer can see
why the team did not choose microservices, instead of reopening the same debate.

| Section | Answers |
|---|---|
| Context | What situation forced a choice? |
| Decision | What did we choose? |
| Consequences | What becomes easier, and what becomes harder? |
| Alternatives | What did we reject, and why? |

## Recognise over-engineering

Architecture becomes harmful when it adds work without removing risk.

| Symptom | What it looks like | Cheaper alternative |
|---|---|---|
| Interface for everything | One implementation, one caller, three files | Concrete class until a second caller appears |
| Layer for a layer's sake | Controller to facade to service to manager | Controller to service |
| Generic base class | `BaseEntity<T, K, V>` used once | Two small functions |
| Event for every call | A publish and subscribe for a synchronous read | A direct method call |
| Premature microservice | Network between two modules that deploy together | Module boundary |
| Abstraction for a vendor | A port with no alternative provider | Call the SDK in one adapter |

The useful question is: what change does this abstraction make cheaper? If the answer is "a change we
might make in two years", write it down and wait for the second caller.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Business rules in controllers | Cannot reuse or test them | Move them into a service or entity |
| Entity importing NestJS | The domain depends on the framework | Throw domain errors, map in the adapter |
| Repository returning ORM models | The database leaks into the domain | Map to domain objects |
| One module for every table | Low cohesion and chatty imports | Group by business capability |
| Shared database table between modules | A schema change breaks both | Publish a small public API |
| Interfaces with one implementation | More files, no benefit | Add the port when a second implementation exists |
| Microservices before boundaries | Distributed monolith | Fix module boundaries first |
| No recorded decisions | The same debate repeats | Write a short ADR |

## Practice

!!! example "Exercise 43.1: Split a fat method"

    Take a controller method that validates, queries, decides and sends email. Split it into a
    controller, a service and an entity method. Keep the HTTP status codes identical and add one test for
    the rule you moved.

!!! example "Exercise 43.2: Draw the dependencies"

    Draw every import between the folders of a project you know. Mark each arrow that points from the
    domain toward a framework or a database. Move one of them behind an interface.

!!! example "Exercise 43.3: Find the missing port"

    Pick an external service the project calls directly, such as email, payments or object storage.
    Write the interface the business code actually needs, then implement it with the current SDK. Note
    how many lines the service changed.

!!! example "Exercise 43.4: Write an ADR"

    Choose one decision in your project, such as the database, the module layout or the queue. Write a
    one-page record with context, decision, consequences and one rejected alternative.

## Summary

- Architecture is the set of structural decisions that are expensive to reverse.
- Separate concerns so each part has one reason to change.
- Point dependencies inward: business rules do not import frameworks, ORMs or HTTP libraries.
- High cohesion and low coupling make a module easy to change and test.
- Each SOLID principle has a concrete smell; apply it when the smell appears.
- A port is worth its file when a dependency is external, slow, replaceable or needs a fake.
- A hexagonal design puts the domain at the centre and tools at the edge.
- A modular monolith is the right default; split a service when a real force demands it.
- Make module boundaries visible through a small public API, not through deep imports.
- Record decisions in short ADRs so the trade-offs survive.
- Avoid abstraction that does not make a real change cheaper.

## Related chapters

- Previous: [Code Quality](../testing/code-quality.md)
- Next: [Design Patterns](design-patterns.md)
- Modules and exports: [Modules](../nestjs/modules.md)
- Dependency injection: [Providers and DI](../nestjs/providers.md)
- Domain modelling: [Domain-Driven Design](domain-driven-design.md)
- Monoliths and services: [Advanced Architecture](advanced-architecture.md)
