# Modules

A NestJS application is built from **modules**. NestJS is the framework this book teaches. A module
is a labelled container for one part of the application. It answers a simple question: which
controllers, providers and other modules belong together?

This chapter starts with the smallest possible module, then adds shared modules, re-exported
modules, global modules and dynamic modules. Every new word is defined before it is used.

## What you will learn

- What a module is, and the problem it solves
- The four properties of `@Module()`
- The difference between a root module and a feature module
- How to share a provider with `exports` and `imports`
- How to re-export a module behind a small core module
- When a global module helps, and when it hides too much
- How dynamic modules such as `forRoot()` work, including async options
- How to recognise and break a circular dependency

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Module** | A class that groups the controllers and providers of one feature. |
| **Imports** | The modules whose exported providers this module may use. |
| **Providers** | The classes and values NestJS creates and injects inside this module. |
| **Exports** | The providers this module shares with the modules that import it. |
| **Global module** | A module registered once and available everywhere. |
| **Dynamic module** | A module that takes options and returns a configured module. |
| **Circular dependency** | Two modules that need each other to start. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Problem | One file that knows every feature |
| Definition | `imports`, `providers`, `controllers` and `exports` |
| Composition | Feature modules, shared modules and global modules |
| Dynamic modules | `forRoot`, `forRootAsync` and option providers |
| Cycles | `forwardRef` and the design change that removes it |
| Boundaries | What belongs in a module and what does not |
| Testing | Building a module in isolation |

## The problem: one file knows everything

Imagine a small shop API (a set of routes a server offers). At first, everything fits in one file:

```ts title="app.ts"
import { NestFactory } from '@nestjs/core';
import { Controller, Get, Injectable, Module } from '@nestjs/common';

@Injectable()
class ProductsService {
  findAll() {
    return [{ id: 1, name: 'Notebook' }];
  }
}

@Controller('products')
class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  findAll() {
    return this.products.findAll();
  }
}

@Module({
  controllers: [ProductsController],
  providers: [ProductsService],
})
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}

bootstrap();
```

This works. Then the shop adds orders, payments, users, email, reports and an admin panel. The file
becomes hundreds of lines long. Every class can reach every other class, so a change in payments can
break reports without anyone noticing.

A module gives each feature its own folder and its own boundary. A **boundary** is a rule about
what one part of the code is allowed to use from another part.

## What a module is

A module is a class with the `@Module()` **decorator**. A decorator is a function written above a
class that attaches extra information to it. Here the information is a configuration object:

```ts
import { Module } from '@nestjs/common';

@Module({
  providers: [ProductsService],
})
export class ProductsModule {}
```

The decorator does not create `ProductsService`. It records **metadata**: data about the code, in
this case the list of providers that belong to this module. At startup, NestJS reads that metadata and
builds the application.

A **provider** is a class that NestJS creates and manages. A **service** is a provider that contains
business logic, meaning the rules of your product. A **controller** is a class that receives web
requests and returns responses.

The object passed to `@Module()` can contain four properties. The first column names the
configuration key, the second describes the value listed there, and the last explains what NestJS
uses it for:

| Property | What it holds | Why it exists |
|---|---|---|
| `imports` | Other modules this module needs | Lets this module use providers that another module exports |
| `controllers` | Classes that handle incoming requests | Tells NestJS which routes (method and path pairs) to register |
| `providers` | Classes NestJS creates and shares | Holds services and other workers |
| `exports` | Providers this module makes available to others | Creates a deliberate public interface |

## A complete feature module

Create the module with the NestJS CLI. A **CLI** (command-line interface) is a tool you use by typing
commands instead of clicking buttons. `npx` runs a package command without installing that package
permanently.

```bash
npx @nestjs/cli generate module users
```

The command creates `src/users/users.module.ts`. Add a service:

```bash
npx @nestjs/cli generate service users
```

Now connect them:

```ts title="src/users/users.service.ts"
import { Injectable } from '@nestjs/common';

export type User = {
  id: number;
  name: string;
  email: string;
};

@Injectable()
export class UsersService {
  private readonly users: User[] = [
    { id: 1, name: 'Ada', email: 'ada@example.com' },
    { id: 2, name: 'Grace', email: 'grace@example.com' },
  ];

  findAll(): User[] {
    return this.users;
  }

  findOne(id: number): User | undefined {
    return this.users.find((user) => user.id === id);
  }
}
```

Three things are new here:

- `@Injectable()` is a decorator that tells NestJS "this class can be created and injected". A class
  without it can still be used with `new`, but NestJS will not manage it.
- `private readonly users` means the array belongs to this class (`private`) and the property will
  not be reassigned (`readonly`). The array itself can still be changed.
- `export type User` creates a **type alias**: a name for a shape of data. It disappears when the
  code is compiled, so it costs nothing at runtime (while the program is running).

Register the service in the module:

```ts title="src/users/users.module.ts"
import { Module } from '@nestjs/common';
import { UsersService } from './users.service';

@Module({
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
```

Then import the module into the root module:

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { UsersModule } from './users/users.module';

@Module({
  imports: [UsersModule],
})
export class AppModule {}
```

The **root module** is the module NestJS starts from. By convention it is called `AppModule` and
lives in `src/app.module.ts`. A **feature module** groups one feature, such as users, orders or
payments.

`exports: [UsersService]` is what makes the service usable outside `UsersModule`. Without it, the
service is private to its module. This is **encapsulation**: keeping internals hidden and exposing
only what other parts genuinely need.

## How NestJS builds the application

At startup, NestJS starts at `AppModule` and follows every `imports` entry. It builds a **graph**: a
set of nodes connected by edges. Each module is a node, and each import is an edge.

```mermaid
flowchart TD
    A["AppModule"] --> U["UsersModule"]
    A --> O["OrdersModule"]
    A --> P["PaymentsModule"]
    U --> L["LoggerModule"]
    O --> L
    O --> U
```

From this graph, NestJS knows three things:

1. Which controllers exist, so it can register their routes.
2. Which providers to create, and in what order.
3. Which provider is visible to which module.

A provider is visible only inside its own module, plus any module that imports the module exporting
it. To **inject** a provider means to receive it from NestJS instead of creating it with `new`. That
is **dependency injection**: a class declares what it needs, and the framework supplies it.
`OrdersModule` can inject `UsersService` because it imports `UsersModule`, and `UsersModule` exports
the service. `PaymentsModule` cannot inject it, because it never imports `UsersModule`.

By default, NestJS creates one **instance** (a real object made from a class) of a provider and
reuses it. That shared instance is called a **singleton**. One `UsersService` serves every request, which is why a provider should not store
per-request data in its own properties.

## Sharing code with a shared module

A **shared module** is a module whose main purpose is to provide something to several other modules.
A logger is a good example:

```ts title="src/logger/logger.service.ts"
import { Injectable } from '@nestjs/common';

@Injectable()
export class LoggerService {
  log(message: string): void {
    console.log(`[app] ${message}`);
  }
}
```

```ts title="src/logger/logger.module.ts"
import { Module } from '@nestjs/common';
import { LoggerService } from './logger.service';

@Module({
  providers: [LoggerService],
  exports: [LoggerService],
})
export class LoggerModule {}
```

`UsersModule` and `OrdersModule` both import `LoggerModule`:

```ts title="src/orders/orders.module.ts"
import { Module } from '@nestjs/common';
import { LoggerModule } from '../logger/logger.module';
import { OrdersService } from './orders.service';

@Module({
  imports: [LoggerModule],
  providers: [OrdersService],
})
export class OrdersModule {}
```

Even though two modules import `LoggerModule`, NestJS creates one `LoggerService` instance. That is
the singleton behaviour again. If you need a separate instance per module, you must configure a
different **scope** (how long an instance lives), which is covered in [Chapter 10](providers.md).

## Re-exporting a module

A module can export a provider. It can also export a module that it imports. This is called
**module re-exporting**, and it lets a core module assemble a public set of dependencies without
making every feature import each one separately.

```ts title="src/core/core.module.ts"
import { Module } from '@nestjs/common';
import { LoggerModule } from '../logger/logger.module';

@Module({
  imports: [LoggerModule],
  exports: [LoggerModule],
})
export class CoreModule {}
```

`CoreModule` does not own `LoggerService`. It imports the module that does, then exports that whole
module. A feature module can now import `CoreModule` and inject `LoggerService`:

```ts title="src/orders/orders.module.ts"
import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module';
import { OrdersService } from './orders.service';

@Module({
  imports: [CoreModule],
  providers: [OrdersService],
})
export class OrdersModule {}
```

This is useful for a small number of infrastructure modules that always travel together, such as
logging, configuration and a shared database module. It is not a reason to re-export everything. A
core module with a huge public surface becomes another hidden global module, and readers can no
longer tell which feature uses which dependency.

A dynamic module is re-exported by its class, without calling `forRoot()` again in `exports`:

```ts title="src/core/core.module.ts (fragment)"
@Module({
  imports: [DatabaseModule.forRoot(databaseUrl)],
  exports: [DatabaseModule],
})
export class CoreModule {}
```

## Global modules

Sometimes a module is needed almost everywhere. NestJS lets you mark it with `@Global()`:

```ts title="src/logger/logger.module.ts"
import { Global, Module } from '@nestjs/common';
import { LoggerService } from './logger.service';

@Global()
@Module({
  providers: [LoggerService],
  exports: [LoggerService],
})
export class LoggerModule {}
```

Import a global module once, usually in `AppModule`:

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { LoggerModule } from './logger/logger.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [LoggerModule, UsersModule],
})
export class AppModule {}
```

Now every module can inject `LoggerService` without importing `LoggerModule`. This is convenient, and
it is also the reason to use it sparingly. A global module hides a dependency: a reader of
`OrdersModule` cannot tell from the file that it uses the logger. Prefer normal imports for anything
that is specific to a feature, and reserve `@Global()` for infrastructure that truly every module
needs, such as configuration or a logger.

## Dynamic modules

A normal module is fixed at the moment you write it. A **dynamic module** is a module whose
configuration is decided while the application starts. The `forRoot()` pattern is the usual way to
build one.

`forRoot()` is a **static method**: a function that belongs to the class itself and is called on the
class, not on an instance. It returns a `DynamicModule`, which is an object that describes the
module NestJS should create.

Suppose a `DatabaseModule` needs a connection string that comes from an environment variable:

```ts title="src/database/database.module.ts"
import { DynamicModule, Module } from '@nestjs/common';

export const DATABASE_CONNECTION = 'DATABASE_CONNECTION';

@Module({})
export class DatabaseModule {
  static forRoot(connectionString: string): DynamicModule {
    return {
      module: DatabaseModule,
      providers: [
        {
          provide: DATABASE_CONNECTION,
          useValue: connectionString,
        },
      ],
      exports: [DATABASE_CONNECTION],
    };
  }
}
```

The returned object has three important parts:

- `module: DatabaseModule` points back to the class that owns this configuration. NestJS requires
  this link so it knows which module the providers belong to.
- `providers` lists the values NestJS should create for this module. Here the value is a string
  stored under the `DATABASE_CONNECTION` token.
- `exports` makes that token available to modules that import `DatabaseModule`. Without it, the
  connection string would be private to this module.

Use it like this:

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';

@Module({
  imports: [DatabaseModule.forRoot(process.env.DATABASE_URL ?? '')],
})
export class AppModule {}
```

Three terms make this work:

- A **provider token** is the lookup key NestJS uses to find a provider. It can be a class or, as
  here, a string constant. The string must be exported so other files can use the same key.
- `useValue` is a **provider recipe**, meaning a rule that says how to create the value. It returns
  an already-created value. The other recipes are listed below.
- `process.env.DATABASE_URL` is an **environment variable**: a value supplied by the operating
  system or the hosting platform, outside the source code. The `?? ''` means "use an empty string
  if the value is missing".

A dynamic module can also set `global: true`. This is the dynamic equivalent of `@Global()`:

```ts title="src/database/database.module.ts (fragment)"
return {
  global: true,
  module: DatabaseModule,
  providers: [{ provide: DATABASE_CONNECTION, useValue: connectionString }],
  exports: [DATABASE_CONNECTION],
};
```

Use it for the same narrow cases as `@Global()`, such as one database connection that every feature
needs. A global dynamic module is registered once by the root module. Making every dynamic module
global hides dependencies in the same way as making every static module global.

The four recipes cover most providers:

| Recipe | What it does | When to use it |
|---|---|---|
| `useValue` | Returns a value you already have. | Configuration objects, fake values in tests. |
| `useClass` | Creates an instance of a class. | The usual provider, chosen dynamically. |
| `useFactory` | Calls a function and uses its return value. | Values that need calculation or another service. |
| `useExisting` | Creates an alias for an existing provider. | Two tokens that should point at the same instance. |

If the connection string comes from an asynchronous source, such as a secrets service (a service
that stores passwords and keys), use a **factory**: a function that creates a value. Asynchronous
means the function returns a `Promise`, which is a value that arrives later.

```ts title="src/database/database.module.ts"
import { DynamicModule, Module } from '@nestjs/common';

export const DATABASE_CONNECTION = 'DATABASE_CONNECTION';

@Module({})
export class DatabaseModule {
  static forRootAsync(options: {
    useFactory: () => Promise<string>;
  }): DynamicModule {
    return {
      module: DatabaseModule,
      providers: [
        {
          provide: DATABASE_CONNECTION,
          useFactory: options.useFactory,
        },
      ],
      exports: [DATABASE_CONNECTION],
    };
  }
}
```

NestJS calls the factory, waits for the promise and stores the **resolved** value (the value a
promise produces when it succeeds) under the token. You will meet real examples with
`ConfigModule.forRoot()` and `PrismaModule` later in the book.

### Async options that depend on another provider

A real async factory usually needs a provider, not only a promise. Add `imports` so the dependency
is visible, and `inject` so NestJS knows which token to pass to the factory:

```ts title="src/database/database.module.ts (extended)"
import { DynamicModule, FactoryProvider, Module, Type } from '@nestjs/common';

export interface DatabaseModuleAsyncOptions {
  imports?: Array<Type<unknown> | DynamicModule>;
  inject?: FactoryProvider['inject'];
  useFactory: FactoryProvider['useFactory'];
}

@Module({})
export class DatabaseModule {
  static forRootAsync(options: DatabaseModuleAsyncOptions): DynamicModule {
    return {
      module: DatabaseModule,
      imports: options.imports ?? [],
      providers: [
        {
          provide: DATABASE_CONNECTION,
          useFactory: options.useFactory,
          inject: options.inject ?? [],
        },
      ],
      exports: [DATABASE_CONNECTION],
    };
  }
}
```

The token and the value must still be visible. A tiny configuration module can provide them:

```ts title="src/database/database-config.module.ts"
import { Module } from '@nestjs/common';

export const DATABASE_URL = 'DATABASE_URL';

@Module({
  providers: [
    {
      provide: DATABASE_URL,
      useValue: process.env.DATABASE_URL ?? 'postgres://localhost/book',
    },
  ],
  exports: [DATABASE_URL],
})
export class DatabaseConfigModule {}
```

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import {
  DATABASE_URL,
  DatabaseConfigModule,
} from './database/database-config.module';
import { DatabaseModule } from './database/database.module';

@Module({
  imports: [
    DatabaseModule.forRootAsync({
      imports: [DatabaseConfigModule],
      inject: [DATABASE_URL],
      useFactory: async (url: string) => url,
    }),
  ],
})
export class AppModule {}
```

`imports` makes `DATABASE_URL` visible to the dynamic module. `inject` lists the tokens, and their
order must match the factory parameters. The factory can be `async`; NestJS waits for it before it
creates the providers that depend on the result. This is the pattern behind configuration and
database modules whose options come from environment variables or another service.

## Circular dependencies

A **circular dependency** happens when module A imports module B, and module B imports module A.
NestJS cannot decide which one to create first, so it throws an error at startup:

```text
Nest cannot create the module instance. Often, this is because of a circular dependency
between modules.
```

A small example:

```ts title="src/users/users.module.ts"
import { forwardRef, Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { UsersService } from './users.service';

@Module({
  imports: [forwardRef(() => OrdersModule)],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
```

```ts title="src/orders/orders.module.ts"
import { forwardRef, Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { OrdersService } from './orders.service';

@Module({
  imports: [forwardRef(() => UsersModule)],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
```

`forwardRef()` is a helper that delays reading the reference until both classes exist. It fixes the
startup error, but it does not fix the design. Two features that need each other usually share
something: a user, an order or a rule. Move that shared thing into a third module and let both
features import it. Use `forwardRef()` only when you cannot avoid it, and leave a comment explaining
why.

## Module boundaries in practice

A module is only useful if it has a clear public surface. A few rules keep boundaries healthy:

1. **Export the smallest useful surface.** Export `UsersService`, not every internal helper.
2. **Import a module, not its files.** If `OrdersModule` needs users, it imports `UsersModule`. It
   does not reach into `users.service.ts` directly through a deep relative path.
3. **Keep controllers thin.** A controller translates a request into a service call. Business rules
   belong in the service.
4. **Group by feature, not by file type.** A `users` folder containing the controller, service,
   module and DTOs (classes that describe request data) is easier to change than three global
   folders named `controllers`, `services` and `models`.
5. **Do not make everything global.** Convenience today becomes a hidden dependency tomorrow.

## Common mistakes

Use this table to trace a dependency error: first find the symptom from the error message, then
check whether the provider was registered, exported and made visible to the module that needs it.

| Mistake | Symptom | Fix |
|---|---|---|
| Provider missing from `providers` | `Nest can't resolve dependencies of ...` | Add the class to the module's `providers` array |
| Service used in another module but not exported | Same dependency error | Add it to `exports` and import the module |
| Module imported but provider not exported | Dependency error | Export the provider, not only the module |
| Everything in `AppModule` | Large, tangled file | Split features into modules |
| `@Global()` used for feature services | Hidden coupling (one part secretly depends on another) | Use normal imports |
| Two modules import each other | Circular dependency error | Extract shared logic, or use `forwardRef()` as a last resort |

## Practice

1. Create a `ReportsModule` with a `ReportsService` that returns a list of report names. Import it
   into `AppModule` and confirm the application starts.
2. Add a `LoggerModule` and make it global. Then remove `@Global()` and import it only where needed.
   Which version makes the dependencies easier to see?
3. Write a `StorageModule.forRoot(folder: string)` that provides the folder path under a
   `STORAGE_FOLDER` token. Inject it into a service and log the value at startup.

## Summary

- A module is a class decorated with `@Module()` that groups one part of the application.
- `imports`, `controllers`, `providers` and `exports` describe its dependencies and its public
  surface.
- `AppModule` is the root; feature modules keep code organised and boundaries explicit.
- Providers are private by default. Only exported providers are visible to importing modules.
- A module can re-export another module, which lets a core module assemble a small public surface.
- Dynamic modules such as `forRoot()` decide their providers at startup. They can be global and can
  receive async options through `imports`, `inject` and a factory.
- Circular dependencies are a design signal. Prefer extracting shared logic over reaching for
  `forwardRef()`.

## Related chapters

- Previous: [NestJS Intro](introduction.md)
- Next: [Controllers](controllers.md)
- Dependency injection in depth: [Providers and DI](providers.md)
- The request lifecycle: [Request Lifecycle](lifecycle.md)
