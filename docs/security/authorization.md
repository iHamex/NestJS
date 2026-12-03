# Authorization

Authentication answers, "Who is making this request?" Authorization answers, "May this caller do this action to this resource?" A user may be signed in and still not be allowed to edit a particular order.

A correct authorization check happens on the server, for every request and for the particular object being accessed. Hiding a button in the browser is useful for the interface, but it is not a permission check. A caller can send the request directly.

## What you will learn

- The difference between authentication and authorization
- Roles, abilities, policies and ownership rules
- How the current NestJS `@nestjs/authorization` module expresses permissions
- How global guard order interacts with authentication
- When a route decorator can check a permission and when a service must check it
- The difference between denying a guest and forbidding a signed-in user
- How to avoid default-allow mistakes, insecure object references and stale token roles
- How to test access rules without relying on the user interface

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Action** | What the caller wants to do, such as `view`, `cancel` or `refund`. |
| **Resource** | The specific record or object being acted on. |
| **Permission** | A rule that allows or denies one action for one caller and resource. |
| **Policy** | A class whose methods answer permission questions. |
| **Ability** | One permission method on a policy. |
| **Role** | A named group of broad permissions, such as `staff`. |
| **Owner** | The account a record belongs to. |
| **Tenant** | A customer organization whose data must stay separate. |
| **Deny by default** | A missing rule closes access instead of opening it. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Design | Actions, resources and an access matrix |
| Policies | `@Policy()` classes, abilities and injectable dependencies |
| Route checks | `@Can()`, `@Can.Anyone()` and the deny-by-default guard |
| Record checks | Ownership and state after loading the record |
| Models | Roles, attributes and relationships |
| Tenancy | Filtering by tenant and avoiding cross-tenant reads |
| Errors | Telling 401 from 403 |
| Testing | Policy tests and end-to-end deny tests |

## Begin with the resource and action

Authorization is easier to explain when the question is concrete. Suppose Alice owns order 17 and Bob owns order 18. Both customers can sign in. Alice may view or cancel her own order, but she must not view Bob's order. A staff member may view either order, but only a manager may refund one.

An **action** is what the caller wants to do, such as `view`, `cancel` or `refund`. A **resource** is the specific record, such as order 17. A **permission** is the rule that allows or denies that action for that caller and resource.

Before selecting a library, write down the access matrix for the feature:

| Caller | View own order | View another order | Refund paid order |
|---|---:|---:|---:|
| Guest | No | No | No |
| Customer | Yes | No | No |
| Support staff | Yes | Yes | No |
| Finance manager | Yes | Yes | Only within policy |

The rows name caller types and the columns name actions on resources. The table is a design sketch, not the implementation. The important point is that "staff" or "signed in" may not answer every record-level question.

## Roles are useful but do not answer everything

A **role-based access control (RBAC)** rule grants permissions through named groups such as `staff` or `customer`. It is straightforward for broad application sections: for example, only a staff member can create a product.

A role is often too broad for records. Two customers can have the same `customer` role while owning different orders. A rule such as `user.roles.includes('customer')` cannot decide whether a customer owns order 17. For that decision, the application needs an **attribute-based** or **relationship-based** check: compare facts about the user, resource and requested action.

Use a role for broad capabilities, then check ownership and resource state for the actual record. For example, the ability to refund an order may require the caller's finance role, that the order belongs to the caller's business unit, that its status is `paid`, and that its amount is below a limit.

## Policies in current NestJS

The current NestJS documentation provides `@nestjs/authorization`. It expresses permissions as **policies**, which are injectable classes whose methods answer whether a user may perform an action. A policy can work with a plain object returned by Prisma or TypeORM. Its methods are type-checked when called through the authorization service or the `@Can()` decorator.

Install the package in the NestJS project:

```bash
npm install @nestjs/authorization
```

This command adds the NestJS authorization module to the project. Authentication remains a separate concern: the current user must be established before a policy can make a meaningful decision.

### Write a policy

The following policy controls whether someone can view a product. A published product is visible to everyone, while an unpublished draft is visible only to staff.

```ts title="src/products/product.policy.ts"
import { Policy } from '@nestjs/authorization';

type User = {
  id: string;
  roles: string[];
};

type Product = {
  id: string;
  name: string;
  published: boolean;
};

@Policy()
export class ProductPolicy {
  view(user: User | null, product: Product): boolean {
    if (product.published) {
      return true;
    }

    return user?.roles.includes('staff') === true;
  }

  create(user: User | null): boolean {
    return user?.roles.includes('staff') === true;
  }
}
```

`@Policy()` marks the class for discovery as an authorization policy. `view()` accepts `User | null` because a catalog visitor may be a guest. `create()` permits only a staff user. Each method returns a boolean, and only the literal value `true` permits access.

The local `User` and `Product` types keep the example small. In a project, import the application's real types. Do not duplicate or trust role data copied from an unverified request body.

### Register the policy module

Import `AuthorizationModule.forRoot()` in the root module. Policies registered as providers in feature modules are discovered by the authorization package.

```ts title="src/app.module.ts (relevant imports)"
import { Module } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { AuthModule } from './auth/auth.module.js';
import { ProductsModule } from './products/products.module.js';

@Module({
  imports: [
    AuthenticationModule.forRoot(),
    AuthorizationModule.forRoot(),
    AuthModule,
    ProductsModule,
  ],
})
export class AppModule {}
```

This is a configuration excerpt. The real application must pass the options its authentication features require and include its user and storage modules. The order shown is important: authentication must run before authorization so the user exists when authorization checks it. The official authorization guide says that with `AuthenticationModule`, a reversed import order makes the application refuse to start, with an error that names both guards.

Register the policy with the feature that owns the product routes:

```ts title="src/products/products.module.ts"
import { Module } from '@nestjs/common';
import { ProductPolicy } from './product.policy.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [ProductsController],
  providers: [ProductsService, ProductPolicy],
})
export class ProductsModule {}
```

A module is the Nest container for controllers and providers. Keeping the policy with its feature lets it inject feature-owned services and makes the permission rule easier to find. Policies must be singleton providers. The official guide says a request-scoped or transient policy, or one that depends on a request-scoped provider, throws at startup.

## Protect routes with `@Can()`

The `@Can()` decorator says which ability must pass before the handler runs. The guards run in a fixed
order, and the record check happens later, inside the service:

```mermaid
flowchart LR
    A[Request] --> B[Authentication guard]
    B -->|No valid user| C[401 Unauthorized]
    B -->|User attached| D[Authorization guard]
    D -->|Policy denied| E[403 Forbidden]
    D -->|Policy allowed| F[Controller]
    F --> G[Service loads the record]
    G --> H{May this caller act on this record?}
    H -->|No| I[403 Forbidden]
    H -->|Yes| J[Return the result]
```

The authentication guard runs first and produces a 401 when a protected route has no valid user. The authorization guard produces a 401 when its policy denies a guest and a 403 when it denies a signed-in user.

A service check maps the same way when its `AuthorizationError` leaves a handler; the service itself does not return an HTTP status. It may return 404 for a missing record when the product must not reveal that the record exists. A route decorator is a good fit when the check can be decided from the user and values already available to the guard.

```ts title="src/products/products.controller.ts (relevant methods)"
import { Body, Controller, Get, Post } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import { ProductPolicy } from './product.policy.js';
import { ProductsService } from './products.service.js';

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @Authenticate({ optional: true })
  @Can.Anyone()
  list(@CurrentUser() user: User | null) {
    return this.products.findAll(user);
  }

  @Post()
  @Can(ProductPolicy, 'create')
  create(@Body() body: { name: string }) {
    return this.products.create(body);
  }
}
```

`@Authenticate({ optional: true })` lets the authentication package supply either a valid user or `null`. It is different from `@Public()`: public means the authentication guard skips the request, while optional authentication still recognizes a valid caller. `@Can.Anyone()` makes the route's authorization decision explicit; the service can then show published products to guests and additional drafts to staff.

The `create` ability has no product record to inspect yet, so it can safely run before the handler. The type checker also catches a misspelled policy ability. The example body is intentionally abbreviated; a real request uses a validated DTO from [Chapter 12](../nestjs/validation.md).

By default, `AuthorizationModule.forRoot()` registers a global guard that **denies by default**. A handler must declare an authorization check with `@Can()`, use `@Can.Anyone()` when everyone the authentication layer permits may call it, or be public through the authentication package. A missing annotation does not silently open the route. The module reports handlers it denies so a project can find missing declarations.

Review every `@Can.Anyone()` carefully. It means authorization is deliberately not restricting that route; it does not mean the route has been checked for ownership or safe output.

## Check ownership after loading the resource

A route guard runs before the controller's pipes and handler. It may not have the loaded database record, and route parameters are still raw strings at that stage. Checking a record in the service gives the service both the authenticated user and the actual resource.

```ts title="src/orders/order.policy.ts"
import { Policy } from '@nestjs/authorization';

type User = {
  id: string;
  roles: string[];
};

type Order = {
  id: string;
  customerId: string;
  status: 'pending' | 'paid' | 'cancelled' | 'refunded';
};

@Policy()
export class OrderPolicy {
  view(user: User, order: Order): boolean {
    return user.id === order.customerId || user.roles.includes('staff');
  }

  cancel(user: User, order: Order): boolean {
    return user.id === order.customerId && order.status === 'pending';
  }

  viewOrdersOf(user: User | null, customerId: string): boolean {
    return user !== null &&
      (user.id === customerId || user.roles.includes('staff'));
  }
}
```

The policy compares the authenticated user ID with the order's customer ID. The cancellation rule also checks the order state. These conditions are checked on the server; changing a URL or a browser button cannot bypass them.

The service loads the record, then asks `AuthorizationService` to enforce the rule. The call order is policy class, ability name, user, then the ability's other arguments. `authorize()` throws an `AuthorizationError` on a denial; `can()` resolves to `false` instead. Nest maps an `AuthorizationError` to 401 or 403 when it leaves a request handler. If you throw it from your own guard or middleware, that mapping does not run and the request becomes a 500, so keep the check in a handler or map the error yourself.

```ts title="src/orders/orders.service.ts"
import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthorizationService } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import { OrderPolicy } from './order.policy.js';
import type { Order } from './order.js';
import { OrdersRepository } from './orders.repository.js';

@Injectable()
export class OrdersService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly authorization: AuthorizationService,
  ) {}

  async findOne(user: User, id: string): Promise<Order> {
    const order = await this.orders.findById(id);
    if (!order) {
      throw new NotFoundException();
    }

    await this.authorization.authorize(OrderPolicy, 'view', user, order);
    return order;
  }

  async cancel(user: User, id: string): Promise<Order> {
    const order = await this.orders.findById(id);
    if (!order) {
      throw new NotFoundException();
    }

    await this.authorization.authorize(OrderPolicy, 'cancel', user, order);
    return this.orders.markCancelled(order.id);
  }
}
```

`authorize()` resolves when the policy permits the action and throws an `AuthorizationError` when it denies it. Leaving a route handler, that error maps to 401 for a guest or 403 for a signed-in user.

Outside a handler, such as inside a custom guard or middleware, it is not mapped and becomes a 500. The service does not rely on a controller being the only caller, so a queue worker can reuse the same rule, but it must handle the error in its own transport.

The repository here is an application abstraction, not a new Nest authorization feature; Chapters 21 and 22 teach its persistence implementations.

For list endpoints, do not fetch every record and run an asynchronous policy query one record at a time. Apply ownership and tenant filters in the database query, then use a policy where a row-specific decision remains necessary. This reduces data exposure and avoids an N+1 query pattern, explained in [Chapter 23](../databases/advanced-database-engineering.md).

### Check a route parameter before the handler

Sometimes a permission depends on an ID in the URL, but not on a database record that must first be loaded. The third argument to `@Can()` is a function that reads the arguments to the policy from the Nest execution context. An **execution context** is Nest's wrapper around the current HTTP request, WebSocket message or microservice call. For an HTTP route, the parameter is still a string at this point because guards run before pipes.

```ts title="src/orders/order-route-arguments.ts"
import type { ExecutionContext } from '@nestjs/common';

export function routeParam(name: string) {
  return (context: ExecutionContext) => [
    context.switchToHttp().getRequest().params[name] as string,
  ] as const;
}
```

This helper returns a one-item tuple, which is the argument after the user parameter in `viewOrdersOf(user, customerId)`. The `as string` type tells TypeScript what the route parameter is expected to be; it does not validate the text. A pipe validates or transforms a parameter later, so do not use this guard check as input validation.

Use the helper on a customer order-list route:

```ts title="src/orders/customer-orders.controller.ts (relevant route)"
import { Controller, Get, Param } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { OrderPolicy } from './order.policy.js';
import { OrdersService } from './orders.service.js';
import { routeParam } from './order-route-arguments.js';

@Controller('customers/:customerId/orders')
export class CustomerOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @Can(OrderPolicy, 'viewOrdersOf', routeParam('customerId'))
  findForCustomer(@Param('customerId') customerId: string) {
    return this.orders.findForCustomer(customerId);
  }
}
```

The global authentication guard runs first, so a guest receives 401 before this ability runs. A signed-in customer can request their own list, while staff can request another customer's list. The service should still query by the allowed customer ID and tenant, rather than loading every order and filtering in memory. When the permission depends on a loaded order, use the service-level check from the previous section instead.

## Roles, attributes and relationships

A role answers a broad question such as "is this person a staff member?" An attribute is a fact about the user, resource or environment, such as a tenant ID, order total or current state. A relationship describes how two records are connected, such as an order belonging to a customer.

| Model | Example rule | Good fit |
|---|---|---|
| RBAC | A staff role may publish products. | Small set of broad capabilities. |
| Attribute-based access control (ABAC) | A finance user may refund an order only below their approval limit. | Rules depend on user, resource or environment facts. |
| Relationship-based access control (ReBAC) | A customer may view an order linked to that customer's account. | Access depends on ownership or a relationship graph. |

RBAC means role-based access control, ABAC means attribute-based access control, and ReBAC means relationship-based access control. The table compares the kind of facts each rule uses. Real applications often combine them: a finance role plus an order relationship plus a status condition.

Do not create hundreds of roles to encode every customer-resource pair. Store the relationship and check it against the requested record. Keep permission policies close to business rules, and filter collections in the query rather than loading unauthorized data and hiding it later.

## The difference between 401 and 403

A **401 Unauthorized** response means the request did not establish an acceptable identity for a route that requires one. A **403 Forbidden** response means the caller is known but is not allowed to do the action. The word "Unauthorized" in the 401 status name is historical; it generally describes missing or invalid authentication.

A guest attempting a protected route should normally receive 401. A signed-in customer attempting to refund another customer's order should receive 403. A public catalog that optionally recognizes a staff user may instead return different safe results for a guest and a staff member.

The NestJS authorization documentation distinguishes three cases: a protected route without credentials receives 401 from authentication, a denied guest on an optional-authentication route receives 401 from authorization, and a denied signed-in user receives 403. When `authorize()` throws from a handler, the module maps the package error to that HTTP exception.

An error thrown outside a handler, such as from a custom guard, is not mapped and becomes 500. Never expose policy names, internal record details or stack traces in the response. [Chapter 14](../nestjs/error-handling.md) owns exception filters and error contracts.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Default allow | A new route works because nobody added a guard | Use the deny-by-default guard and review `@Can.Anyone()` |
| Role-only ownership check | Every customer can read every customer's record | Compare the principal with the specific resource |
| Client-side enforcement | The UI hides a button but the API accepts the request | Enforce every rule on the server |
| Trusting a guessed ID | A hard-to-guess ID is treated as permission | Authorize the record itself |
| Checking the wrong object | The route authorizes one order and updates another | Load and authorize the exact record changed |
| Stale role claims | A revoked role remains in a long-lived token | Use short expiry, revocation or fresh permission data |
| Checking only the list page | The detail, export and delete routes stay open | Check every operation on the resource |
| Failing open | A permission service timeout grants access | Fail closed and handle the outage |
| Wrong global guard order | Authorization runs before authentication and sees no user | Import authentication before authorization |
| Filtering after loading | Unauthorized rows reach memory and logs | Apply tenant and ownership filters in the query |

## Test the access matrix

A permission test should include both allowed and denied cases. Test rules directly at the policy level, then test the route or service composition so the actual guard order and error mapping are covered.

For the order example, test at least:

| Test | Expected result |
|---|---|
| Alice reads Alice's pending order | Allowed |
| Alice reads Bob's order | Denied |
| Staff reads Bob's order | Allowed if the staff policy permits it |
| Alice cancels her pending order | Allowed |
| Alice cancels her paid order | Denied |
| A guest reads a protected order | Authentication rejects the request |
| A new route has no authorization declaration | Denied by default |

A policy unit test can construct the policy and test its ability methods without starting Nest. This small example checks the order rules directly:

```ts title="src/orders/order.policy.spec.ts (test body)"
const policy = new OrderPolicy();
const alice = { id: 'u1', roles: ['customer'] };
const aliceOrder = {
  id: 'o1', customerId: 'u1', status: 'pending' as const,
};
const paidOrder = {
  id: 'o2', customerId: 'u1', status: 'paid' as const,
};

expect(policy.view(alice, aliceOrder)).toBe(true);
expect(policy.view(alice, { ...aliceOrder, customerId: 'u2' })).toBe(false);
expect(policy.cancel(alice, aliceOrder)).toBe(true);
expect(policy.cancel(alice, paidOrder)).toBe(false);
```

The first two checks prove ownership matters; the last two prove the order state matters. In a real test file, import `expect` from your test runner and `OrderPolicy` from its source file. A Nest integration test should also sign in through the application, call the protected endpoint and assert the response status. Include a test for missing metadata and a user who has a valid session but does not own the resource. Do not count a hidden frontend button as a security test.

## Practice

!!! example "Exercise 26.1: Write the access matrix"

    For a project-management API, write the rows for owner, member, guest and admin, and the columns
    for view, edit, invite and delete. Mark every cell, then implement the two rules that cannot be
    expressed with a role alone.

!!! example "Exercise 26.2: Close a forgotten route"

    Add a new `GET /reports/:id` handler without `@Can()`. Start the application and find the denial
    in the startup log. Add the correct declaration and test it with a guest, an owner and a stranger.

!!! example "Exercise 26.3: Stop a cross-tenant read"

    A query filters only by `id`, which is unique across all tenants. Change it to filter by `id` and
    the caller's tenant, then write a test that proves tenant A cannot read tenant B's row.

!!! example "Exercise 26.4: Read a route parameter before its pipe"

    Add a `GET /customers/:customerId/orders` route check using the third argument of `@Can()` to read
    the parameter. Send a valid ID and a malformed ID, and note that the authorization check runs
    before a pipe can transform or reject it. Explain which input validation belongs in the handler
    and which permission check belongs in the service.

## Summary

- Authentication identifies the caller; authorization approves an action on a resource.
- A role is useful for broad permissions but does not establish record ownership.
- Current NestJS authorization uses injectable `@Policy()` classes, `AuthorizationService`, `@Can()` and a deny-by-default global guard.
- Authentication must run before authorization so the policy receives the authenticated user. A route ability sees raw URL values before pipes run.
- Check object ownership and state on the exact record, usually in a service after loading it.
- Filter lists in the database instead of loading records a user must not see.
- Return 401 for missing or invalid identity and 403 for a known identity without permission.
- Test every allow and deny rule at policy and application levels.

## Related chapters

- Previous: [Passport Auth](nestjs-authentication.md)
- Next: [Security](application-security.md)
- [Providers and DI](../nestjs/providers.md)
- [Request Lifecycle](../nestjs/lifecycle.md)
- [Requests and Responses](../nestjs/requests-responses.md)
- [Error Handling](../nestjs/error-handling.md)
- [Guards](../nestjs/guards.md)
- [Advanced Databases](../databases/advanced-database-engineering.md)
