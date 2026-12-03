# Interceptors

An interceptor wraps the route handler. It can run code before the handler, change the value the
handler returns, react after the response succeeds, or translate an error. It is the right layer for
cross-cutting response logic: timing, envelopes, serialization, caching and timeouts.

Interceptors use RxJS observables. You do not need to be an RxJS expert, but you do need to return the
observable and understand that the response is a stream that can be transformed.

## What you will learn

- What `NestInterceptor` does
- How `next.handle()` represents the handler
- How to add timing and logging
- How to wrap responses in a consistent envelope
- How to handle timeouts and errors
- How interceptor order works
- When to use a built-in interceptor
- How to test an interceptor

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Interceptor** | A class that wraps the handler and can transform its result. |
| **`CallHandler`** | The object whose `handle()` starts the route handler. |
| **Observable** | A stream of values that can be transformed with RxJS operators. |
| **Operator** | A function such as `map`, `tap` or `catchError` that changes a stream. |
| **Envelope** | A wrapper around the real response, such as `{ data: ... }`. |
| **Side effect** | Work that happens without changing the stream value, such as logging. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Contract | `intercept`, `next.handle()` and the RxJS observable it returns |
| Shape | Code before and after the handler, response mapping and envelopes |
| Timeouts | Bounding a handler and cleaning up when it fails |
| Errors | Translating an error and rethrowing it |
| Order | Global, controller and route registration |
| Built-ins | The interceptors NestJS ships and when to use them |
| Testing | Unit tests and end-to-end response checks |

## The interceptor contract

An interceptor implements `NestInterceptor`:

```ts title="src/common/interceptors/timing.interceptor.ts"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Request } from 'express';
import { Observable, finalize } from 'rxjs';

@Injectable()
export class TimingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(TimingInterceptor.name);

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const startedAt = Date.now();

    return next.handle().pipe(
      finalize(() => {
        const duration = Date.now() - startedAt;
        this.logger.log(
          `${request.method} ${request.url} ${duration}ms`,
        );
      }),
    );
  }
}
```

`intercept` must return an observable. `next.handle()` starts the route handler and returns its
result as a stream. `finalize` runs whether the handler succeeds or fails, which makes it a good place
to stop a timer.

If `intercept` forgets to return `next.handle()`, the request hangs. If it returns a promise instead
of an observable, NestJS cannot complete the stream. Keep the return type honest.

## Before and after

An interceptor can do work on both sides:

```ts title="src/common/interceptors/audit.interceptor.ts"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Request } from 'express';
import { Observable, tap } from 'rxjs';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();

    return next.handle().pipe(
      tap(() => {
        this.audit.record({
          method: request.method,
          path: request.url,
          at: new Date(),
        });
      }),
    );
  }
}
```

`tap` performs a side effect and passes the original value through. Use `map` when you want to change
the value. A common bug is using `tap` to build a response envelope; the controller still receives
the original value.

## A response envelope

An envelope gives every successful response the same outer shape:

```ts title="src/common/interceptors/response.interceptor.ts"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';

export type ApiResponse<T> = {
  data: T;
};

@Injectable()
export class ResponseInterceptor<T>
  implements NestInterceptor<T, ApiResponse<T>>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ApiResponse<T>> {
    return next.handle().pipe(
      map((data) => ({ data })),
    );
  }
}
```

Register it globally:

```ts title="src/app.module.ts (fragment)"
import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';

@Module({
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseInterceptor,
    },
  ],
})
export class AppModule {}
```

Now a controller that returns a report produces:

```json
{
  "data": {
    "id": "rep_01",
    "title": "Monthly report"
  }
}
```

An envelope is a product decision, not a requirement. If you add one, apply it consistently and
update the error contract, pagination shape and OpenAPI documentation. A list response inside an
envelope can become `{ data: { data: [...], meta: {...} } }`, which is confusing. Choose names that
make the nesting obvious.

### Streams and downloads

Not every response is JSON. A controller can return a `StreamableFile` for a download or a large
generated file. A global envelope that wraps every value can turn the file into an object or buffer
it in memory.

```ts title="src/reports/reports.controller.ts (fragment)"
import { StreamableFile } from '@nestjs/common';

@Get(':id/download')
download(@Param('id') id: string): StreamableFile {
  return new StreamableFile(this.reports.openStream(id));
}
```

If the API has both JSON and file endpoints, scope the envelope to JSON controllers or make the
interceptor skip `StreamableFile`. Do not read a large stream into a string, then map it. [Chapter 35](../realtime/streaming.md)
covers streaming responses and [Chapter 36](../realtime/file-uploads.md) covers file downloads.

Interceptors do not wrap errors by default. If the handler throws, the error bypasses `map` and goes
to the exception filter. Use `catchError` if the interceptor must translate an error before the
filter sees it.

## Timeouts

A slow dependency can hold a request open indefinitely. Add a timeout at the boundary where the
waiting is acceptable:

```ts title="src/common/interceptors/timeout.interceptor.ts"
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  RequestTimeoutException,
} from '@nestjs/common';
import {
  Observable,
  TimeoutError,
  catchError,
  throwError,
  timeout,
} from 'rxjs';

@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next.handle().pipe(
      timeout(5_000),
      catchError((error: unknown) => {
        if (error instanceof TimeoutError) {
          return throwError(
            () => new RequestTimeoutException('The request took too long'),
          );
        }

        return throwError(() => error);
      }),
    );
  }
}
```

`timeout(5_000)` fails if no value arrives within five seconds. The HTTP request may still be running
in the database or an external service; a timeout only stops waiting, it does not cancel every
downstream operation. Choose the timeout based on the endpoint, not one global value for a slow report
and a fast health check.

NestJS also provides a `TimeoutInterceptor` in `@nestjs/core` for simple cases. A custom interceptor
is useful when the timeout must produce a specific error code.

## Error translation

`catchError` can translate infrastructure errors into application errors:

```ts title="src/common/interceptors/database-error.interceptor.ts (fragment)"
import { BadRequestException } from '@nestjs/common';
import { catchError, throwError } from 'rxjs';

return next.handle().pipe(
  catchError((error: unknown) => {
    if (isUniqueConstraintError(error)) {
      return throwError(
        () => new BadRequestException('That value is already in use'),
      );
    }

    return throwError(() => error);
  }),
);
```

`isUniqueConstraintError` is a small type guard for the database client. Keep the mapping in one
place. Do not turn every database error into `400`; unknown failures should remain `500` and be
logged by the global filter.

An interceptor that catches and swallows an error leaves the request without a response. Always
rethrow or return a valid replacement.

## Interceptor order

Interceptors form a chain. The first interceptor wraps the second, which wraps the handler:

```text
first before
  second before
    controller
  second after
first after
```

Register order matters:

```ts title="src/reports/reports.controller.ts (fragment)"
@UseInterceptors(TimingInterceptor, ResponseInterceptor)
@Controller('reports')
export class ReportsController {}
```

The timing interceptor starts before the response interceptor and finishes after it. If you reverse
the order, the timing point moves. For logging, this usually does not matter; for authorization,
caching or envelope logic, it does.

Global interceptors run before controller and method interceptors. A global response envelope wraps
a method-level envelope if both are registered. Avoid two interceptors that both transform the same
response; the result is hard to predict and harder to document.

## Registration and scope

Interceptors can be attached at three levels:

| Scope | Registration | Best for |
|---|---|---|
| Method | `@UseInterceptors(Interceptor)` | One route that needs special mapping |
| Controller | `@UseInterceptors(Interceptor)` on the class | One feature's response policy |
| Global | `APP_INTERCEPTOR` provider | Timing, envelopes and tracing for the whole API |

Use a global interceptor for concerns that must be consistent everywhere. Use a method or controller
interceptor when only one endpoint has a different response shape. A global envelope plus a local
envelope creates nested data and a confusing API.

Interceptors can inject services from their module, just like providers. A singleton interceptor is
shared by all requests; keep request-specific values in local variables or on the request object. If
the interceptor must be request-scoped, understand that NestJS creates an instance per request and
that this has a cost.

## Built-in interceptors

NestJS provides several interceptors:

| Interceptor | Purpose |
|---|---|
| `ClassSerializerInterceptor` | Applies `class-transformer` decorators such as `@Exclude()`. |
| `CacheInterceptor` | Serves cached responses when the cache manager is configured. |
| `TimeoutInterceptor` | Fails a request after a fixed duration. |

`ClassSerializerInterceptor` is covered with response DTOs in [Chapter 12](validation.md). `CacheInterceptor` needs a
cache store such as Redis and is covered with caching in [Chapter 30](../infrastructure/redis-caching.md). Do not build a global in-memory
cache in an interceptor; a process restart loses it, and multiple instances do not share it.

`@UseInterceptors(ClassSerializerInterceptor)` applies serialization to one controller or route. A
global registration applies it everywhere. If the API returns plain objects instead of DTO instances,
the serializer has nothing to transform.

## Accessing the request

`ExecutionContext` gives the interceptor access to the handler, class and HTTP objects:

```ts title="src/common/interceptors/request-context.interceptor.ts (fragment)"
import { Request, Response } from 'express';

const request = context.switchToHttp().getRequest<Request>();
const response = context.switchToHttp().getResponse<Response>();
const handler = context.getHandler();
```

Use the request for user id, request id and timing. Use the handler for metadata such as a route name.
Do not store request-specific data on a singleton interceptor field. A singleton is shared by all
requests, so one request would overwrite another. Keep request state in local variables or on the
request object.

If the interceptor needs request-scoped dependencies, mark it request-scoped. That creates a new
instance per request and has a performance cost. Prefer local variables when possible.

## Testing an interceptor

An interceptor can be tested with an observable handler and `lastValueFrom`:

```ts title="test/response.interceptor.spec.ts"
import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor';

it('wraps the handler result', async () => {
  const interceptor = new ResponseInterceptor<{ id: string }>();
  const next: CallHandler = {
    handle: () => of({ id: 'rep_01' }),
  };

  const result = await lastValueFrom(
    interceptor.intercept({} as ExecutionContext, next),
  );

  expect(result).toEqual({ data: { id: 'rep_01' } });
});
```

Test a failing handler with `throwError` and assert that the error is translated or rethrown. Test
ordering when two interceptors depend on each other. A unit test does not need a real HTTP server.

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Not returning `next.handle()` | The request hangs. | Return the observable. |
| Returning a promise from `intercept` | NestJS cannot complete the observable. | Return an observable. |
| Using `tap` to change the response | The original value is returned. | Use `map`. |
| Catching an error without rethrowing | The client waits forever. | Rethrow or return a valid value. |
| Adding two response envelopes | The payload is nested twice. | Keep one global envelope. |
| Storing request data on a singleton field | Requests overwrite each other. | Use local variables or `request`. |
| Logging tokens or bodies | Secrets enter logs. | Log only safe metadata. |
| Assuming a timeout cancels the database | Work continues after the client stops waiting. | Add cancellation or idempotency where needed. |
| Applying a cache without a shared store | Different instances return different data. | Use a shared cache and clear it on writes. |

## Practice

!!! example "Exercise 18.1: Measure a route"

    Add `TimingInterceptor` to one controller. Log the method, path and duration. Trigger a successful
    request and a validation failure. Does `finalize` run for both? Why?

!!! example "Exercise 18.2: Add a timeout"

    Add a five-second timeout to a report endpoint. Simulate a slow service with `delay(6000)`. What
    status and error code does the client receive? Does the service stop working when the client
    disconnects?

!!! example "Exercise 18.3: Choose the envelope"

    Compare a bare response with `{ data: ... }`. Update the list endpoint and the error filter so the
    outer shapes are consistent. What changes in the OpenAPI schema?

## Summary

- An interceptor wraps the route handler and transforms its observable result.
- Return `next.handle()` and use `map` to change values and `tap` for side effects.
- `finalize` runs on success and failure, which is useful for timing.
- Use `catchError` to translate errors and always rethrow unknown errors.
- Interceptor order determines which wrapper runs first and which response shape wins.
- Use built-in serialization and caching interceptors instead of rebuilding them.
- Keep request state local; a singleton interceptor is shared across requests.
- Test success, failure and ordering with observable handlers.

## Related chapters

- Previous: [Guards](guards.md)
- Next: [Swagger and OpenAPI](swagger.md)
- Response serialization: [Validation](validation.md)
- Error handling: [Error Handling](error-handling.md)
- Request lifecycle: [Request Lifecycle](lifecycle.md)
- Caching: [Chapter 30](../infrastructure/redis-caching.md)
