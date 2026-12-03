# Domain-Driven Design

The word "order" means three different things in one company. Sales means a list of items and a price.
Shipping means a parcel with a weight and an address. Finance means an invoice with a tax code. One
database table called `orders` tries to serve all three, and every team argues about which columns are
required.

Domain-driven design, or DDD, is a way of organising software around the business language and the rules
that protect it. It is not a folder structure. It is a set of habits: name things the way the business
names them, keep each model inside the context where it is true, and put the rules in one object that
cannot be left in an invalid state.

## What you will learn

- What a domain, a model and a ubiquitous language are
- Why one `Order` model cannot serve every department
- How bounded contexts draw the boundary between meanings
- What an entity, a value object and an aggregate are
- How an aggregate root protects its invariants
- How to raise a domain event from inside the model
- How a repository stores an aggregate without leaking the database
- How a domain service handles a rule that spans several objects
- How an anti-corruption layer protects your model from a vendor
- When full DDD is too much for the problem

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Domain** | The business area the software supports, such as sales or shipping. |
| **Model** | A simplified representation of the domain in code. |
| **Ubiquitous language** | The shared vocabulary used by developers and business experts. |
| **Bounded context** | A boundary inside which one model and one vocabulary are consistent. |
| **Entity** | An object with an identity that stays the same while its data changes. |
| **Value object** | An object defined by its values, with no identity of its own. |
| **Aggregate** | A cluster of objects that change together as one unit. |
| **Aggregate root** | The only object outside code may reference in an aggregate. |
| **Invariant** | A rule that must always be true for the model to be valid. |
| **Domain event** | A record that something meaningful happened in the domain. |
| **Repository** | An interface that loads and saves whole aggregates. |
| **Domain service** | A rule that involves several objects and does not belong to one. |
| **Anti-corruption layer** | A translation layer that stops an outside model from leaking in. |
| **Context map** | A diagram of how bounded contexts relate to each other. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Language | Ubiquitous language, naming, context |
| Building blocks | Entities, value objects, aggregates, events |
| Rules | Invariants, factories, domain services |
| Persistence | Repositories, mappers, aggregate boundaries |
| Integration | Context maps, anti-corruption layers, events |
| Scope | DDD-lite, CRUD, when not to model deeply |

## Start with the language

A **ubiquitous language** is the vocabulary the business uses, repeated in code, tests, tickets and
conversations. If the business says "a quote expires after 14 days", the code should contain
`Quote.expiresAt`, not `Quote.validUntilDate`.

| Business phrase | Code name |
|---|---|
| "The parcel is dispatched" | `Shipment.dispatch()` |
| "A quote expires" | `Quote.isExpired(now)` |
| "The customer is charged" | `Payment.capture()` |
| "The order is settled" | `Order.settle()` |

When the names match, a conversation about a bug is short. When they do not, every meeting includes a
translation step and every new developer learns two vocabularies.

### One word, several meanings

The same word can mean different things in different parts of the business. That is normal, and forcing
one shared model is what creates the giant table with nullable columns.

| Context | "Order" means | Important fields |
|---|---|---|
| Sales | A customer's intent to buy | items, price, discount |
| Shipping | A parcel to deliver | weight, address, carrier |
| Finance | A receivable | tax, invoice number, payment terms |

In the sales context, changing an item changes the order. In the shipping context, the item list is
irrelevant once the parcel is packed. In finance, the order is a snapshot and must not change after
invoicing.

A **bounded context** is the boundary inside which one meaning is consistent. Each context gets its own
model, its own vocabulary and, often, its own storage.

```mermaid
flowchart LR
    S[Sales context<br/>Order with items and price] -->|OrderPlaced| F[Finance context<br/>Invoice with tax]
    S -->|OrderPacked| H[Shipping context<br/>Parcel with weight]
    H -->|ShipmentDelivered| S
```

The arrows are integration points, not shared tables. Sales publishes an event with the data Finance
needs. Finance builds its own model from that event.

| Relationship | Meaning | Example |
|---|---|---|
| Partnership | Two contexts change together by agreement | Sales and pricing |
| Customer and supplier | One context depends on another's published contract | Shipping consumes Sales events |
| Conformist | One context accepts another's model as it is | A small team uses the ERP's codes |
| Anti-corruption layer | A translation layer protects the model | Your model against a vendor API |
| Separate ways | No integration | Internal tools |

## Entities and value objects

An **entity** has identity. Two customers with the same name are different customers because their ids
differ. A **value object** has no identity: two `Money(1000, 'EUR')` values are equal because their values
are equal.

```ts title="src/sales/domain/money.ts"
export class Money {
  private constructor(
    readonly cents: number,
    readonly currency: 'EUR' | 'USD',
  ) {}

  static of(cents: number, currency: 'EUR' | 'USD') {
    if (!Number.isInteger(cents)) {
      throw new Error('Money must be an integer number of cents.');
    }

    if (cents < 0) {
      throw new Error('Money cannot be negative.');
    }

    return new Money(cents, currency);
  }

  add(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.cents + other.cents, this.currency);
  }

  multiply(factor: number): Money {
    return new Money(Math.round(this.cents * factor), this.currency);
  }

  equals(other: Money): boolean {
    return this.cents === other.cents && this.currency === other.currency;
  }

  private assertSameCurrency(other: Money) {
    if (this.currency !== other.currency) {
      throw new Error('Cannot combine different currencies.');
    }
  }
}
```

`Money` stores integer cents, so it never suffers from floating-point rounding. The constructor is private,
so every instance comes through `of`, which validates the value. `add` refuses to mix currencies.

```ts title="src/sales/domain/money.spec.ts"
it('adds two amounts in the same currency', () => {
  expect(Money.of(1050, 'EUR').add(Money.of(250, 'EUR')).cents).toBe(1300);
});

it('refuses to add different currencies', () => {
  expect(() => Money.of(100, 'EUR').add(Money.of(100, 'USD')))
    .toThrow('Cannot combine different currencies.');
});
```

A value object is where validation belongs. A `string` price can be `"-5"` or `"abc"`; a `Money` cannot.

| Use a value object for | Use a primitive for |
|---|---|
| Money, email, phone, address | A local loop counter |
| An id with a format | A boolean flag |
| A quantity with a unit | A value with no rules |
| A date range | A timestamp in an internal query |

Do not wrap every string. A value object earns its place when it has a rule, a format or a behaviour.

## Aggregates

An **aggregate** is a cluster of objects that must change together. The **aggregate root** is the only
object that outside code may hold. It protects the **invariants**: the rules that must remain true after
every operation.

```ts title="src/sales/domain/order.ts"
export type OrderStatus = 'draft' | 'placed' | 'cancelled';

export class Order {
  private readonly events: DomainEvent[] = [];

  private constructor(
    readonly id: OrderId,
    readonly customerId: CustomerId,
    private readonly items: OrderItem[],
    private status: OrderStatus,
  ) {}

  static draft(id: OrderId, customerId: CustomerId): Order {
    return new Order(id, customerId, [], 'draft');
  }

  addItem(productId: ProductId, price: Money, quantity: number) {
    if (this.status !== 'draft') {
      throw new Error('Items can only be added to a draft order.');
    }

    if (quantity < 1 || quantity > 20) {
      throw new Error('Quantity must be between 1 and 20.');
    }

    if (this.items.length >= 10) {
      throw new Error('An order cannot contain more than 10 different items.');
    }

    this.items.push({ productId, price, quantity });
  }

  place(): void {
    if (this.items.length === 0) {
      throw new Error('An empty order cannot be placed.');
    }

    this.status = 'placed';
    this.events.push(new OrderPlaced(this.id, this.total()));
  }

  cancel(reason: string): void {
    if (this.status === 'cancelled') {
      throw new Error('The order is already cancelled.');
    }

    this.status = 'cancelled';
    this.events.push(new OrderCancelled(this.id, reason));
  }

  total(): Money {
    return this.items.reduce(
      (sum, item) => sum.add(item.price.multiply(item.quantity)),
      Money.of(0, 'EUR'),
    );
  }

  pullEvents(): DomainEvent[] {
    return this.events.splice(0, this.events.length);
  }
}
```

The class owns every rule: status transitions, quantity limits, item count and the requirement that an
order has at least one item before it is placed. No caller can set `status` directly, because the field is
private and the only methods that change it also enforce the rules.

```ts title="src/sales/domain/order.spec.ts"
it('refuses to place an empty order', () => {
  const order = Order.draft(new OrderId('o-1'), new CustomerId('c-1'));

  expect(() => order.place()).toThrow('An empty order cannot be placed.');
});

it('records an event when cancelled', () => {
  const order = Order.draft(new OrderId('o-2'), new CustomerId('c-1'));
  order.addItem(new ProductId('p-1'), Money.of(500, 'EUR'), 2);

  order.cancel('customer request');

  expect(order.pullEvents()).toEqual([
    new OrderCancelled(new OrderId('o-2'), 'customer request'),
  ]);
});
```

The tests exercise the domain without NestJS, a database or HTTP. That is the main benefit of keeping
rules inside the model: they become fast to test and impossible to bypass through a second code path.

### Draw the aggregate boundary

An aggregate is a consistency boundary, not a graph of everything related. Keep it small.

| Inside the aggregate | Outside the aggregate |
|---|---|
| Data that must change in one transaction | Data that can change later |
| A rule that needs both objects | A report or a read model |
| A child that has no meaning alone | An independent entity such as `Customer` |

`OrderItem` belongs inside `Order`: an item without an order has no meaning, and the total needs all
items. `Customer` does not: a customer exists before and after any order, and loading it with every order
would make the aggregate huge.

Refer to another aggregate by id, not by object reference.

```ts title="src/sales/domain/order-item.ts"
export type OrderItem = {
  productId: ProductId;
  price: Money;
  quantity: number;
};
```

The item holds a `ProductId`, not a `Product`. Changing a product's description must not require loading
every order that contains it.

## Domain events

A **domain event** records something meaningful that happened. The aggregate raises it inside the method
that changes state, and the application publishes it after the transaction commits.

```ts title="src/sales/domain/order-events.ts"
export class OrderPlaced {
  constructor(
    readonly orderId: OrderId,
    readonly total: Money,
  ) {}
}

export class OrderCancelled {
  constructor(
    readonly orderId: OrderId,
    readonly reason: string,
  ) {}
}
```

```ts title="src/sales/place-order.service.ts"
@Injectable()
export class PlaceOrderService {
  constructor(
    @Inject(ORDERS) private readonly orders: OrdersRepository,
    private readonly events: EventPublisher,
  ) {}

  async place(orderId: OrderId) {
    const order = await this.orders.findById(orderId);

    if (!order) throw new NotFoundException('Order not found.');

    order.place();
    await this.orders.save(order);

    for (const event of order.pullEvents()) {
      await this.events.publish(event);
    }
  }
}
```

Publish after `save`. An event published before the commit announces a change that may roll back, and a
listener that reacts to it creates a row for an order that does not exist.

`pullEvents()` clears the list, so a retry of the same in-memory object does not publish twice. A process
restart between save and publish still loses the event, which is why [Chapter 32](../messaging/events.md)'s outbox pattern writes
the event in the same transaction as the order.

## Repositories

A **repository** gives the application a collection-like interface for whole aggregates. It hides the
database and returns domain objects, not rows.

```ts title="src/sales/domain/orders.repository.ts"
export const ORDERS = Symbol('ORDERS');

export interface OrdersRepository {
  findById(id: OrderId): Promise<Order | null>;
  save(order: Order): Promise<void>;
}
```

```ts title="src/sales/infrastructure/prisma-orders.repository.ts"
@Injectable()
export class PrismaOrdersRepository implements OrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: OrderId) {
    const row = await this.prisma.order.findUnique({
      where: { id: id.value },
      include: { items: true },
    });

    return row ? toDomain(row) : null;
  }

  async save(order: Order) {
    await this.prisma.$transaction([
      this.prisma.order.upsert({
        where: { id: order.id.value },
        create: toRow(order),
        update: toRow(order),
      }),
      this.prisma.orderItem.deleteMany({ where: { orderId: order.id.value } }),
      this.prisma.orderItem.createMany({ data: toItemRows(order) }),
    ]);
  }
}
```

The repository maps between the database row and the aggregate. The mapping code is boring and valuable:
it is the only place that knows the column names.

```ts title="src/sales/infrastructure/order.mapper.ts"
export function toDomain(row: OrderRow & { items: OrderItemRow[] }): Order {
  return Order.restore({
    id: new OrderId(row.id),
    customerId: new CustomerId(row.customerId),
    status: row.status as OrderStatus,
    items: row.items.map((item) => ({
      productId: new ProductId(item.productId),
      price: Money.of(item.priceCents, 'EUR'),
      quantity: item.quantity,
    })),
  });
}
```

`Order.restore` is a second factory that skips the "new aggregate" rules but still validates the loaded
state. It exists because a database row is already a fact; the constructor rules apply to new operations,
not to reading history.

| Repository method | Returns |
|---|---|
| `findById` | A whole aggregate, or `null` |
| `save` | Nothing; the aggregate is persisted |
| `nextId` | A new identity, when the database does not generate it |
| `findByCustomer` | Aggregates matching a query, not rows |

Do not add a repository method for every column. A query that returns a report belongs in a query service
or a read model, not in the aggregate's repository.

## Domain services

A **domain service** holds a rule that involves several objects and does not naturally belong to one of
them. It is still domain code: no HTTP, no database.

```ts title="src/sales/domain/pricing.service.ts"
export class PricingService {
  constructor(private readonly discounts: DiscountPolicy) {}

  price(items: OrderItem[], customer: Customer): Money {
    const subtotal = items.reduce(
      (sum, item) => sum.add(item.price.multiply(item.quantity)),
      Money.of(0, 'EUR'),
    );

    return this.discounts.apply(subtotal, customer.tier);
  }
}
```

```ts title="src/sales/domain/discount-policy.ts"
export interface DiscountPolicy {
  apply(subtotal: Money, tier: CustomerTier): Money;
}
```

The rule spans items and a customer, so it does not belong to `Order` or `Customer`. Putting it in a
service keeps both entities focused and lets the policy change without editing either.

A domain service is not an application service. The application service loads the aggregate, calls the
domain service and saves the result. The domain service never touches Prisma or HTTP.

## Protect the model from outside

An **anti-corruption layer** translates an outside model into yours. It is the adapter pattern applied to
a whole context, and it stops vendor names from spreading through the codebase.

```ts title="src/shipping/infrastructure/carrier.acl.ts"
export class CarrierAcl {
  constructor(private readonly client: CarrierClient) {}

  async quote(parcel: Parcel): Promise<Money> {
    const response = await this.client.rates({
      weight_kg: parcel.weightGrams / 1000,
      country: parcel.address.countryCode,
    });

    return Money.of(Math.round(response.price * 100), 'EUR');
  }
}
```

Without the ACL, every service would use `weight_kg`, `country` and `response.price`. When the carrier
changes its API, the translation breaks in every file. With the ACL, it breaks in one.

| Without an ACL | With an ACL |
|---|---|
| Vendor field names in services | Vendor names only in the adapter |
| Vendor errors reach the domain | Errors become domain errors |
| Every caller re-implements unit conversion | Conversion happens once |

## DDD has a cost

Full DDD pays off when the domain is complex, the rules change often and several teams share the
vocabulary. It is expensive when the application is mostly CRUD.

| Situation | Sensible approach |
|---|---|
| A form over three tables, few rules | Active Record or a thin service |
| Rules that must never be bypassed | Entities and aggregates |
| Several teams with different meanings | Bounded contexts |
| A reporting dashboard | Read model and SQL |
| A prototype | Skip the ceremony, keep the names |

**DDD-lite** is a common middle ground: use the vocabulary, value objects for important concepts and
aggregates for the two or three areas with real rules. Leave the rest as simple services.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| One model for the whole company | Nullable columns and constant arguments | Split into bounded contexts |
| Anemic model with public setters | Rules live in services and are skipped | Put rules in the aggregate |
| A huge aggregate | Every change loads the whole graph | Keep the boundary small |
| Entity methods that call the database | The domain depends on infrastructure | Load first, decide, save |
| Events published before commit | A listener reacts to a rolled-back change | Publish after save, or use an outbox |
| Repository returning ORM rows | Database details leak into the domain | Map to domain objects |
| Public setters on `status` | Invalid transitions become possible | Expose named methods |
| Vendor fields in the domain | A provider change touches everything | Anti-corruption layer |
| DDD for a CRUD form | Extra files and no benefit | Use the simple model |

## Practice

!!! example "Exercise 45.1: Build a value object"

    Write `EmailAddress` with a private constructor and a static `of` that rejects values without `@`.
    Add `equals`. Use it in a `Customer` entity and write two tests: one valid, one invalid.

!!! example "Exercise 45.2: Protect an invariant"

    Add a rule that an order cannot contain more than 10 items. Put it inside `Order.addItem`, not in the
    controller. Write a test that fails when the rule is removed.

!!! example "Exercise 45.3: Split a context"

    Write the fields Sales needs for an order and the fields Shipping needs. Put them in two separate
    classes. Decide which event carries the data from one to the other and which fields it must not
    include.

!!! example "Exercise 45.4: Translate a vendor"

    Take a direct call to an external API and wrap it in an anti-corruption layer. Rename every vendor
    field to a domain name. Count how many files outside the adapter still mention the vendor.

## Summary

- DDD organises code around the business language and the rules that protect it.
- A bounded context is the boundary where one model and one vocabulary are consistent.
- An entity has identity; a value object is defined by its values.
- An aggregate is a consistency boundary, and its root is the only entry point.
- Invariants belong inside the aggregate, not in controllers or services.
- Domain events record what happened; publish them after the commit.
- A repository loads and saves whole aggregates and hides the database.
- A domain service holds a rule that spans several objects.
- An anti-corruption layer stops an outside model from leaking into yours.
- Full DDD is for complex domains; a CRUD form does not need it.

## Related chapters

- Previous: [Design Patterns](design-patterns.md)
- Next: [Advanced Architecture](advanced-architecture.md)
- Architecture and dependency direction: [Architecture Basics](software-architecture.md)
- Events and the outbox: [Events](../messaging/events.md)
- Repositories in Prisma: [Prisma](../databases/prisma.md)
