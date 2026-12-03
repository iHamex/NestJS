# Advanced TypeScript

A function takes a `number` called `orderId`. A caller passes a `customerId`. Both are numbers, so the
compiler is silent, the query returns nothing, and the bug reaches production. Elsewhere, an event payload
is typed `any`, so a renamed field breaks a consumer at runtime and no test catches it.

TypeScript can prevent both, without a validation library and without runtime cost. This chapter covers
the type features that matter on a server: ids that cannot be mixed, event maps that stay in sync, result
types that force error handling, and types inferred from the schema you already have.

## What you will learn

- How to make an id a distinct type that cannot be mixed with another
- How `satisfies` checks a value without widening its type
- How `as const` replaces an enum for status values
- How generic repositories keep their types end to end
- How a typed event map keeps publishers and consumers in sync
- How to infer types from Zod and Prisma instead of writing them twice
- How a result union forces the caller to handle failure
- How conditional and mapped types derive API shapes
- How template literal types type routes and event names
- How module augmentation adds fields to `Request`
- How to avoid `any` without making the code unreadable
- How to keep type checking fast

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Branded type** | A type that looks like a primitive but is distinct to the compiler. |
| **Type predicate** | A function that narrows a value with `value is T`. |
| **Assertion function** | A function that throws or proves a condition to the compiler. |
| **Discriminated union** | A union of objects with a shared literal field to tell them apart. |
| **Mapped type** | A type built by transforming each property of another type. |
| **Conditional type** | A type chosen by a condition, often with `infer`. |
| **Template literal type** | A string type built from a pattern. |
| **Declaration merging** | Adding members to an existing interface. |
| **Module augmentation** | Extending a module's types from your own file. |
| **Type narrowing** | Using checks to make the compiler know a more specific type. |
| **Type-only import** | An import erased at runtime. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Identity | Branded ids, opaque values |
| Values | `satisfies`, `as const`, literal types |
| Generics | Repositories, pagination, typed maps |
| Derivation | Zod, Prisma, mapped and conditional types |
| Contracts | Event maps, template literals, result unions |
| Integration | Module augmentation, Express request |
| Safety | Narrowing, exhaustive checks, `unknown` |
| Speed | Type complexity and compiler diagnostics |

## Make ids distinct

Two numbers that mean different things are interchangeable in TypeScript. A **branded type** makes them
distinct with no runtime wrapper.

```ts title="src/shared/types/brand.ts"
declare const brand: unique symbol;

export type Brand<T, B extends string> = T & {
  readonly [brand]: B;
};

export type OrderId = Brand<number, 'OrderId'>;
export type CustomerId = Brand<number, 'CustomerId'>;
```

```ts title="src/shared/types/brand.ts (constructors)"
export function orderId(value: number): OrderId {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error('Order id must be a positive integer.');
  }

  return value as OrderId;
}

export function customerId(value: number): CustomerId {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error('Customer id must be a positive integer.');
  }

  return value as CustomerId;
}
```

```ts title="src/orders/orders.service.ts (excerpt)"
async findCustomerOrder(orderIdValue: OrderId, customerIdValue: CustomerId) {
  return this.orders.find({
    id: orderIdValue,
    customerId: customerIdValue,
  });
}
```

```ts title="src/orders/orders.service.ts (rejected by the compiler)"
// Argument of type 'OrderId' is not assignable to parameter of type 'CustomerId'.
await this.orders.find({ id: someOrderId, customerId: someOrderId });
```

The brand exists only in the type system. At runtime an `OrderId` is still a number, so JSON and SQL see no
difference. The constructor is the only place that validates the shape.

| Approach | Cost | Safety |
|---|---|---|
| Plain `number` | None | None |
| `{ value: number }` class | An allocation and a mapping | Strong |
| Branded number | None at runtime | Strong compile-time |
| `string` uuid | None | Prevents some mistakes, not all |

Use a branded type for ids that cross layers, and a value object when the id also has behaviour. [Chapter 45](../architecture/domain-driven-design.md)
uses value objects for `Money` and other concepts with rules.

### Type predicates and assertions

A **type predicate** tells the compiler that a function checked a value. The check must actually be
correct; the compiler trusts the signature.

```ts title="src/common/guards.ts"
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function assertDefined<T>(
  value: T | null | undefined,
  message: string,
): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message);
  }
}
```

```ts title="src/orders/orders.service.ts (excerpt)"
const payload: unknown = JSON.parse(raw);

assertDefined(payload, 'Message payload is missing.');

if (!isRecord(payload) || typeof payload.orderId !== 'number') {
  throw new BadRequestException('Invalid order payload.');
}
```

After `assertDefined`, the compiler treats `payload` as non-null. After the `isRecord` check and the
property check, it knows the shape used in that block.

Do not write `value is Order` with a shallow check. A predicate that claims more than it verifies is a
runtime bug with a compile-time disguise. For real input, parse with Zod or `class-validator`, then use the
inferred type.

## Check values without widening

A **literal type** is a specific value, such as `'admin'` rather than `string`. `satisfies` checks a value
against a type while preserving the narrowest type of the value.

```ts title="src/config/app.config.ts"
type AppConfig = {
  port: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  features: Record<string, boolean>;
};

export const config = {
  port: 3000,
  logLevel: 'info',
  features: { checkoutV2: false },
} satisfies AppConfig;
```

```ts title="src/config/app.config.ts (without satisfies)"
const config: AppConfig = {
  port: 3000,
  logLevel: 'info',
  features: { checkoutV2: false },
};

config.logLevel; // 'debug' | 'info' | 'warn' | 'error', not 'info'
```

With `satisfies`, `config.logLevel` is the literal `'info'`, and a typo such as `'infoo'` is still an
error. The annotation widens the type and loses the literal.

### `as const` instead of an enum

```ts title="src/orders/order-status.ts"
export const OrderStatus = {
  Draft: 'draft',
  Placed: 'placed',
  Shipped: 'shipped',
  Cancelled: 'cancelled',
} as const;

export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];
// 'draft' | 'placed' | 'shipped' | 'cancelled'
```

```ts title="src/orders/order-status.ts (helpers)"
const transitions: Record<OrderStatus, readonly OrderStatus[]> = {
  draft: ['placed', 'cancelled'],
  placed: ['shipped', 'cancelled'],
  shipped: [],
  cancelled: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus) {
  return transitions[from].includes(to);
}
```

The object is a runtime value, the union is a type, and the `Record` forces every status to have an entry.
Adding a status without updating `transitions` is a compile error.

| Pattern | Runtime value | Exhaustive check | Tree-shaking |
|---|---|---|---|
| `enum` | Yes | With a switch | Sometimes awkward |
| `as const` object | Yes | With a `Record` or a switch | Good |
| String union only | No | Yes | Best |

Use an `enum` if the team prefers it and the project already does; use `as const` when you want a plain
object that serialises naturally.

### Exhaustive checks

A switch over a union should fail to compile when a new member appears.

```ts title="src/orders/order-status.ts (excerpt)"
export function statusLabel(status: OrderStatus): string {
  switch (status) {
    case 'draft':
      return 'Draft';
    case 'placed':
      return 'Placed';
    case 'shipped':
      return 'Shipped';
    case 'cancelled':
      return 'Cancelled';
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}
```

The `never` assignment is the check. If a new status is added, `status` is no longer `never` in the default
branch and the file stops compiling.

```ts title="src/orders/order-status.ts (helper form)"
export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
}
```

Use `assertNever` in the default branch when a function must return a value, and let the compiler catch the
missing case before runtime.

## Type a generic repository

A generic interface keeps the entity type through the layers without repeating it in every method.

```ts title="src/shared/repository.ts"
export interface Repository<T, Id> {
  findById(id: Id): Promise<T | null>;
  save(entity: T): Promise<void>;
  delete(id: Id): Promise<void>;
}
```

```ts title="src/orders/orders.repository.ts"
export interface OrdersRepository extends Repository<Order, OrderId> {
  findByCustomer(customerId: CustomerId): Promise<Order[]>;
}
```

```ts title="src/orders/prisma-orders.repository.ts (excerpt)"
@Injectable()
export class PrismaOrdersRepository implements OrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: OrderId): Promise<Order | null> {
    const row = await this.prisma.order.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async save(entity: Order): Promise<void> {
    await this.prisma.order.upsert({
      where: { id: entity.id },
      create: toRow(entity),
      update: toRow(entity),
    });
  }

  async delete(id: OrderId): Promise<void> {
    await this.prisma.order.delete({ where: { id } });
  }

  async findByCustomer(customerId: CustomerId): Promise<Order[]> {
    const rows = await this.prisma.order.findMany({ where: { customerId } });
    return rows.map(toDomain);
  }
}
```

The class must implement every method with the exact signature. A changed `findById` return type is a
compile error at the class, not at a distant caller.

Beware of a generic that is too abstract:

```ts title="src/shared/repository.ts (too abstract)"
export interface Repository<T extends { id: unknown }> {
  findById(id: T['id']): Promise<T | null>;
}
```

This works for simple CRUD and breaks as soon as an entity has a composite key or a different id type per
operation. Prefer a concrete interface per aggregate; the duplication is small and the errors are local.

### Keep the element type through pagination

A pagination helper is a good generic because the shape is the same for every entity, while the element type
changes. `T` is a **type parameter**: a placeholder the caller fills in.

```ts title="src/shared/pagination.ts"
export type Paginated<T> = {
  items: T[];
  nextCursor: number | null;
};

export type PageQuery = { cursor?: number; limit: number };

export async function paginate<T extends { id: number }>(
  load: (query: PageQuery) => Promise<T[]>,
  query: PageQuery,
): Promise<Paginated<T>> {
  const rows = await load({ ...query, limit: query.limit + 1 });
  const hasMore = rows.length > query.limit;
  const items = hasMore ? rows.slice(0, query.limit) : rows;
  const last = items[items.length - 1];

  return {
    items,
    nextCursor: hasMore && last ? last.id : null,
  };
}
```

```ts title="src/orders/orders.controller.ts (excerpt)"
const page = await paginate(
  (query) => this.orders.findPage(query),
  { cursor: query.cursor, limit: 20 },
);
// page is Paginated<Order>, inferred from findPage
```

`T extends { id: number }` is a **constraint**: the helper may read `id` because every `T` has one. The
caller does not pass `<Order>`; TypeScript infers it from the `load` function. If a future entity uses a
string id, the constraint makes that visible here instead of failing silently.

## Type the event map

An **event map** connects each event name to its payload. One type then drives the publisher and every
consumer.

```ts title="src/events/events.ts"
export type EventMap = {
  'order.placed': { orderId: number; totalCents: number; customerId: number };
  'order.cancelled': { orderId: number; reason: string };
  'payment.captured': { orderId: number; providerId: string };
};

export type EventName = keyof EventMap;
export type EventPayload<K extends EventName> = EventMap[K];
```

```ts title="src/events/event-bus.ts"
@Injectable()
export class TypedEventBus {
  constructor(private readonly emitter: EventEmitter2) {}

  publish<K extends EventName>(name: K, payload: EventPayload<K>): void {
    this.emitter.emit(name, payload);
  }
}
```

```ts title="src/orders/orders.service.ts (excerpt)"
this.events.publish('order.placed', {
  orderId: order.id,
  totalCents: order.total().cents,
  customerId: order.customerId,
});
```

A wrong payload is a compile error at the publish site. A renamed event is an error at every producer.

Subscribers are harder because a decorator cannot infer the payload type from a string.

```ts title="src/orders/order-placed.listener.ts"
@Injectable()
export class OrderPlacedListener {
  @OnEvent('order.placed')
  async handle(payload: EventPayload<'order.placed'>) {
    await this.mailer.sendReceipt(payload.customerId, payload.orderId);
  }
}
```

The annotation is still manual, but it comes from the same map. A change to `order.placed` updates every
listener that references `EventPayload<'order.placed'>`.

For a queue, add the message envelope to the map:

```ts title="src/events/events.ts (excerpt)"
export type Envelope<K extends EventName> = {
  id: string;
  name: K;
  occurredAt: string;
  payload: EventPayload<K>;
};
```

The consumer deduplicates on `id`, which is the same rule as [Chapter 51](distributed-systems.md).

## Infer from the schema

Writing a type and a validator separately guarantees they drift. Infer one from the other.

**Zod** is a schema library that validates a value at runtime and gives you its TypeScript type for free. A
`class-validator` DTO validates a class; a Zod schema validates any object and can be composed, which is why
it appears in code that also reads configuration or parses a webhook.

```bash
npm install zod
```

```text
added 1 package, and audited 413 packages in 1s
```

```ts title="src/orders/order.schema.ts"
import { z } from 'zod';

export const createOrderSchema = z.object({
  customerId: z.coerce.number().int().positive(),
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().min(1).max(20),
      }),
    )
    .min(1),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
```

```ts title="src/orders/orders.controller.ts (excerpt)"
@Post()
create(@Body() body: unknown) {
  const parsed = createOrderSchema.safeParse(body);

  if (!parsed.success) {
    throw new BadRequestException(parsed.error.issues);
  }

  return this.orders.create(parsed.data);
}
```

`z.infer` produces the type from the schema, including the coercion. There is no second definition to
update when a field changes. `safeParse` returns a result object instead of throwing, so the handler decides
the status code. `parse` would throw a `ZodError`, which becomes a `500` unless a filter maps it. Returning
the issues to the client is safe; returning a stack trace is not.

`z.coerce.number()` converts `"42"` to `42` before checking it. A query string and a JSON body arrive as
different types, and coercion is how one schema accepts both.

A NestJS `ValidationPipe` normally handles DTO classes. For a Zod schema, parse in the handler or write a
small pipe that calls `schema.parse`. [Chapter 12](../nestjs/validation.md) covers the `class-validator` path.

### Infer from Prisma

Prisma generates types from the schema. Use them instead of hand-writing row shapes.

```ts title="src/orders/order.queries.ts"
import { Prisma } from '@prisma/client';

export type OrderWithItems = Prisma.OrderGetPayload<{
  include: { items: true };
}>;

export const orderWithItems = {
  include: { items: true },
} satisfies Prisma.OrderInclude;
```

```ts title="src/orders/orders.service.ts (excerpt)"
async findWithItems(id: number): Promise<OrderWithItems | null> {
  return this.prisma.order.findUnique({
    where: { id },
    ...orderWithItems,
  });
}
```

`OrderGetPayload` computes the result type from the `include`. `satisfies Prisma.OrderInclude` checks the
argument without widening it, so the spread keeps the exact shape.

If a column is removed from `schema.prisma`, the generated type changes and every use fails to compile.
That is the point.

| Source of truth | Type comes from |
|---|---|
| Zod schema | `z.infer<typeof schema>` |
| Prisma model | Generated model types and `*GetPayload` |
| OpenAPI document | A generator such as `openapi-typescript` |
| GraphQL schema | A code generator |
| Database table | A query builder's generated types |

Do not maintain a third copy by hand.

## Force error handling with a result type

Exceptions are invisible in a function signature. A **result union** makes failure part of the return type.

```ts title="src/shared/result.ts"
export type Result<T, E> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}
```

```ts title="src/payments/capture.ts"
export type CaptureError =
  | { kind: 'declined'; code: string }
  | { kind: 'timeout' }
  | { kind: 'provider'; message: string };

export async function capture(
  payment: Payment,
): Promise<Result<Receipt, CaptureError>> {
  try {
    const receipt = await gateway.capture(payment);
    return ok(receipt);
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    if (name === 'TimeoutError') return err({ kind: 'timeout' });
    return err({ kind: 'provider', message: String(error) });
  }
}
```

```ts title="src/checkout/checkout.service.ts (excerpt)"
const result = await capture(payment);

if (!result.ok) {
  switch (result.error.kind) {
    case 'declined':
      throw new PaymentRequiredException(result.error.code);
    case 'timeout':
      throw new ServiceUnavailableException('Payment timed out.');
    case 'provider':
      throw new BadGatewayException('Payment provider failed.');
  }
}
```

The compiler knows every branch of `result.error.kind`, and the switch is exhaustive. A new error kind
stops the build until it is handled.

Use result types for expected business failures, such as a declined card or a validation problem. Keep
exceptions for unexpected failures that should reach the global filter, as [Chapter 14](../nestjs/error-handling.md) explains.

| Failure | Representation |
|---|---|
| Card declined | Result |
| Validation error | Result or a `400` exception from the pipe |
| Database is down | Exception |
| Programming error | Exception, let it crash |
| Timeout | Result or a mapped exception at the boundary |

## Derive shapes

A **mapped type** transforms every property of a type. A **conditional type** chooses a type based on a
condition.

```ts title="src/shared/api-types.ts"
export type ApiShape<T> = {
  [K in keyof T]: T[K] extends Date
    ? string
    : T[K] extends Date | null
      ? string | null
      : T[K];
};

export type Nullable<T> = { [K in keyof T]: T[K] | null };
export type RequireAtLeastOne<T> = {
  [K in keyof T]-?: Pick<T, K> & Partial<Omit<T, K>>;
}[keyof T];
```

```ts title="src/orders/order.dto.ts"
import type { Order } from './order.entity';

export type OrderResponse = ApiShape<Pick<Order, 'id' | 'status' | 'createdAt'>>;
// { id: number; status: OrderStatus; createdAt: string }
```

The mapped type removes the need for a parallel DTO, but it only transforms one level. A nested `Date`
inside an object stays a `Date`; write an explicit DTO when the shape is deeper or the API must not follow
the entity.

Conditional types distribute over unions unless you prevent it:

```ts title="src/shared/types.ts"
type Unwrap<T> = T extends Promise<infer U> ? U : T;

type A = Unwrap<Promise<number>>;          // number
type B = Unwrap<string | Promise<number>>; // string | number
```

Distribution is usually what you want. Wrap both sides in a tuple to disable it:

```ts title="src/shared/types.ts"
type UnwrapStrict<T> = [T] extends [Promise<infer U>] ? U : T;
```

| Utility | Purpose |
|---|---|
| `Partial<T>` | Every property optional |
| `Required<T>` | Every property required |
| `Readonly<T>` | Every property readonly |
| `Pick<T, K>` | Only the named properties |
| `Omit<T, K>` | Everything except the named properties |
| `Record<K, V>` | An object with keys `K` and values `V` |
| `Exclude<T, U>` | Remove union members |
| `Extract<T, U>` | Keep union members |
| `NonNullable<T>` | Remove `null` and `undefined` |
| `ReturnType<F>` | The return type of a function |
| `Awaited<T>` | The value inside a promise |

## Type names and routes

**Template literal types** build string types from patterns. They catch typos at compile time, but they do
not replace runtime validation.

```ts title="src/events/names.ts"
export type Entity = 'order' | 'payment' | 'shipment';
export type Action = 'created' | 'updated' | 'cancelled';

export type EventPattern = `${Entity}.${Action}`;
// 'order.created' | 'order.updated' | ... | 'shipment.cancelled'
```

`EventPattern` is not the same type as `EventName` from the map, and it should not reuse the name. The map
lists the events that exist now; the pattern describes every name the naming scheme allows. Keep both when
you need to check that a payload map covers a pattern, and give them distinct names so the compiler can tell
you which one is wrong.

```ts title="src/routes.ts"
export type OrderRoute = `/orders/${number}`;

export function orderPath(id: OrderId): OrderRoute {
  return `/orders/${id}`;
}
```

```ts title="src/http/order.client.ts (excerpt)"
async getOrder(id: OrderId) {
  return this.http.get<OrderResponse>(orderPath(id));
}
```

A template literal type checks the shape at compile time, not that the id exists. It is a guard against
typos and inconsistent naming, not an authorisation or validation mechanism.

## Augment the request type

Middleware and guards often attach data to the request. **Module augmentation** adds a typed field without
casting at every use.

```ts title="src/types/express.d.ts"
import type { AuthUser } from '../auth/auth-user';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      requestId: string;
    }
  }
}

export {};
```

```ts title="src/common/current-user.decorator.ts"
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const request = context.switchToHttp().getRequest<Request>();

    if (!request.user) {
      throw new UnauthorizedException('No authenticated user.');
    }

    return request.user;
  },
);
```

The decorator returns `AuthUser`, not `AuthUser | undefined`, because it checks. The global augmentation
makes `request.user` visible everywhere without `as any`.

Keep augmentation in one file and keep it honest: a field that is only set on some routes should be
optional, and the code that reads it must handle `undefined`.

| Need | Approach |
|---|---|
| Add a field to `Request` | Module augmentation |
| Add a method to a library type | Module augmentation in a `.d.ts` |
| Narrow a value in a function | Type predicate |
| Prove a condition and throw | Assertion function |
| A completely different runtime shape | Validate and parse, then type it |

## Use `unknown`, not `any`

`any` disables checking and spreads through every expression it touches. `unknown` accepts any value but
requires a check before use.

```ts title="src/common/parse.ts (bad)"
function parse(body: any) {
  return body.orderId.toFixed(); // no error, crashes at runtime
}
```

```ts title="src/common/parse.ts (good)"
function parse(body: unknown) {
  if (typeof body !== 'object' || body === null) {
    throw new BadRequestException('Body must be an object.');
  }

  const orderId = (body as { orderId?: unknown }).orderId;

  if (typeof orderId !== 'number') {
    throw new BadRequestException('orderId must be a number.');
  }

  return orderId;
}
```

The cast to a record is a small, visible claim. The checks after it are real. This is exactly what a schema
library does for you, with better error messages.

| Type | Meaning | When to use |
|---|---|---|
| `any` | Stop checking | Almost never |
| `unknown` | A value of unknown shape | Input, JSON, errors |
| `never` | No possible value | Exhaustive checks, impossible branches |
| `void` | No useful return | Side-effect functions |
| `object` | Any non-primitive | Rare; prefer a record or an interface |

Lint rules can ban `any` explicitly. If a library forces it, isolate the cast in one adapter and explain
why.

## Keep the compiler fast

Types are computed on every build. A few patterns make `tsc` slow and editor completion sluggish.

| Pattern | Effect |
|---|---|
| Deeply recursive conditional types | Exponential instantiation |
| Huge unions in every generic | Slow assignability checks |
| `typeof` on a large object with deep nesting | Recomputes the whole shape |
| Generated types re-exported everywhere | Every file pays the cost |
| `skipLibCheck: false` | Checks every dependency declaration |

```bash
npx tsc --noEmit --extendedDiagnostics
```

```text
Files:              412
Types:            18234
Instantiations:  921344
Check time:       2.41s
Total time:       3.87s
```

`Instantiations` growing much faster than `Types` usually means a recursive generic is being expanded too
often. Add an explicit interface at a boundary, or split one large type into named pieces.

```json title="tsconfig.json (relevant flags)"
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "skipLibCheck": true
  }
}
```

`noUncheckedIndexedAccess` makes `array[0]` include `undefined`. It catches real bugs and adds checks to
many loops; adopt it deliberately. `exactOptionalPropertyTypes` distinguishes `{ x?: string }` from
`{ x: string | undefined }`, which matters for DTOs that pass `undefined` to an ORM.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Plain `number` for every id | Ids get mixed silently | Branded types |
| `value is Order` with a shallow check | The predicate lies and the app crashes | Validate with a schema |
| Annotation instead of `satisfies` | The literal type is lost | Use `satisfies` |
| A parallel DTO and entity | They drift | Infer or map explicitly |
| `as` on untrusted JSON | A runtime crash with a type | Parse and narrow |
| `any` in a service signature | Checking is off for every caller | `unknown` plus a guard |
| A switch without `never` | A new case is silently unhandled | Exhaustive default |
| Recursive generic types everywhere | The editor and CI slow down | Name the intermediate types |
| Global augmentation for optional data | Readers forget the check | Mark it optional and handle it |
| Template literal type as validation | A malformed value still reaches the API | Validate at runtime |

## Practice

!!! example "Exercise 52.1: Brand an id"

    Add an `OrderId` branded type and a constructor. Change a service method to accept `OrderId` and
    `CustomerId`. Confirm that swapping the arguments is a compile error.

!!! example "Exercise 52.2: Build an event map"

    Define three events with payloads. Write a `publish` function that is generic over the name. Confirm
    that a missing field and a wrong event name both fail to compile.

!!! example "Exercise 52.3: Infer a DTO"

    Write a Zod schema for a create request and derive the input type. Use it in a handler. Then change a
    field from `string` to `number` and confirm the handler updates without a second edit.

!!! example "Exercise 52.4: Force a branch"

    Add a result union to a payment function. Handle it with a switch and an `assertNever` default. Add a
    fourth error kind and confirm the build fails until it is handled.

## Summary

- A branded type makes ids distinct without a runtime wrapper.
- `satisfies` checks a value without widening its literal types.
- `as const` objects give a runtime value and a string union without an enum.
- An exhaustive `never` branch turns a missing case into a compile error.
- A generic repository keeps entity types through the layers; keep it concrete enough to stay useful.
- A generic pagination helper keeps the element type and a constraint makes its assumptions explicit.
- An event map keeps publishers and consumers in sync.
- Infer types from Zod schemas and Prisma models instead of writing a second copy.
- A result union makes expected failures visible in the signature.
- Mapped and conditional types derive API shapes; template literal types catch naming mistakes.
- Module augmentation types fields added to `Request`.
- Prefer `unknown` and real checks to `any` and casts.
- Keep type-level code simple enough that the compiler stays fast.

## Related chapters

- Previous: [Distributed Systems](distributed-systems.md)
- Next: [Recipes](recipes.md)
- TypeScript from zero: [TypeScript](../typescript/from-zero.md)
- Validation: [Validation](../nestjs/validation.md)
- Prisma types: [Prisma](../databases/prisma.md)
- Events: [Events](../messaging/events.md)
