# Request Lifecycle

A request does not jump straight from the network into a controller method. It passes through a
pipeline. Middleware can inspect it, a guard can reject it, an interceptor can time it, a pipe can
validate its data, and a filter can turn an error into a clean response.

The order of that pipeline is not a detail you can ignore. A guard that runs before validation sees
untrusted input. An interceptor that never returns the handler's observable leaves the request
hanging. A filter that exposes a stack trace gives attackers useful information.

This chapter follows one request through the whole pipeline. It explains what each stage is for,
shows a small working example, and then puts the stages together in the order NestJS uses.

## What you will learn

- The difference between middleware, guards, interceptors, pipes and filters
- The order in which they run
- How `ArgumentsHost` and `ExecutionContext` describe the current call
- How to read a request at each stage
- How to register each stage globally, on a controller or on one method
- Why a guard must return a boolean or throw an exception
- How interceptors wrap a handler with RxJS observables
- How exception filters shape an error response
- How to trace a real request from start to finish

## The words in this chapter

The table answers one question: what job does each stage perform? Read the sections below for the
code and the timing.

| Word | Plain-English meaning |
|---|---|
| **Middleware** | Code that runs before the route handler and has access to the raw request and response. |
| **Guard** | A class that decides whether a request may continue to the handler. |
| **Interceptor** | A class that can run code before and after the handler and transform its result. |
| **Pipe** | A class that transforms or validates a value before the handler receives it. |
| **Filter** | A class that turns an exception into a response. |
| **Arguments host** | A NestJS object that wraps the current handler arguments for HTTP, WebSocket or RPC. |
| **Execution context** | An arguments host with extra details about the controller class and method. |
| **Handler** | The controller method that matches the route. |
| **Scope** | Where a stage is registered: global, controller or method. |
| **Observable** | A stream of values from RxJS. NestJS uses one to represent the handler's result. |
| **RxJS** | The library NestJS uses for observable streams and operators such as `map` and `tap`. |
| **Side effect** | Work that changes something outside the function, such as logging or writing a file. |
| **Exception** | An error object thrown with `throw`. |
| **Global provider** | A provider registered with an `APP_*` token so it applies to the whole application. |

The stages are not interchangeable. Middleware is closest to the HTTP server, guards decide access,
interceptors surround the handler, pipes prepare values, and filters handle failure.

## Feature map

| Area | What this chapter covers |
|---|---|
| Order | The full list of stages for one request |
| Middleware | The raw request and `next` |
| Guards | Authentication and authorization before the handler |
| Interceptors | Code around the handler |
| Pipes | Validation and transformation of arguments |
| Filters | Turning a throw into a response |
| Scopes | Global, controller and route registration order |
| Hosts | `ArgumentsHost` and `ExecutionContext` |
| Trace | One request from socket to response |

## The pipeline at a glance

The following diagram shows the normal path. Error paths are drawn separately so the main flow stays
readable.

```mermaid
flowchart TD
    A[Incoming request] --> B[Middleware]
    B --> C{Route matched?}
    C -->|No| D[404 response]
    C -->|Yes| E[Guards]
    E -->|Denied| F[Exception filter]
    E -->|Allowed| G[Interceptors before]
    G --> H[Pipes]
    H -->|Invalid| F
    H --> I[Controller]
    I --> J[Service]
    J --> K[Interceptors after]
    K --> L[Response]
    I -->|Throws| F
```

The exact order can be summarised as:

1. Middleware
2. Guards
3. Interceptors, before the handler
4. Pipes
5. Controller and service
6. Interceptors, after the handler
7. Exception filters, if anything threw

A filter is not a normal step in the happy path. It runs when an exception escapes one of the earlier
stages. The default filter already turns a `NotFoundException` into a `404`, but a custom filter can
change the response shape.

## Middleware

**Middleware** is the earliest application code that sees a request. It has the raw request, the raw
response and a `next` function. It can:

- read or change headers
- attach a request ID
- log the start of a request
- reject a request early
- end the response without calling the controller

It cannot use route parameters, because it runs before the router has selected a handler. It also
does not know about DTOs or validated data.

### Functional middleware

```ts title="src/common/request-id.middleware.ts"
import { randomUUID } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';

type RequestWithId = Request & { requestId?: string };

export function requestId(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  const requestWithId = request as RequestWithId;
  const id = request.header('x-request-id') ?? randomUUID();

  requestWithId.requestId = id;
  response.setHeader('x-request-id', id);
  next();
}
```

`requestId` is an Express middleware function. `randomUUID()` creates a unique ID when the client did
not send one. The response echoes the ID so a client can report it when something goes wrong.

`next()` is essential. It passes control to the next middleware or the router. If you forget it, the
request waits until it times out. If you send a response, do not call `next()` afterwards.

Register it globally in `main.ts`:

```ts title="src/main.ts (fragment)"
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { requestId } from './common/request-id.middleware';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(requestId);
  await app.listen(process.env.PORT ?? 3000);
}

bootstrap();
```

`app.use()` uses the underlying HTTP adapter, so the function receives Express request and response
objects. NestJS registers its body parser earlier, so `request.body` is available by the time route
handling begins.

### Class middleware

A class middleware can use dependency injection:

```ts title="src/common/logger.middleware.ts"
import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

@Injectable()
export class LoggerMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction) {
    const started = Date.now();

    response.on('finish', () => {
      console.log(
        `${request.method} ${request.originalUrl} ${response.statusCode} ${Date.now() - started}ms`,
      );
    });

    next();
  }
}
```

`response.on('finish', ...)` runs after the response has been sent. The middleware itself only starts
the timer and calls `next()`.

Register class middleware in a module:

```ts title="src/app.module.ts"
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { UsersController } from './users/users.controller';
import { LoggerMiddleware } from './common/logger.middleware';

@Module({
  controllers: [UsersController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(LoggerMiddleware).forRoutes(UsersController);
  }
}
```

`configure` is called when the module is initialized. `forRoutes(UsersController)` limits the
middleware to routes in that controller. You can also pass a path string or a route object.
Wildcard syntax depends on the HTTP adapter and can change, so [Chapter 08](controllers.md) owns
the route forms. Prefer a controller class or an explicit route object when you do not need a true
wildcard.

Middleware order is registration order. Global `app.use()` middleware runs before module middleware.
If the order matters, keep the setup in `main.ts` and document it.

## Guards

A **guard** answers one question: may this request continue? It runs after the route is matched and
before pipes and the handler. A guard is the right place for authentication, API keys, roles and
other access rules.

A guard implements `CanActivate` and returns a boolean, a promise of a boolean or an observable of a
boolean. `true` allows the request. `false` produces `403 Forbidden`. If the real problem is missing
authentication, throw `UnauthorizedException` so the client receives `401`.

```ts title="src/common/api-key.guard.ts"
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const key = request.header('x-api-key');

    if (!key || key !== process.env.API_KEY) {
      throw new UnauthorizedException('Missing or invalid API key');
    }

    return true;
  }
}
```

`context.switchToHttp()` selects the HTTP adapter. `getRequest<Request>()` gives the request a useful
type. The guard compares the header with an environment variable. In a real system, compare a hashed
key stored in the database and use a constant-time comparison for secrets.

Apply the guard to a controller or one route:

```ts title="src/reports/reports.controller.ts"
import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiKeyGuard } from '../common/api-key.guard';

@Controller('reports')
@UseGuards(ApiKeyGuard)
export class ReportsController {
  @Get()
  findAll() {
    return [];
  }
}
```

A method-level `@UseGuards()` adds to the controller guard. NestJS runs the controller guard first,
then the method guard. If you want to replace a guard rather than add another, restructure the route
or use metadata, as the role example in [Chapter 09](decorators.md) did.

### Guards and request data

A guard runs after body parsing but before validation. It can read `request.body`, but that body has
not been checked against a DTO yet. Do not make a security decision from an unvalidated field. Check
the token or identity in the guard, then let a pipe validate the body.

## Interceptors

An **interceptor** wraps the handler. It can run code before calling the handler, after the handler
returns, or both. It can also transform the result, measure time, add a cache or enforce a timeout.

Interceptors work with **observables** from RxJS. An observable is a stream of values. For an HTTP
handler, the stream usually emits one response value and completes. `next.handle()` returns that
stream.

```ts title="src/common/timing.interceptor.ts"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';

@Injectable()
export class TimingInterceptor implements NestInterceptor {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    const started = Date.now();

    return next.handle().pipe(
      tap(() => {
        const handler = context.getHandler().name;
        console.log(`${handler} took ${Date.now() - started}ms`);
      }),
    );
  }
}
```

`next.handle()` starts the handler. `pipe(tap(...))` adds a side effect that runs when the handler
emits its value. The interceptor returns the stream, so NestJS can subscribe and send the response.

A common mistake is to call `next.handle()` and forget to return it:

```ts title="src/common/bad.interceptor.ts (do not copy)"
intercept(context: ExecutionContext, next: CallHandler) {
  next.handle();
}
```

This starts the handler but returns `undefined`. NestJS has no stream to await, and the request can
hang or fail with an empty response.

### Transforming the response

Use `map` to change the value:

```ts title="src/common/envelope.interceptor.ts"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';

@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<{ data: unknown }> {
    return next.handle().pipe(map((data) => ({ data })));
  }
}
```

Every successful response now has a `data` field. This is convenient, but it changes the API
contract for every route it touches. Apply it deliberately and document it. A global envelope also
wraps file downloads and streaming responses, which may not be what you want.

### Handling errors

`catchError` can turn one error into another:

```ts title="src/common/timeout.interceptor.ts (fragment)"
return next.handle().pipe(
  timeout(5000),
  catchError(() => throwError(() => new RequestTimeoutException())),
);
```

`timeout(5000)` fails if the handler does not emit within five seconds. `throwError` creates a new
observable that throws the NestJS exception, which a filter can then format. [Chapter 18](interceptors.md) covers more
interceptor patterns, including caching and logging.

## Pipes

A **pipe** transforms or validates a value before the handler receives it. `ParseIntPipe` is the
smallest useful example: it turns the text `"42"` into the number `42`. A validation pipe checks a
DTO and throws `BadRequestException` when the data is wrong.

```ts title="src/common/trim.pipe.ts"
import {
  BadRequestException,
  Injectable,
  PipeTransform,
} from '@nestjs/common';

@Injectable()
export class TrimPipe implements PipeTransform {
  transform(value: unknown): string {
    if (typeof value !== 'string') {
      throw new BadRequestException('Expected a string');
    }

    return value.trim();
  }
}
```

Use it on one body field:

```ts title="src/reports/reports.controller.ts (fragment)"
@Post()
create(@Body('title', TrimPipe) title: string) {
  return { title };
}
```

`@Body('title')` selects one field. The pipe runs before the handler, so `title` is trimmed and
typed as a string. If the field is missing, the pipe receives `undefined` and throws a `400`.

Pipes can also be applied with `@UsePipes()` at controller or method level, or globally with
`app.useGlobalPipes()`. A parameter pipe is the most precise choice because it affects only the value
it decorates.

[Chapter 12](validation.md) builds a real `ValidationPipe` setup with `class-validator` and
`class-transformer`.

## Exception filters

An **exception filter** catches an exception and writes the response. NestJS has a default filter
that returns a JSON body with `statusCode`, `message` and `error`. A custom filter is useful when
your API needs one consistent error contract.

```ts title="src/common/http-exception.filter.ts"
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { Response } from 'express';

@Catch(HttpException)
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const status = exception.getStatus();

    response.status(status).json({
      statusCode: status,
      message: exception.message,
      timestamp: new Date().toISOString(),
    });
  }
}
```

`@Catch(HttpException)` limits the filter to HTTP exceptions. A `@Catch()` with no argument catches
everything, including programming errors. That can hide bugs if you turn every error into a generic
`500`. Log the original error, return a safe message to the client, and never include a stack trace
in production.

Apply it to a controller or method:

```ts title="src/reports/reports.controller.ts (fragment)"
@UseFilters(HttpExceptionFilter)
@Controller('reports')
export class ReportsController {}
```

Exception filters can be registered globally with `app.useGlobalFilters()` or with the `APP_FILTER`
provider. The provider form supports dependency injection, so it is usually better for a filter that
needs a logger.

## Registration scopes and order

Every stage can be registered at more than one level. The table answers one question: where should I
attach this behaviour?

| Stage | Global | Controller | Method |
|---|---|---|---|
| Middleware | `app.use()` or module `configure()` | Module route scope | No method decorator |
| Guard | `APP_GUARD` or `app.useGlobalGuards()` | `@UseGuards()` | `@UseGuards()` |
| Interceptor | `APP_INTERCEPTOR` or `app.useGlobalInterceptors()` | `@UseInterceptors()` | `@UseInterceptors()` |
| Pipe | `APP_PIPE` or `app.useGlobalPipes()` | `@UsePipes()` | `@UsePipes()` or a parameter pipe |
| Filter | `APP_FILTER` or `app.useGlobalFilters()` | `@UseFilters()` | `@UseFilters()` |

Global stages run before controller stages, and controller stages run before method stages during
the before phase. Interceptors unwind in reverse after the handler: the method interceptor finishes
first, then the controller interceptor, then the global interceptor.

The `APP_*` tokens are preferred for global guards, interceptors, pipes and filters because they are
providers. They can inject services and configuration. `app.useGlobalGuards(new ApiKeyGuard())` works
for a guard with no dependencies, but it bypasses the module injector.

```ts title="src/app.module.ts (global providers fragment)"
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';

@Module({
  providers: [
    { provide: APP_GUARD, useClass: ApiKeyGuard },
    { provide: APP_INTERCEPTOR, useClass: TimingInterceptor },
    { provide: APP_PIPE, useClass: ValidationPipe },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
```

The order of multiple global providers of the same type is their registration order. Keep that list
small. A global guard that rejects every request is easy to forget when a new route is added.

## `ArgumentsHost` and `ExecutionContext`

NestJS has two related context objects. An **arguments host** wraps the values a handler received and
knows which transport produced them. `ArgumentsHost` is the type an exception filter receives:

```ts
catch(exception: unknown, host: ArgumentsHost) {
  const response = host.switchToHttp().getResponse<Response>();
  // ...
}
```

An **execution context** extends the arguments host with the controller class and the handler method.
Guards and interceptors receive an `ExecutionContext`, which is why they can read metadata from
`context.getClass()` and `context.getHandler()`. A filter may receive only an `ArgumentsHost` because
an error can happen before a handler is chosen.

| Method | What it returns |
|---|---|
| `getType()` | `'http'`, `'ws'` or `'rpc'`, depending on the adapter. |
| `switchToHttp()` | An HTTP-specific context with `getRequest()` and `getResponse()`. |
| `switchToRpc()` | An RPC-specific context with `getData()` and `getContext()`. |
| `switchToWs()` | A WebSocket-specific context with `getClient()` and `getData()`. |
| `getHandler()` | The controller method being called. `ExecutionContext` only. |
| `getClass()` | The controller class. `ExecutionContext` only. |
| `getArgs()` | The raw arguments passed to the handler. |

The custom decorators in [Chapter 09](decorators.md) use the same objects. A guard reads the request through
`switchToHttp()`, while an interceptor also uses `getHandler()` to name the method in a log line. An
exception filter that must support several transports calls `getType()` first and then chooses the
matching `switchTo...` method.

## One request from start to finish

Consider `POST /reports` with an API key and a JSON body.

1. `requestId` middleware reads or creates `x-request-id` and adds it to the request and response.
2. NestJS parses the JSON body.
3. `ApiKeyGuard` checks the `x-api-key` header. A missing key produces `401`.
4. `TimingInterceptor` records the start time.
5. `ValidationPipe` checks the body against `CreateReportDto`. An invalid body produces `400`.
6. `ReportsController.create()` calls `ReportsService.create()`.
7. The service returns the created report.
8. `TimingInterceptor` logs the duration.
9. NestJS serialises the value as JSON and sends `201 Created`.
10. If any stage throws, `HttpExceptionFilter` formats the error and includes the request ID in the
    log.

The important point is that each stage has one job. The guard checks access, not the body shape. The
pipe checks the body shape, not permission. The controller calls the service, not the database. That
separation is what makes the pipeline understandable and testable.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Forgetting `next()` in middleware | The request hangs. | Call `next()` exactly once. |
| Thinking middleware can read route params | The router has not selected a handler yet. | Use a guard or controller parameter. |
| Returning `undefined` from a guard | NestJS treats it as a denial. | Return a boolean or throw an exception. |
| Using `false` for a missing token | The client receives `403` instead of `401`. | Throw `UnauthorizedException`. |
| Forgetting to return `next.handle()` | The response stream never completes. | `return next.handle().pipe(...)`. |
| Applying a response envelope globally | Downloads and streams break. | Limit it to JSON routes. |
| Exposing stack traces in a filter | Attackers learn internal details. | Log privately, return a safe message. |
| Registering every stage globally | Debugging becomes hard. | Use the narrowest scope that works. |
| Assuming guards see validated data | Guards run before pipes. | Validate in a pipe before using the value. |
| Making a global provider request-scoped | Every request pays for a new instance tree. | Keep global infrastructure singleton. |

## Practice

!!! example "Exercise 11.1: Trace a request"

    Add a request ID middleware and a timing interceptor. Send one request and write down the order
    of the log lines. Then add an invalid body and explain which stages ran before the `400`.

!!! example "Exercise 11.2: Protect one route"

    Write an `ApiKeyGuard` that reads `x-api-key` and throws `UnauthorizedException` when the key is
    missing or wrong. Apply it to one controller. What status does the client receive, and why is it
    not `403`?

!!! example "Exercise 11.3: Change the error contract"

    Write an exception filter that returns `{ error: { code, message, requestId } }`. Use a request
    ID from the request object. Test it with a route that throws `NotFoundException` and one that
    throws a normal `Error`. What should the second route return in production?

## Summary

- Middleware runs first and works with the raw request. It must call `next()`.
- Guards run after routing and decide whether the request may continue.
- Interceptors wrap the handler with observables and can time, transform or cache the result.
- Pipes transform or validate values before the handler receives them.
- Filters turn exceptions into responses and should never leak internal details.
- A filter receives `ArgumentsHost`; guards and interceptors receive the richer `ExecutionContext`.
- The before phase runs from global to controller to method. Interceptors finish in reverse order.
- `APP_GUARD`, `APP_INTERCEPTOR`, `APP_PIPE` and `APP_FILTER` register global providers with
  dependency injection.
- Each stage should have one job. That separation keeps the pipeline predictable.

## Related chapters

- Previous: [Providers and DI](providers.md)
- Next: [Validation](validation.md)
- Decorators and metadata: [Decorators](decorators.md)
- Providers and scopes: [Providers and DI](providers.md)
- Validation in depth: [Validation](validation.md)
- Guards and authentication: [Guards](guards.md)
- Interceptors in depth: [Interceptors](interceptors.md)
