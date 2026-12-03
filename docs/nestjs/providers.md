# Providers and DI

A controller should not create its own service with `new`. That small decision causes large problems:
the controller is tied to one implementation, tests cannot replace the database, and every new
feature repeats the setup code. NestJS solves this with **dependency injection**, a pattern where a
class asks for what it needs instead of building it.

This chapter explains the problem first, then the container that solves it. It covers provider
registration, injection tokens, factories, scopes, lifecycle hooks and the testing pattern you will
use in real projects.

## What you will learn

- What a dependency is and why hard-wired dependencies hurt
- What a provider, token and injector are
- How constructor injection works in NestJS
- When to use `useClass`, `useValue`, `useFactory` and `useExisting`
- How to inject values that are not classes
- How provider scopes change object lifetimes, including request and durable scope
- How to inject the current request and retrieve providers with `ModuleRef`
- How lifecycle hooks let a provider start and stop cleanly
- How to replace a provider in a test

## The words in this chapter

The table answers one question: what does each word mean in NestJS documentation? Read the
explanations below the table as well; the words only make sense together.

| Word | Plain-English meaning |
|---|---|
| **Dependency** | Something a class needs in order to do its job, such as a repository or a config value. |
| **Dependency injection** | Giving a class its dependencies from outside instead of letting it create them. |
| **Provider** | A class or value that NestJS registers and can inject into other classes. |
| **Token** | The name used to look up a provider, such as a class, a string or a `Symbol`. |
| **Injector** | The part of NestJS that creates providers and resolves their dependencies. |
| **Container** | The collection of providers managed by the injector. |
| **Constructor injection** | Asking for dependencies through constructor parameters. |
| **Property injection** | Asking for a dependency by decorating a class field instead of a constructor parameter. |
| **Factory provider** | A provider whose value is created by a function. |
| **Scope** | How long one provider instance lives: the whole application, one request or one injection. |
| **Singleton** | One shared instance for the whole application. |
| **Coupling** | How strongly one class depends on another class's details. |
| **Mock** | A fake dependency used in a test. |
| **Lifecycle hook** | A method NestJS calls at a specific point, such as startup or shutdown. |

The central idea is simple: a provider is something NestJS can create, and a token is how another
class asks for it. The injector connects the request to the provider.

## Feature map

| Area | What this chapter covers |
|---|---|
| Problem | A class that builds its own dependencies |
| Idea | Ask for a dependency instead of creating it |
| Forms | Class, value, factory and existing providers |
| Tokens | Class, string and symbol injection tokens |
| Scopes | Default, request, transient and durable providers |
| Lifecycle | Initialisation and destruction hooks |
| Advanced | `ModuleRef` and circular dependencies |
| Testing | Replacing a provider in a test module |

## The problem: hard-wired dependencies

Imagine a controller that creates its own service:

```ts title="src/users/users.controller.ts (bad version)"
import { Controller, Get } from '@nestjs/common';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  private readonly users = new UsersService();

  @Get()
  findAll() {
    return this.users.findAll();
  }
}
```

This compiles, and for a tiny demo it appears to work. It creates three problems:

1. **The controller is coupled to one service.** If `UsersService` needs a repository, the
   controller has to know how to build that repository too.
2. **The dependency cannot be replaced in a test.** Every test creates the real service, which may
   connect to a real database.
3. **The service is not shared.** If another controller also writes `new UsersService()`, the
   application has two separate instances and two separate caches or connection pools.

You can move the construction outside:

```ts title="src/users/create-users-controller.ts (manual wiring)"
const repository = new UsersRepository();
const service = new UsersService(repository);
const controller = new UsersController(service);
```

That is better, but now every place that creates the controller must repeat the order. As the
application grows, the wiring becomes a second application hidden in the startup code. NestJS makes
that wiring a first-class part of the framework.

## The idea: ask, do not build

The controller asks for a service in its constructor:

```ts title="src/users/users.controller.ts"
import { Controller, Get } from '@nestjs/common';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  findAll() {
    return this.users.findAll();
  }
}
```

The `constructor(private readonly users: UsersService) {}` line does three things:

- It declares a constructor parameter named `users`.
- `private` makes it a field on the controller.
- `readonly` prevents the controller from replacing the reference later.
- The type `UsersService` is the token. NestJS sees it and looks for a provider registered under
  that class.

NestJS creates the controller, sees that it needs `UsersService`, creates that service, sees what
`UsersService` needs, and continues until every dependency is resolved. This is **constructor
injection**.

The controller no longer knows how a service is built. It only knows the small contract it uses:
the service has a `findAll()` method. That is the decoupling that makes testing and change easier.

## A complete provider example

The following files form a small users feature. The repository owns the data, the service owns the
use case, and the controller owns HTTP.

```ts title="src/users/user.type.ts"
export type User = {
  id: number;
  name: string;
  email: string;
};
```

```ts title="src/users/users.repository.ts"
import { Injectable } from '@nestjs/common';
import { User } from './user.type';

@Injectable()
export class UsersRepository {
  private readonly users: User[] = [
    { id: 1, name: 'Ada', email: 'ada@example.com' },
    { id: 2, name: 'Grace', email: 'grace@example.com' },
  ];

  findAll(): User[] {
    return this.users;
  }
}
```

```ts title="src/users/users.service.ts"
import { Injectable } from '@nestjs/common';
import { User } from './user.type';
import { UsersRepository } from './users.repository';

@Injectable()
export class UsersService {
  constructor(private readonly repository: UsersRepository) {}

  findAll(): User[] {
    return this.repository.findAll();
  }
}
```

```ts title="src/users/users.module.ts"
import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController],
  providers: [UsersService, UsersRepository],
  exports: [UsersService],
})
export class UsersModule {}
```

The module is the registration list. `providers` tells NestJS which classes it may create. The
repository is not exported, so other modules cannot inject it directly. They can inject
`UsersService` because it is in `exports`. [Chapter 07](modules.md) explains why that boundary is useful.

`@Injectable()` marks a class as a provider candidate. It does not register the class by itself. A
class can be decorated and still be unavailable if the module does not list it in `providers` or
`exports`.

## The four provider forms

A provider does not have to be a class. The `providers` array accepts several shapes. The table
answers one question: which form should I use for this dependency?

| Form | Shape | Use it when |
|---|---|---|
| Class shorthand | `UsersService` | The token and the class are the same. |
| `useClass` | `{ provide: Logger, useClass: ConsoleLogger }` | You want to choose an implementation for a token. |
| `useValue` | `{ provide: APP_NAME, useValue: 'Book API' }` | The value already exists and needs no creation. |
| `useFactory` | `{ provide: DB_URL, useFactory: () => ... }` | The value must be computed, often from configuration. |
| `useExisting` | `{ provide: Reader, useExisting: UsersService }` | Two tokens should point to the same instance. |

### Class shorthand

```ts title="src/users/users.module.ts (providers only)"
providers: [UsersService, UsersRepository]
```

This is shorthand for:

```ts title="src/users/users.module.ts (expanded form)"
providers: [
  { provide: UsersService, useClass: UsersService },
  { provide: UsersRepository, useClass: UsersRepository },
]
```

Both forms create one shared instance by default. The shorthand is enough when the token is the
class itself.

### `useClass`

`useClass` lets one token resolve to a different class:

```ts title="src/logging/logging.module.ts (fragment)"
import { Injectable, Module } from '@nestjs/common';

export abstract class Logger {
  abstract log(message: string): void;
}

@Injectable()
export class ConsoleLogger extends Logger {
  log(message: string) {
    console.log(message);
  }
}

@Module({
  providers: [{ provide: Logger, useClass: ConsoleLogger }],
  exports: [Logger],
})
export class LoggingModule {}
```

The abstract class is both a type and a runtime token. A TypeScript `interface` would disappear at
runtime, so it cannot be used as a token by itself. Use an abstract class or an explicit symbol when
you need an interface-like contract.

The consumer injects `Logger`, not `ConsoleLogger`:

```ts title="src/reports/reports.service.ts (constructor only)"
constructor(private readonly logger: Logger) {}
```

To replace the logger in a test, provide a different class or a mock under the same `Logger` token.
The consumer does not change.

### `useValue`

`useValue` registers an existing value:

```ts title="src/app.constants.ts"
export const APP_NAME = Symbol('APP_NAME');
```

```ts title="src/app.module.ts (fragment)"
providers: [
  { provide: APP_NAME, useValue: 'Book API' },
]
```

The value can be a string, number, object, function or configuration object. A `Symbol` is a good
token because it cannot collide with another package's string token.

A shared object is shared by reference. If two consumers mutate the same `useValue` object, they see
each other's changes. Treat configuration objects as read-only, or create a copy in a factory when
each consumer needs its own state.

### `useFactory`

A factory creates the value when the injector needs it:

```ts title="src/database/database.constants.ts"
export const DATABASE_URL = Symbol('DATABASE_URL');
```

```ts title="src/database/database.module.ts (fragment)"
providers: [
  {
    provide: DATABASE_URL,
    useFactory: () => process.env.DATABASE_URL ?? 'postgres://localhost/book',
  },
]
```

The factory can be asynchronous:

```ts title="src/database/database.module.ts (async factory fragment)"
{
  provide: DATABASE_URL,
  useFactory: async () => {
    const response = await fetch('http://localhost:3001/config');
    return response.text();
  },
}
```

A factory can also receive dependencies through `inject`:

```ts title="src/database/database.module.ts (factory with dependency)"
{
  provide: DATABASE_URL,
  useFactory: (appName: string) =>
    `postgres://localhost/${appName.toLowerCase().replaceAll(' ', '_')}`,
  inject: [APP_NAME],
}
```

The order of `inject` matches the factory parameters. If the factory takes two values, `inject` must
list two tokens in the same order. Errors here often appear as `undefined` inside the factory rather
than as a clear missing-provider message, so keep factories small.

### `useExisting`

`useExisting` creates an alias. Both tokens point to the same instance:

```ts title="src/users/users.module.ts (alias fragment)"
providers: [
  UsersService,
  { provide: UsersReader, useExisting: UsersService },
]
```

Assume `UsersReader` is an abstract class that `UsersService` implements. Use `useExisting` when an
older part of the code depends on a narrow interface but the implementation is the same object. It
does not create a second `UsersService`.

## Injecting values that are not classes

A class token is inferred from the constructor type. A string or symbol token needs `@Inject()`:

```ts title="src/app-info/app-info.service.ts"
import { Inject, Injectable } from '@nestjs/common';
import { APP_NAME } from '../app.constants';

@Injectable()
export class AppInfoService {
  constructor(@Inject(APP_NAME) private readonly appName: string) {}

  describe() {
    return `Application: ${this.appName}`;
  }
}
```

Without `@Inject(APP_NAME)`, NestJS would try to use `String` as the token, which is not what the
module registered. `@Inject()` is the bridge between a runtime token and a TypeScript type.

### Optional dependencies

`@Optional()` allows a provider to be missing:

```ts title="src/app-info/app-info.service.ts (optional constructor)"
constructor(
  @Optional() @Inject(APP_NAME) private readonly appName = 'Unnamed application',
) {}
```

If the provider exists, its value is used. If it does not, NestJS passes `undefined` and the
default value applies. Use this for genuinely optional integrations, not for required
configuration. A missing required setting should fail at startup, not silently use a fallback.

### Property injection

Constructor injection is preferred because dependencies are visible and required. NestJS also
supports property injection:

```ts title="src/reports/reports.service.ts (property injection)"
@Injectable()
export class ReportsService {
  @Inject(APP_NAME)
  private appName!: string;
}
```

The `!` is required because TypeScript cannot see that NestJS assigns the field. Property injection
is useful for base classes and framework integration, but it hides the dependency from the
constructor. Prefer the constructor in application code.

## Provider scopes

By default, a provider is a **singleton**: NestJS creates one instance and shares it for the whole
application. That is efficient and is the right default for stateless services.

NestJS also supports scopes:

| Scope | Lifetime | Typical use |
|---|---|---|
| `Scope.DEFAULT` | One instance for the application. | Stateless services, repositories, configuration. |
| `Scope.REQUEST` | One instance per request. | Request-specific context, per-request caching. |
| `Scope.TRANSIENT` | One instance per consumer. | Stateful helpers that must not be shared. |

```ts title="src/request-context/request-context.service.ts"
import { Injectable, Scope } from '@nestjs/common';

@Injectable({ scope: Scope.REQUEST })
export class RequestContextService {
  private requestId = 'unknown';

  setRequestId(id: string) {
    this.requestId = id;
  }

  getRequestId() {
    return this.requestId;
  }
}
```

A request-scoped provider is created again for every request. If a singleton injects a request-scoped
provider, the singleton becomes request-scoped too. That can spread through the dependency graph and
cost performance. Use request scope only when the data truly belongs to one request.

`Scope.TRANSIENT` creates a new instance for each consumer. Two services that inject the same
transient provider do not share it. This is useful for a stateful parser or builder, but it also
means you cannot use the provider as a shared cache.

Controllers can have a scope too. `@Controller({ path: 'reports', scope: Scope.REQUEST })` creates
the controller for one request and applies that lifetime to every handler in the class. Use it only
when the controller itself stores request-specific state; a singleton controller with request-scoped
dependencies already becomes request-scoped through scope propagation.

### Injecting the request

A request-scoped provider often needs the current request. NestJS provides the `REQUEST` token from
`@nestjs/core`:

```ts title="src/request-context/request-context.service.ts"
import { Inject, Injectable, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import type { Request } from 'express';

@Injectable({ scope: Scope.REQUEST })
export class RequestContextService {
  constructor(@Inject(REQUEST) private readonly request: Request) {}

  getRequestId(): string {
    return this.request.header('x-request-id') ?? 'unknown';
  }
}
```

`REQUEST` is already request-scoped, even if you do not add `Scope.REQUEST` to the class. The token
is the platform request object: an Express `Request` in the default adapter, a Fastify request on
Fastify, and a different context in GraphQL, where you inject `CONTEXT` instead. Do not store the
request on a singleton. That would mix one user's data into another user's response.

### Durable providers

Request scope can become expensive when one shared provider makes a large part of the graph
request-scoped. A multi-tenant application is the usual example: every request needs the database
connection for its tenant, but recreating the whole provider tree for every request is wasteful.
A **durable provider** is request-scoped but can reuse one dependency-injection subtree for a group
of requests, such as one tenant.

First, register a strategy that groups requests. The strategy reads a stable value from the request,
not a value that is unique to every request:

```ts title="src/tenancy/tenant-context.strategy.ts"
import {
  ContextId,
  ContextIdFactory,
  ContextIdStrategy,
  HostComponentInfo,
} from '@nestjs/core';
import type { Request } from 'express';

const tenants = new Map<string, ContextId>();

export class AggregateByTenantContextIdStrategy implements ContextIdStrategy {
  attach(contextId: ContextId, request: Request) {
    const tenantId = request.header('x-tenant-id') ?? 'public';
    const tenantContextId =
      tenants.get(tenantId) ?? ContextIdFactory.create();

    tenants.set(tenantId, tenantContextId);

    return (info: HostComponentInfo) =>
      info.isTreeDurable ? tenantContextId : contextId;
  }
}
```

Register the strategy before the server accepts requests:

```ts title="src/main.ts (fragment)"
import { ContextIdFactory } from '@nestjs/core';
import { AggregateByTenantContextIdStrategy } from './tenancy/tenant-context.strategy';

async function bootstrap() {
  ContextIdFactory.apply(new AggregateByTenantContextIdStrategy());

  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}
```

Mark the provider as durable:

```ts title="src/tenancy/tenant-connection.service.ts"
import { Injectable, Scope } from '@nestjs/common';

@Injectable({ scope: Scope.REQUEST, durable: true })
export class TenantConnectionService {
  // In a real application, this provider reads the tenant from the request
  // and returns that tenant's connection.
}
```

Durability bubbles up the injection chain: if a service depends on a durable provider, that service
is durable too unless it explicitly sets `durable: false`. The strategy above keeps the map in
memory, so it suits a bounded set of tenants. Do not key it by an untrusted, unbounded value such as
a random request ID, because the map would grow forever. The official injection-scopes documentation
shows the variant that returns `{ resolve, payload }` when the durable tree also needs a `REQUEST`
payload. Use durable providers only after measuring a request-scope cost; a normal singleton is
still the best default.

## Lifecycle hooks

Some providers need to start or stop something: open a connection pool, warm a cache, start a
worker or close a queue. NestJS calls **lifecycle hooks** at known times:

| Hook | When it runs |
|---|---|
| `onModuleInit()` | After the module's dependencies are resolved. |
| `onApplicationBootstrap()` | After every module is initialized. |
| `onModuleDestroy()` | When the module is being destroyed. |
| `beforeApplicationShutdown()` | Before the application starts shutting down. |
| `onApplicationShutdown()` | After shutdown begins, with an optional signal. |

```ts title="src/database/connection.service.ts"
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

@Injectable()
export class ConnectionService implements OnModuleInit, OnModuleDestroy {
  private connected = false;

  async onModuleInit() {
    this.connected = true;
    console.log('connection ready');
  }

  async onModuleDestroy() {
    this.connected = false;
    console.log('connection closed');
  }

  isReady() {
    return this.connected;
  }
}
```

The `implements` clause is a compile-time check. It ensures the method names match the hook
interface. NestJS calls the methods; you do not call them yourself.

Shutdown hooks are not enabled automatically in every setup. Call `app.enableShutdownHooks()` in
`main.ts` when the application must close resources on `SIGTERM` or `SIGINT`:

```ts title="src/main.ts (fragment)"
const app = await NestFactory.create(AppModule);
app.enableShutdownHooks();
await app.listen(process.env.PORT ?? 3000);
```

Do not put slow work in `onModuleInit` without a plan. It delays startup. If a remote service is
down, the application may never become ready. Use a timeout and a clear failure message.

## Circular dependencies

A circular dependency exists when `UsersService` needs `OrdersService` and `OrdersService` needs
`UsersService`. NestJS reports an error because it cannot finish constructing either one.

`forwardRef()` breaks the immediate resolution cycle:

```ts title="src/users/users.service.ts (fragment)"
import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { OrdersService } from '../orders/orders.service';

@Injectable()
export class UsersService {
  constructor(
    @Inject(forwardRef(() => OrdersService))
    private readonly orders: OrdersService,
  ) {}
}
```

Both sides of the cycle need `forwardRef()`, and the modules need
`forwardRef(() => OrdersModule)` in their `imports`. This is a last resort, not a design pattern.

A circular dependency usually means two features know too much about each other. Extract the shared
rule into a third service, or let one side publish an event instead of calling the other directly.
That change is often smaller than the workaround and much easier to test.

## Testing a provider

Dependency injection makes testing pleasant because a test can replace a provider:

```ts title="src/users/users.service.spec.ts"
import { Test } from '@nestjs/testing';
import { UsersService } from './users.service';
import { UsersRepository } from './users.repository';

describe('UsersService', () => {
  it('returns the users from the repository', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: UsersRepository,
          useValue: {
            findAll: () => [{ id: 1, name: 'Ada', email: 'ada@example.com' }],
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(UsersService);

    expect(service.findAll()).toEqual([
      { id: 1, name: 'Ada', email: 'ada@example.com' },
    ]);
  });
});
```

`Test.createTestingModule` builds a small injector for the test. The `useValue` provider replaces
the real repository, so the test does not touch a database. The service still receives the same
token, so its code does not change.

Use `moduleRef.get(UsersService)` to retrieve the instance. If the provider is request-scoped, use
`moduleRef.resolve(UsersService)` instead, because creating it may be asynchronous. [Chapter 40](../testing/testing-fundamentals.md)
covers the testing tools in more detail.

## Retrieving providers with `ModuleRef`

Constructor injection is the normal way to receive a dependency. A few cases need to look up a
provider at runtime instead: a plugin system, a command handler chosen by name, or a service that
must resolve a scoped provider inside an existing request. NestJS exposes `ModuleRef` for those
cases:

```ts title="src/users/users.service.ts"
import { Injectable, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { UsersRepository } from './users.repository';

@Injectable()
export class UsersService implements OnModuleInit {
  private repository!: UsersRepository;

  constructor(private readonly moduleRef: ModuleRef) {}

  onModuleInit() {
    this.repository = this.moduleRef.get(UsersRepository);
  }

  findAll() {
    return this.repository.findAll();
  }
}
```

`onModuleInit` runs after the module's providers exist, so the lookup succeeds. `get` searches the
current module by default and throws if the token is missing. Pass `{ strict: false }` to search the
global container:

```ts
const repository = this.moduleRef.get(UsersRepository, { strict: false });
```

| Method | What it returns | When to use it |
|---|---|---|
| `get(token)` | A singleton from the current module. | A late-bound optional collaborator. |
| `get(token, { strict: false })` | A singleton from any module. | A shared infrastructure provider. |
| `resolve(token)` | A scoped instance from a new DI subtree. | Request or transient providers outside a constructor. |
| `create(Class)` | An instance of a class that was not registered. | A temporary strategy or plugin object. |

`get` cannot resolve request-scoped or transient providers. Use `await moduleRef.resolve(token)` for
those. Each `resolve` call gets its own DI subtree, so two calls return different instances unless
you pass the same `ContextId` from `ContextIdFactory`. `create` is for a class that is not a
registered provider at all.

`ModuleRef` is an escape hatch, not a replacement for constructor injection. A lookup hides the
dependency from the constructor and from the module graph, so use it only when the choice genuinely
happens at runtime.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Creating a service with `new` | The dependency is not managed or shared. | Inject it in the constructor. |
| Forgetting `@Injectable()` | NestJS cannot treat the class as a provider candidate. | Decorate the class. |
| Forgetting the provider in `providers` | NestJS reports an unresolved dependency. | Register it in the module that owns it. |
| Forgetting to export a provider | Another module cannot inject it. | Add it to `exports`, or keep the dependency inside the module. |
| Using an interface as a token | The interface disappears at runtime. | Use an abstract class or a `Symbol`. |
| Forgetting `@Inject()` for a symbol or string | NestJS looks for the wrong token. | Add `@Inject(TOKEN)`. |
| Making everything request-scoped | Performance drops and request scope spreads. | Use the default singleton unless the data is per request. |
| Using `forwardRef()` for every cycle | The design stays tangled. | Extract shared logic or use an event. |
| Mutating a shared `useValue` object | Consumers see unexpected changes. | Treat it as read-only or use a factory. |
| Doing slow work in `onModuleInit` | Startup hangs or becomes unreliable. | Add timeouts and health checks. |

## Practice

!!! example "Exercise 10.1: Replace manual construction"

    Take a controller that writes `new UsersService()` and change it to constructor injection.
    Register the service in a module and confirm the application starts. Then explain which line
    would fail if you removed the service from `providers`.

!!! example "Exercise 10.2: Add a configuration token"

    Create a `Symbol('APP_NAME')` token and provide the value `'Book API'`. Inject it into a service
    with `@Inject(APP_NAME)`. Then make the provider optional and give it a default value. Which
    version would you use in production, and why?

!!! example "Exercise 10.3: Design a lifecycle hook"

    Write a provider with `onModuleInit()` and `onModuleDestroy()`. It should log when it starts and
    stops. Call `app.enableShutdownHooks()` and stop the development server with `Ctrl+C`. What order
    do the messages appear in?

## Summary

- A provider is a class or value that NestJS can create and inject.
- Constructor injection asks for dependencies through constructor parameters instead of creating
  them with `new`.
- A token is the lookup name. Class tokens are inferred; string and symbol tokens need `@Inject()`.
- `useClass` chooses an implementation, `useValue` supplies an existing value, `useFactory` computes
  one, and `useExisting` creates an alias to the same instance.
- Providers are singletons by default. Request and transient scopes change the lifetime and should be
  used deliberately. Durable providers reuse a request-scoped subtree for a group such as a tenant.
- Inject the `REQUEST` token when a request-scoped provider needs the current request.
- `ModuleRef` can retrieve a provider at runtime, but constructor injection should be the default.
- Lifecycle hooks let a provider start and stop resources, but shutdown hooks must be enabled.
- Circular dependencies are a design signal. `forwardRef()` is a last resort.
- Tests replace providers with mocks under the same token.

## Related chapters

- Previous: [Decorators](decorators.md)
- Next: [Request Lifecycle](lifecycle.md)
- Modules and exports: [Modules](modules.md)
- Providers in controllers: [Controllers](controllers.md)
- Validation with DTOs: [Validation](validation.md)
- Testing providers: [Chapter 40](../testing/testing-fundamentals.md)
