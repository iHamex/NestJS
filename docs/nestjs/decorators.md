# Decorators

NestJS code is covered in symbols that start with `@`:

```ts
@Controller('reports')
export class ReportsController {
  @Get(':id')
  findOne(@Param('id') id: string) {
    return { id };
  }
}
```

The `@Controller`, `@Get` and `@Param` parts are **decorators**. They look like annotations, but
they are ordinary TypeScript functions with a special call syntax. They attach **metadata** to a
class, method or parameter. NestJS reads that metadata when the application starts and uses it to
build routes, inject dependencies and run guards.

This chapter explains that system from the beginning. It covers the decorators you will use most,
shows how to write your own, and explains how NestJS reads the information they leave behind. Once
you understand the pattern, the long lists of decorators become predictable instead of magical.

## What you will learn

- What a decorator is and when TypeScript runs it
- What metadata and reflection mean
- Why NestJS uses decorators instead of a large configuration file
- How the main groups of built-in decorators differ
- How to read request data with parameter decorators
- How to write a custom parameter decorator
- How to attach custom metadata and read it with `Reflector`
- How to combine several decorators with `applyDecorators`
- How to avoid the mistakes that make decorators silently do nothing

## The words in this chapter

The table answers one question: what does each word mean when it appears in NestJS documentation?
You do not need to memorise the table. Read the explanations below it, then return here when a term
is unfamiliar.

| Word | Plain-English meaning |
|---|---|
| **Decorator** | A function applied to a class, method, property or parameter with the `@` syntax. |
| **Decorator factory** | A function that takes options and returns a decorator. `@Roles('admin')` uses one. |
| **Metadata** | Extra information attached to code, such as "this method needs an admin role". |
| **Reflection** | Reading metadata at runtime. The `Reflect` API and NestJS `Reflector` do this. |
| **Target** | The class, method, property or parameter that a decorator is attached to. |
| **Execution context** | A NestJS object that describes the current request, WebSocket message or job. |
| **Guard** | A class that decides whether a request may continue to the handler. |
| **Interceptor** | A class that can run code before and after a handler, or transform its result. |
| **Pipe** | A class that transforms or validates a value before it reaches the handler. |
| **Filter** | A class that turns an exception into an HTTP response. |
| **Provider** | A class or value that NestJS creates and can inject into other classes. |
| **Token** | The name used to look up a provider, such as a class or a `Symbol`. |
| **Metadata key** | The name under which one piece of metadata is stored. |
| **Class decorator** | A decorator attached to a class, such as `@Controller()`. |
| **Method decorator** | A decorator attached to a method, such as `@Get()`. |
| **Property decorator** | A decorator attached to a field, such as `@Inject()`. |
| **Parameter decorator** | A decorator attached to a method parameter, such as `@Body()`. |

The two central words are **decorator** and **metadata**. A decorator is the function. Metadata is
the note it leaves for NestJS. A decorator without metadata is still useful, but most NestJS
decorators exist to record a fact that another part of the framework will read later.

## Feature map

| Area | What this chapter covers |
|---|---|
| Concept | What a decorator is, when it runs and what metadata it leaves |
| Framework map | Module, dependency, routing, request and cross-cutting decorators |
| Custom | Parameter decorators, your own metadata and `applyDecorators` |
| Reading metadata | `Reflector` in guards, pipes and interceptors |
| Limits | What a decorator cannot do at runtime |
| Mistakes | Scope, ordering and overuse |

## What a decorator is

A decorator is a function that receives the thing it decorates and can inspect or replace it. This
small example does not use NestJS at all:

```ts title="decorator-demo.ts"
function mark(target: Function) {
  console.log(`Decorating ${target.name}`);
}

@mark
class ReportService {}

// Output when the file loads:
// Decorating ReportService
```

`@mark` is shorthand for `mark(ReportService)`. TypeScript calls `mark` when the class is defined,
not when a `ReportService` object is created. The `target` parameter is the class constructor, and
`target.name` is its name.

The decorator runs once, while the module is loading. That timing matters:

- A decorator can register metadata, replace a method or wrap a class.
- A decorator should not open a database connection or send an email. It runs before the
  application is ready and may run during tests as well.
- A decorator does not automatically run for every request. NestJS reads its metadata and decides
  what to do.

### A decorator factory

Sometimes a decorator needs an option. A factory is a function that accepts the option and returns
the real decorator:

```ts title="decorator-factory.ts"
function label(text: string) {
  return (target: Function) => {
    console.log(`${target.name} is labelled ${text}`);
  };
}

@label('reports')
class ReportService {}

// Output: ReportService is labelled reports
```

`label('reports')` runs first and returns a function. TypeScript then applies that returned function
to `ReportService`. This is why many NestJS decorators use parentheses even when they have no
arguments: `@Controller()` is a factory call, while `@Controller` without parentheses would pass the
class to the factory itself.

### Metadata and reflection

A decorator often needs to leave information for later. It does that with **metadata**, which is data
about code. The `reflect-metadata` package provides `Reflect.defineMetadata` and
`Reflect.getMetadata`:

```ts title="metadata-demo.ts"
import 'reflect-metadata';

const TAG_KEY = 'book:tag';

function Tag(value: string) {
  return (target: Function) => {
    Reflect.defineMetadata(TAG_KEY, value, target);
  };
}

@Tag('reports')
class ReportService {}

console.log(Reflect.getMetadata(TAG_KEY, ReportService));
// reports
```

`TAG_KEY` is a string that names the metadata entry. `Reflect.defineMetadata` stores `'reports'`
under that key on the `ReportService` class. `Reflect.getMetadata` reads it back. Nothing prints
unless the last line runs, because the decorator only stores a value.

NestJS wraps this idea in helpers such as `SetMetadata` and `Reflector`, but the underlying model is
the same. The class carries a note, and the framework reads the note when it needs to make a
decision.

### The TypeScript settings that make it work

NestJS projects enable two compiler options in `tsconfig.json`. This is an excerpt, not a complete
configuration file:

```json title="tsconfig.json (excerpt)"
{
  "compilerOptions": {
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true
  }
}
```

- `experimentalDecorators` allows the `@decorator` syntax.
- `emitDecoratorMetadata` emits type information that NestJS uses for dependency injection. It is
  how a constructor parameter typed as `UsersService` can be resolved without an explicit token in
  the common case.

The Nest CLI creates these settings for you. Do not remove them to "clean up" the file; decorators
and dependency injection depend on them.

NestJS also needs the `reflect-metadata` package. A normal NestJS project installs it and imports it
once, usually through the framework bootstrap. In a standalone example, import it yourself before
using `Reflect` metadata.

## The NestJS decorator map

NestJS decorators are easier to remember when you group them by the job they do. This table is a
map, not a replacement for the explanations that follow. The "Example" column shows the shape, not
a complete application.

| Job | Common decorators | Example |
|---|---|---|
| Describe a module | `@Module`, `@Global` | `@Module({ controllers: [ReportsController] })` |
| Mark an injectable class | `@Injectable` | `@Injectable()` on a service |
| Choose a provider | `@Inject`, `@Optional`, `@Self`, `@SkipSelf`, `@Host` | `@Inject(GREETING)` |
| Declare a route | `@Controller`, `@Get`, `@Post`, `@Put`, `@Patch`, `@Delete`, `@Options`, `@Head`, `@All` | `@Get(':id')` |
| Read request data | `@Param`, `@Query`, `@Body`, `@Headers`, `@Req`, `@Res`, `@Session`, `@Ip`, `@HostParam` | `@Body() body` |
| Change the response | `@HttpCode`, `@Header`, `@Redirect` | `@HttpCode(201)` |
| Run cross-cutting code | `@UseGuards`, `@UseInterceptors`, `@UsePipes`, `@UseFilters` | `@UseGuards(RolesGuard)` |
| Store a custom fact | `SetMetadata`, `createParamDecorator`, `applyDecorators` | `@Roles('admin')` |
| Handle WebSockets | `@WebSocketGateway`, `@SubscribeMessage`, `@ConnectedSocket`, `@MessageBody` | `@SubscribeMessage('chat')` |
| Handle microservice messages | `@MessagePattern`, `@EventPattern`, `@Payload`, `@Ctx` | `@MessagePattern('report.created')` |

The table deliberately leaves out decorators from optional packages such as Swagger and
`class-validator`. Those packages bring their own decorators, and [Chapter 12](validation.md) covers
validation.
The groups below are the ones you will meet in ordinary NestJS code.

## Module and dependency decorators

A **module** is a class that groups related controllers and providers. A **provider** is a class or
value that NestJS can create and inject. The decorators connect those ideas:

```ts title="src/greeting/greeting.module.ts"
import { Inject, Injectable, Module } from '@nestjs/common';

export const GREETING = Symbol('GREETING');

@Injectable()
export class GreetingService {
  constructor(@Inject(GREETING) private readonly greeting: string) {}

  sayHello() {
    return this.greeting;
  }
}

@Module({
  providers: [
    GreetingService,
    { provide: GREETING, useValue: 'Hello from NestJS' },
  ],
  exports: [GreetingService],
})
export class GreetingModule {}
```

- `@Injectable()` tells NestJS that `GreetingService` may be created and injected. It does not make
  the class global; the module still has to provide or export it.
- `@Inject(GREETING)` tells NestJS which provider token to use. A `Symbol` is useful because two
  packages can both use the string `"config"` without colliding, while a symbol is unique.
- `@Module({...})` records the providers and exports of the module. [Chapter 07](modules.md) explains the arrays in
  detail.
- The provider object `{ provide: GREETING, useValue: ... }` creates the value that the constructor
  receives.

### Optional dependencies

Use `@Optional()` when a dependency may be absent. The constructor can then fall back to a default:

```ts title="src/greeting/greeting.service.ts (constructor only)"
constructor(
  @Optional() @Inject(GREETING) private readonly greeting = 'Hello',
) {}
```

If no `GREETING` provider exists, NestJS passes `undefined`, and JavaScript uses the default value.
If a provider exists, its value is used. Do not use `@Optional()` to hide a missing required
dependency; it makes a configuration mistake look like normal behaviour.

### The lookup modifiers

These decorators change where NestJS looks for a provider. They matter in advanced module setups,
and [Chapter 10](providers.md) covers the injector in depth. For now, know what the names mean:

| Decorator | What it changes |
|---|---|
| `@Self()` | Look only in the current module's injector, not in parents. |
| `@SkipSelf()` | Skip the current injector and look in a parent injector. |
| `@Host()` | Stop at the host module that contains the current module. |

The lookup modifiers need a provider token, usually through `@Inject()`. They are useful when two
modules provide the same token and you need to say which one you mean. If you are unsure, use the
default lookup and make the module boundary clearer first.

### Global modules

`@Global()` makes a module's exported providers available everywhere without importing the module
in each feature module:

```ts title="src/config/config.module.ts"
import { Global, Module } from '@nestjs/common';
import { ConfigService } from './config.service';

@Global()
@Module({
  providers: [ConfigService],
  exports: [ConfigService],
})
export class ConfigModule {}
```

A global module is convenient for infrastructure that every feature genuinely needs, such as
configuration. It also hides a dependency: a new developer cannot see from a feature module that it
uses `ConfigService`. Prefer normal imports for feature services, and reserve `@Global()` for a
small number of cross-cutting modules.

## Routing and request decorators

A **route** is an HTTP method plus a path. `@Controller('reports')` sets a prefix, and `@Get(':id')`
adds a method and path. The request decorators then read parts of the incoming request.

### The HTTP method decorators

NestJS provides one decorator for each common HTTP method:

| Decorator | HTTP method | Typical use |
|---|---|---|
| `@Get()` | `GET` | Read a resource without changing it. |
| `@Post()` | `POST` | Create a resource or trigger an action. |
| `@Put()` | `PUT` | Replace a resource. |
| `@Patch()` | `PATCH` | Change part of a resource. |
| `@Delete()` | `DELETE` | Remove a resource. |
| `@Options()` | `OPTIONS` | Describe communication options, often for CORS. |
| `@Head()` | `HEAD` | Return headers without a body. |
| `@All()` | Any method | Handle every method at one path, usually for a fallback. |

`OPTIONS` and `HEAD` are often handled by the framework or a proxy, so you will not write them
often. `@All()` is useful for a deliberate catch-all, not for normal resource routes.

### Reading parameters, query strings and bodies

This controller demonstrates the three request sources beginners mix up:

```ts title="src/reports/create-report.dto.ts"
export class CreateReportDto {
  title!: string;
  body!: string;
}
```

```ts title="src/reports/reports.controller.ts"
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CreateReportDto } from './create-report.dto';

@Controller('reports')
export class ReportsController {
  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @Query('format') format = 'json',
    @Headers('accept') accept?: string,
  ) {
    return {
      id,
      format,
      accept: accept ?? 'application/json',
    };
  }

  @Post()
  @HttpCode(201)
  @Header('X-Reports-Version', '1')
  create(@Body() body: CreateReportDto) {
    return { created: body };
  }
}
```

- `@Param('id', ParseIntPipe)` reads `id` from the path. The value arrives as text, and
  `ParseIntPipe` converts it to a number. Without the pipe, `'42'` would stay a string. If the value
  is not a whole number, the pipe throws `BadRequestException` and NestJS returns `400` before the
  handler runs.
- `@Query('format')` reads `?format=csv`. The default value `'json'` applies when the query parameter
  is missing.
- `@Headers('accept')` reads one request header. The `?` on `accept` means it may be `undefined`.
- `@Body()` reads the parsed JSON body. The `CreateReportDto` class describes the expected shape, but
  TypeScript types are erased at runtime. [Chapter 12](validation.md) adds validation that actually
  checks the body.
- The `!` after `title` and `body` in the DTO is the definite assignment assertion from [Chapter 05](../typescript/from-zero.md).
  It tells TypeScript that something will fill the field. It does not fill or validate anything at
  runtime.
- `@HttpCode(201)` sets the response status explicitly. NestJS already uses `201` for `POST` by
  default, but the decorator documents the intent. Use it when a route needs a different code, such
  as `200` for an action that does not create a resource.
- `@Header('X-Reports-Version', '1')` adds a response header.
- The service is omitted here so the focus stays on decorators. In a real project, the controller
  would call a service, as [Chapter 08](controllers.md) showed.

`@Res()` gives you the underlying response object. Use it only when you need framework-specific
behaviour such as streaming or setting a cookie:

```ts title="src/reports/reports.controller.ts (download route)"
import { Controller, Get, Res } from '@nestjs/common';
import { Response } from 'express';

@Controller('reports')
export class ReportsController {
  @Get('download')
  download(@Res({ passthrough: true }) response: Response) {
    response.header('Content-Type', 'text/plain');
    return 'report contents';
  }
}
```

`passthrough: true` lets NestJS send the returned string. Without it, you take full responsibility
and must call `response.send()` yourself. Returning a value while also using `@Res()` without
`passthrough` is a common source of empty responses.

### Redirects and versions

`@Redirect()` sends the client to another URL. The second argument is the status code:

```ts title="src/reports/reports.controller.ts (redirect route)"
@Get('legacy')
@Redirect('/reports', 308)
legacyReport() {
  return undefined;
}
```

`308 Permanent Redirect` preserves the HTTP method. `301 Moved Permanently` is also common, but some
clients change a `POST` into a `GET` after a `301`. Choose the status deliberately.

NestJS also has `@Version()` for URI, header or media-type versioning. It is covered with API
versioning in [Chapter 13](requests-responses.md). The important point is that versioning is metadata
too; NestJS reads it
when it builds the route table.

### Other request decorators

| Decorator | What it gives you | When to use it |
|---|---|---|
| `@Req()` | The framework request object. | When a custom decorator is not enough. |
| `@Res()` | The framework response object. | Streaming, cookies or low-level headers. |
| `@Session()` | The session object, when sessions are enabled. | Session-based authentication. |
| `@Ip()` | The client IP address. | Logging or rate limiting, with care behind proxies. |
| `@HostParam()` | A host parameter from the route. | Multi-tenant hostnames. |
| `@UploadedFile()` | One uploaded file from Multer. | A single file upload. |
| `@UploadedFiles()` | Several uploaded files. | A gallery or bulk import. |

`@Req()` and `@Res()` are escape hatches. A custom parameter decorator such as `@CurrentUser()` is
usually clearer because it names the exact value the handler needs.

## Cross-cutting decorators

Some behaviour should run around many handlers. NestJS calls these concerns **cross-cutting**:
they cut across controllers instead of belonging to one route. The `@Use...` decorators attach
them:

```ts title="src/reports/reports.controller.ts (decorator stack)"
import { Controller, Get, UseFilters, UseGuards, UseInterceptors } from '@nestjs/common';
import { RolesGuard } from '../auth/roles.guard';
import { LoggingInterceptor } from '../common/logging.interceptor';
import { HttpExceptionFilter } from '../common/http-exception.filter';

@Controller('reports')
@UseGuards(RolesGuard)
@UseInterceptors(LoggingInterceptor)
@UseFilters(HttpExceptionFilter)
export class ReportsController {
  @Get()
  findAll() {
    return [];
  }
}
```

- A **guard** answers "may this request continue?". It runs before the handler.
- An **interceptor** can run code before and after the handler, and can transform the result.
- A **pipe** transforms or validates a value before it reaches the handler.
- A **filter** turns an exception into a response. `@Catch(HttpException)` marks a class as a filter
  for that exception type; [Chapter 14](error-handling.md) covers the details.

The order in which these run is part of the request lifecycle, covered in
[Chapter 11](lifecycle.md). For now, treat
the decorators as labels that tell NestJS which classes to apply. The classes themselves implement
interfaces such as `CanActivate` or `NestInterceptor`.

### Other built-in decorators

These decorators appear less often, but you will meet them in specialised features:

| Decorator | What it does | Where it comes from |
|---|---|---|
| `@Catch()` | Marks a class as an exception filter for one or more exception types. | `@nestjs/common` |
| `@Sse()` | Declares a Server-Sent Events route that returns an observable stream. | `@nestjs/common` |
| `@Render()` | Renders an MVC template instead of returning JSON. | `@nestjs/common` |
| `@Version()` | Assigns a route to an API version. | `@nestjs/common` |
| `@Next()` | Gives an Express handler the `next` function. | `@nestjs/common` |
| `@WebSocketServer()` | Gives a gateway access to the Socket.IO server instance. | `@nestjs/websockets` |

The package column matters. A decorator only works when the feature and its adapter are installed
and configured. Server-Sent Events, for example, need an HTTP response that stays open, while
microservice decorators need a microservice transport.

`@UsePipes()` applies a pipe to a handler or controller. For one parameter, pass the pipe directly
to the parameter decorator instead:

```ts title="src/reports/reports.controller.ts (parameter pipe)"
@Get(':id')
findOne(@Param('id', ParseIntPipe) id: number) {
  return { id };
}
```

`ParseIntPipe` is a built-in pipe. A validation pipe usually needs options and `class-validator`, so
it is introduced with DTOs in [Chapter 12](validation.md).

## Writing a custom parameter decorator

A controller often needs the authenticated user. Reading `request.user` in every handler works, but
it repeats a low-level detail and makes the handler depend on the request object. A custom parameter
decorator gives that detail a name:

```ts title="src/auth/current-user.decorator.ts"
import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export type AuthUser = {
  id: string;
  email: string;
  role: 'user' | 'admin';
};

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser | undefined => {
    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    return request.user;
  },
);
```

```ts title="src/reports/reports.controller.ts (usage)"
import { Controller, Get } from '@nestjs/common';
import { CurrentUser, AuthUser } from '../auth/current-user.decorator';

@Controller('reports')
export class ReportsController {
  @Get('mine')
  findMine(@CurrentUser() user?: AuthUser) {
    return { owner: user?.id ?? 'anonymous' };
  }
}
```

- `createParamDecorator` returns a decorator factory. The function receives two arguments: the data
  passed to the decorator and the current `ExecutionContext`.
- `_data` is unused here. The underscore is a convention that says "this parameter is intentionally
  unused". If the decorator accepted a property name, you would use it here.
- `context.switchToHttp()` selects the HTTP adapter. The same `ExecutionContext` can describe a
  WebSocket message or a microservice request.
- `getRequest<{ user?: AuthUser }>()` gives the request a useful type. The optional `user` reflects
  the fact that authentication may not have run yet.
- `user?.id ?? 'anonymous'` handles both a missing user and a missing id without throwing.

In a real application, an authentication guard runs before this handler and puts a safe user object
on `request.user`. The decorator only reads that value. [Chapter 17](guards.md) builds the guard and the login
flow.

## Attaching your own metadata

Parameter decorators solve one problem: getting a value into a handler argument. **Metadata
decorators** solve another: attaching a rule that another class reads later. A role requirement is
the standard example.

### Step 1: define the metadata key and decorator

```ts title="src/auth/roles.decorator.ts"
import { SetMetadata } from '@nestjs/common';

export type Role = 'user' | 'admin';
export const ROLES_KEY = 'auth:roles';

export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
```

- `ROLES_KEY` is a constant so the writer and reader cannot misspell the key differently.
- `...roles` collects every argument into an array. `@Roles('admin', 'user')` produces
  `['admin', 'user']`.
- `SetMetadata(ROLES_KEY, roles)` returns a decorator that stores the array under the key. It is a
  thin wrapper around the reflection idea from earlier.

### Step 2: read the metadata in a guard

```ts title="src/auth/roles.guard.ts"
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, Role } from './roles.decorator';

type RequestWithUser = {
  user?: { id: string; role: Role };
};

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]) ?? [];

    if (requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    return request.user !== undefined && requiredRoles.includes(request.user.role);
  }
}
```

- `@Injectable()` lets NestJS inject `Reflector` into the guard.
- `context.getHandler()` is the method being called. `context.getClass()` is the controller class.
  Passing both lets the guard read method metadata first and fall back to class metadata.
- `getAllAndOverride<Role[]>` returns the first value it finds. A `@Roles('admin')` on a method
  therefore overrides a `@Roles('user')` on the controller.
- `?? []` turns a missing metadata value into an empty array. No required roles means the guard
  allows the request.
- `requiredRoles.includes(request.user.role)` checks the current role. If there is no user, the
  guard returns `false` and NestJS responds with `403 Forbidden`.

### Step 3: apply the decorator

```ts title="src/reports/reports.controller.ts (usage)"
import { Controller, Get, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';

@Controller('reports')
@UseGuards(RolesGuard)
export class ReportsController {
  @Get('admin')
  @Roles('admin')
  getAdminReport() {
    return { secret: true };
  }
}
```

Register `RolesGuard` in the module's `providers` array so NestJS can inject `Reflector`:

```ts title="src/reports/reports.module.ts (fragment)"
@Module({
  controllers: [ReportsController],
  providers: [RolesGuard],
})
export class ReportsModule {}
```

The guard is attached to the controller, but it only restricts the `admin` report because that
method has the metadata. On a method without `@Roles`, the guard finds no requirement and allows the
request.

### A public-route switch

The same pattern can mark routes that skip authentication:

```ts title="src/auth/public.decorator.ts"
import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'auth:is-public';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
```

An authentication guard reads `IS_PUBLIC_KEY` with `getAllAndOverride<boolean>` and returns `true`
before checking a token. `@Public()` is easier to read than a boolean stored under a long string.
[Chapter 25](../security/nestjs-authentication.md) uses this decorator with Passport.

## Combining decorators with `applyDecorators`

A route often needs the same group of decorators: a role requirement, a guard, and perhaps an API
documentation note. Repeating the group invites a missing guard. `applyDecorators` combines several
decorators into one reusable decorator:

```ts title="src/auth/admin-only.decorator.ts"
import { applyDecorators, UseGuards } from '@nestjs/common';
import { Roles } from './roles.decorator';
import { RolesGuard } from './roles.guard';

export function AdminOnly() {
  return applyDecorators(Roles('admin'), UseGuards(RolesGuard));
}
```

```ts title="src/reports/reports.controller.ts (usage)"
import { Controller, Get } from '@nestjs/common';
import { AdminOnly } from '../auth/admin-only.decorator';

@Controller('reports')
export class ReportsController {
  @Get('admin')
  @AdminOnly()
  getAdminReport() {
    return { secret: true };
  }
}
```

`applyDecorators` does not add a new metadata system. It applies each decorator it receives to the
same class, method or property. `AdminOnly()` therefore stores the `admin` role exactly as
`@Roles('admin')` would, and attaches `RolesGuard` exactly as `@UseGuards(RolesGuard)` would. The
single name makes the policy easier to read and harder to forget.

The order of the arguments is the order in which the decorators are applied. That matters when two
decorators write the same metadata key or when a decorator depends on another one having run first.
Keep composed decorators small and use one clear name for one policy.

Not every decorator can be composed. Decorators that replace the class or method, or that depend on
their own position, may not behave correctly inside `applyDecorators`. The Swagger
`@ApiHideProperty()` decorator is one documented exception. If a composed decorator behaves
strangely, apply it directly and check the official documentation for that package.

## `Reflector` in more detail

`Reflector` is a NestJS service that reads metadata. It is available from `@nestjs/core` and can be
injected into guards, interceptors, pipes and filters.

| Method | What it does |
|---|---|
| `get<T>(key, target)` | Reads one metadata value from one target. Returns `undefined` if absent. |
| `getAll<T>(key, targets)` | Reads the value from every target and returns an array of the values it finds. |
| `getAllAndOverride<T>(key, targets)` | Returns the first defined value, in the order you pass the targets. |
| `getAllAndMerge<T>(key, targets)` | Merges values from every target into one array or object. |

`getAllAndOverride` is the usual choice for a setting that should have one winner, such as a role
requirement. `getAllAndMerge` is useful when several decorators contribute entries to one list. The
order of targets is your priority order, so put the method before the class when the method should
win.

You can also read metadata directly with `Reflect.getMetadata`. Prefer `Reflector` inside NestJS
code because it is injectable, testable and already knows the target shapes.

## When decorators run

Decorators are not request handlers. Their timing follows TypeScript and the module loader:

1. The file is imported.
2. TypeScript evaluates decorator expressions from top to bottom.
3. It calls decorators from bottom to top for the same declaration.
4. NestJS starts and scans the metadata on controllers, providers and modules.
5. Guards, interceptors, pipes and filters run later, around each request.

The exact call order inside one declaration is rarely something application code should depend on.
Use separate metadata keys and let NestJS read them. If two decorators write the same key on the
same target, the last one can overwrite the first. A shared constant and a clear priority rule
prevent that surprise.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Writing `@Roles` instead of `@Roles()` | The factory itself is used as the decorator and the role list is wrong. | Call the factory with parentheses. |
| Forgetting `@Injectable()` on a guard | NestJS cannot construct it reliably, or its dependencies are missing. | Decorate the class and register it. |
| Forgetting to register a guard in `providers` | `Reflector` or another dependency cannot be injected. | Add it to the module's `providers`. |
| Using `@Res()` and returning a value | NestJS does not send the return value. | Use `@Res({ passthrough: true })` or send the response yourself. |
| Trusting `@Body()` as validation | Invalid data reaches the handler. | Add a validation pipe and DTO decorators. |
| Reading method metadata from the class | The value is missing or comes from the wrong target. | Use `getAllAndOverride` with handler and class. |
| Reusing a vague metadata key such as `"roles"` | Another package or feature can collide with it. | Use a namespaced constant such as `"auth:roles"`. |
| Doing work inside a decorator | It runs at import time, including during tests. | Store metadata and do the work in a guard or interceptor. |
| Using `@Param('id')` as a number | The value is still a string. | Add `ParseIntPipe` or convert it explicitly. |
| Putting business logic in a custom decorator | The rule is hidden and hard to test. | Keep the decorator small; put the rule in a service or guard. |

## Real project patterns

Decorators become valuable when they remove repetition from a feature:

- **Authentication:** `@Public()` marks login and health routes; `@CurrentUser()` gives handlers a
  typed user.
- **Authorization:** `@Roles('admin')` records a requirement; `RolesGuard` enforces it in one place.
- **Auditing:** `@Audit('report.export')` stores an action name; an interceptor writes the audit
  record after the handler succeeds.
- **Caching:** `@CacheKey('reports:list')` tells a caching interceptor which key to use.
- **API documentation:** Swagger decorators describe routes and DTO fields. They are metadata too,
  but they come from `@nestjs/swagger`, not `@nestjs/common`.

The pattern is always the same: a small decorator stores a fact, and one reusable class reads that
fact. If you find yourself copying the same request-reading or permission code into many handlers,
a decorator plus a guard or interceptor is usually the cleaner design.

## Practice

!!! example "Exercise 9.1: Build a request-id decorator"

    Write `@RequestId()` as a custom parameter decorator. It should read the `x-request-id` header
    from the request and return it. Use it in a controller route and return
    `{ requestId: '...' }`. Decide what to return when the header is missing.

!!! example "Exercise 9.2: Add a public-route guard"

    Create `@Public()` with `SetMetadata`. Then write a small guard that reads the metadata with
    `Reflector.getAllAndOverride<boolean>`. It should allow a route marked `@Public()` and deny every
    other route. You do not need a real login system for this exercise; return `false` for protected
    routes and a `403` response will appear.

!!! example "Exercise 9.3: Explain the parentheses"

    Look at these two lines and explain the difference in one or two sentences:

    ```ts
    @Roles('admin')
    @Roles
    ```

    Then change the second line to a correct decorator and explain why the factory pattern requires
    the call.

## Summary

- A decorator is a function applied with `@` syntax. It runs when the file loads, not per request.
- A decorator factory takes options and returns a decorator, which is why `@Controller()` and
  `@Roles('admin')` use parentheses.
- Metadata is information attached to code. `Reflect` stores and reads it; NestJS `Reflector` reads
  it inside guards, interceptors, pipes and filters.
- `@Module`, `@Injectable` and `@Inject` describe the application structure and its dependencies.
- `@Controller` and the HTTP method decorators build routes. `@Param`, `@Query`, `@Body` and
  `@Headers` read request data.
- `@UseGuards`, `@UseInterceptors`, `@UsePipes` and `@UseFilters` attach cross-cutting classes.
- `createParamDecorator` makes a named request value such as `@CurrentUser()`.
- `SetMetadata` plus `Reflector` makes reusable rules such as `@Roles('admin')`.
- `applyDecorators` combines several decorators into one named policy.
- Keep decorators small. Put real work in the class that reads the metadata.

## Related chapters

- Previous: [Controllers](controllers.md)
- Next: [Providers and DI](providers.md)
- Modules in depth: [Modules](modules.md)
- Request data and routes: [Controllers](controllers.md)
- Validation decorators: [Validation](validation.md)
- Guards and authentication: [Guards](guards.md)
