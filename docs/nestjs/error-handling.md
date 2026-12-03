# Error Handling

An error is not just a failed request. It is a message to three different readers:

- The client needs to know what went wrong and whether retrying will help.
- The developer needs enough context to reproduce the problem.
- The operator needs a correlation id to find the matching log entry.

A stack trace helps the developer but leaks implementation details to the client. A vague
`500 Internal Server Error` protects the server but makes the client impossible to debug. This
chapter builds one consistent error contract and shows where each kind of error should be caught.

## What you will learn

- How NestJS turns a thrown exception into an HTTP response
- Which built-in exception class fits which failure
- How to add a stable application error code
- How to write an exception filter
- How to log server errors without exposing them
- How validation errors fit the same contract
- How to handle database and asynchronous errors
- How to test an error response

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Exception** | A value thrown when an operation cannot continue. |
| **HTTP exception** | An exception that carries an HTTP status code and a response body. |
| **Exception filter** | A NestJS class that catches exceptions and writes the response. |
| **Error contract** | The shape clients can rely on for every error response. |
| **Error code** | A stable machine-readable string such as `EMAIL_TAKEN`. |
| **Correlation id** | An id attached to a request so logs and responses can be matched. |
| **Leak** | Accidentally exposing a stack trace, SQL query or private field. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Defaults | What NestJS returns when a handler throws |
| Exceptions | Built-in classes and a custom exception with a code |
| Contract | One error shape for every endpoint |
| Filters | Writing, injecting and scoping an exception filter |
| Contexts | HTTP, RPC and WebSocket errors |
| Edge cases | Validation, async errors, database errors, middleware |
| Testing | Filter unit tests and end-to-end error assertions |

## The default behaviour

NestJS already has a built-in exception layer. When a controller or service throws an
`HttpException`, NestJS reads its status and response body and sends them to the client.

```ts title="src/reports/reports.service.ts (fragment)"
import { Injectable, NotFoundException } from '@nestjs/common';

@Injectable()
export class ReportsService {
  async findOne(id: string) {
    const report = await this.reports.findById(id);

    if (!report) {
      throw new NotFoundException(`Report ${id} was not found`);
    }

    return report;
  }
}
```

A request for a missing report returns:

```json
{
  "statusCode": 404,
  "message": "Report rep_404 was not found",
  "error": "Not Found"
}
```

The status is `404`, the response is JSON, and the controller does not need a `try/catch`. NestJS
catches the exception after the controller method rejects.

If the service throws a plain `Error` instead, NestJS treats it as an unknown failure and returns
`500 Internal Server Error`. The default filter does not send the error message or stack to the
client. That is the correct default for production.

## Built-in exceptions

NestJS exports a class for every common HTTP status. Use the most specific one that tells the truth.

| Exception | Status | Use it when |
|---|---:|---|
| `BadRequestException` | 400 | The request is malformed or fails a business rule. |
| `UnauthorizedException` | 401 | The client has not authenticated. |
| `ForbiddenException` | 403 | The client is authenticated but not allowed. |
| `NotFoundException` | 404 | The route or record does not exist. |
| `ConflictException` | 409 | The request conflicts with current state, such as a duplicate email. |
| `UnprocessableEntityException` | 422 | The syntax is valid but the meaning cannot be processed. |
| `TooManyRequestsException` | 429 | A rate limit was exceeded. |
| `InternalServerErrorException` | 500 | An unexpected server failure occurred. |
| `ServiceUnavailableException` | 503 | A dependency is temporarily unavailable. |

`400` and `422` overlap. Pick one convention for business validation and use it consistently. Many
NestJS projects use `400` for DTO validation and `409` for duplicate state, leaving `422` for
semantic rules that cannot be expressed as field validation.

Do not use `404` to hide an authorization failure if the client already knows the record exists.
Use `403` when the identity is known but lacks permission. [Chapter 17](guards.md) covers guards in detail.

## A custom exception with a code

An HTTP status is not enough for a client that needs to branch. A stable code is easier to translate
and document than an English message.

```ts title="src/users/exceptions/email-taken.exception.ts"
import { ConflictException } from '@nestjs/common';

export class EmailTakenException extends ConflictException {
  constructor() {
    super({
      code: 'EMAIL_TAKEN',
      message: 'An account with this email already exists',
    });
  }
}
```

The service throws it like any other exception:

```ts title="src/users/users.service.ts (fragment)"
import { EmailTakenException } from './exceptions/email-taken.exception';

async create(input: CreateUserDto) {
  const existing = await this.users.findByEmail(input.email);

  if (existing) {
    throw new EmailTakenException();
  }

  return this.users.create(input);
}
```

`ConflictException` extends `HttpException`. Its constructor accepts either a string or a response
object. The object becomes the response body, so the client receives the `code` field.

Keep codes stable and uppercase. A code such as `EMAIL_TAKEN` is part of the API contract. Changing
it is a breaking change. Do not use a database error code directly; map it to a domain code in one
place.

## One error contract

A consistent contract makes every endpoint easier to consume. This book uses:

```json
{
  "error": {
    "statusCode": 409,
    "code": "EMAIL_TAKEN",
    "message": "An account with this email already exists",
    "requestId": "req_01H..."
  }
}
```

The fields have distinct jobs:

- `statusCode` repeats the HTTP status for clients that only read the body.
- `code` is the stable application reason.
- `message` is safe for a human to read.
- `requestId` connects the response to server logs.

The response must not contain `stack`, `sql`, `query`, `password`, tokens or internal ids that the
client is not allowed to see. A validation error can add a `details` array, but keep the top-level
shape the same.

## Writing an exception filter

A global filter is the best place to enforce one shape. The filter catches exceptions that escape
controllers, guards, pipes and interceptors.

```ts title="src/common/filters/all-exceptions.filter.ts"
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request & { requestId?: string }>();

    const isHttpException = exception instanceof HttpException;
    const status = isHttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    const payload = isHttpException ? exception.getResponse() : null;

    const message =
      typeof payload === 'string'
        ? payload
        : payload &&
            typeof payload === 'object' &&
            'message' in payload
          ? payload.message
          : 'Internal server error';

    const code =
      payload &&
      typeof payload === 'object' &&
      'code' in payload &&
      typeof payload.code === 'string'
        ? payload.code
        : (HttpStatus[status] ?? 'ERROR');

    if (status >= 500) {
      const detail =
        exception instanceof Error ? exception.stack : String(exception);
      this.logger.error(detail);
    }

    response.status(status).json({
      error: {
        statusCode: status,
        code,
        message,
        requestId: request.requestId ?? null,
      },
    });
  }
}
```

Read the filter in four steps:

1. `host.switchToHttp()` gets the HTTP request and response.
2. `instanceof HttpException` separates expected client errors from unknown failures.
3. A plain error becomes `500`, and its details are logged instead of returned.
4. The filter writes one response shape for every failure.

`HttpStatus[status]` uses the numeric enum's reverse mapping, so `404` becomes `NOT_FOUND`. That is
a useful default code, but a domain-specific code is better when the client needs to branch.

Register the filter globally:

```ts title="src/app.module.ts (fragment)"
import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

@Module({
  providers: [
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule {}
```

`APP_FILTER` works with dependency injection and applies to the whole application. The alternative
is:

```ts title="src/main.ts (fragment)"
app.useGlobalFilters(new AllExceptionsFilter());
```

Use one registration style. If the filter needs services, `APP_FILTER` is usually easier because Nest
constructs it inside the module context.

## Error headers and retry hints

Some failures need a response header as well as a body. A `401` should tell the client which
authentication scheme is accepted:

```http
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="book-api"
```

A `429` or `503` can include `Retry-After` so a client knows when to try again:

```http
HTTP/1.1 503 Service Unavailable
Retry-After: 30
```

Set these headers in the filter when the status is known, or in the exception object when the
response is first created. Do not put a retry time in the message only; clients and proxies read the
header. Only send `Retry-After` when the server has a real estimate. A guessed value causes clients
to hammer the API at the wrong time.

A `405 Method Not Allowed` response should include an `Allow` header listing the methods the route
supports. NestJS does not add it automatically for every custom route, so check the response if the
API exposes method-specific behaviour.

## HTTP, RPC and WebSocket contexts

An exception filter receives an `ArgumentsHost`, not always an HTTP response. The same application
can expose HTTP controllers, RPC handlers and WebSocket gateways. A filter that calls
`host.switchToHttp()` unconditionally will fail in a non-HTTP context.

Check the context type first, or register separate filters for each transport:

```ts title="src/common/filters/transport-aware.filter.ts (fragment)"
if (host.getType() === 'http') {
  const response = host.switchToHttp().getResponse<Response>();
  response.status(500).json({ error: 'Internal server error' });
  return;
}

if (host.getType() === 'ws') {
  const client = host.switchToWs().getClient();
  client.emit('exception', { message: 'Internal server error' });
  return;
}

// Handle RPC or rethrow for another filter.
```

Most applications keep the global filter HTTP-only and use gateway filters for WebSocket errors.
The important rule is to know which transport the filter is handling before reading a response.

A filter can be narrower:

```ts title="src/common/filters/http-exception.filter.ts"
@Catch(HttpException)
export class HttpExceptionFilter implements ExceptionFilter {
  // ...
}
```

`@Catch()` with no arguments catches everything. `@Catch(HttpException)` catches only HTTP
exceptions. A narrower filter is useful when a global filter handles unknown errors and a local filter
handles one feature's special response.

Filters can be scoped to a controller or a route:

```ts title="src/reports/reports.controller.ts (fragment)"
@UseFilters(new HttpExceptionFilter())
@Controller('reports')
export class ReportsController {}
```

Use a route filter only when the endpoint truly needs a different contract. Many different error
shapes make the API harder to learn.

## Validation errors

The global `ValidationPipe` from [Chapter 12](validation.md) throws a `BadRequestException` with a `message` array.
The filter above preserves that array, so a client receives field errors in the same envelope:

```json
{
  "error": {
    "statusCode": 400,
    "code": "BAD_REQUEST",
    "message": [
      "title must be a string",
      "title should not be empty"
    ],
    "requestId": "req_01H..."
  }
}
```

That is acceptable. If the product needs field names, add a `details` array with `field` and
`message` entries. Do not parse the human message to find the field. A custom validation exception
factory can produce structured details at the source, where the constraint metadata is available.

The filter should not turn every `400` into a `500`. A validation failure is an expected client error.
Log it only if the rate or pattern matters for operations.

## Asynchronous errors

A rejected promise propagates to NestJS just like a thrown exception:

```ts title="src/reports/reports.service.ts (fragment)"
async publish(id: string) {
  const report = await this.reports.findById(id);

  if (!report) {
    throw new NotFoundException('Report not found');
  }

  await this.reports.publish(id);
  return this.reports.findById(id);
}
```

Do not wrap every call in `try/catch` just to rethrow. Catch only when you can add meaning, translate
a dependency error, or perform cleanup. Otherwise let the exception reach the filter.

In an interceptor, an RxJS error is handled with `catchError`:

```ts title="src/common/interceptors/errors.interceptor.ts (fragment)"
import { catchError, throwError } from 'rxjs';

return next.handle().pipe(
  catchError((error: unknown) => {
    return throwError(() => error);
  }),
);
```

Rethrowing the same error adds no value. Translate it or log it with context, then rethrow.

## Database errors

Database clients throw their own error classes. Do not let those classes define the public API.
Translate known cases in the repository or service:

- A unique constraint becomes `ConflictException`.
- A missing row becomes `NotFoundException`.
- A foreign key violation becomes `BadRequestException` or `ConflictException`, depending on the
  product rule.
- A connection failure becomes `ServiceUnavailableException` only when retrying may help.
- Everything else becomes a logged `500`.

Prisma and TypeORM have different error shapes. Chapters 21 and 22 show the mapping for each. The
important rule is the same: one place maps infrastructure errors to application errors.

Do not return the database message. It may include table names, column names, SQL fragments or
values from another user's record.

## Errors in middleware

Middleware runs before guards, pipes and controllers. It works with the raw request and response, so
it does not use the same `ArgumentsHost` flow as a controller filter. If middleware calls
`next(error)`, handle it with Express error middleware registered after the routes. Test this path
explicitly; a global Nest filter is not a substitute for every adapter-level error.

Keep middleware small. Authentication and authorization belong in guards, where the route metadata
and NestJS execution context are available. [Chapter 15](middleware.md) covers middleware in detail.

## Error status versus error message

The status code says what kind of failure happened. The message explains this instance. Do not put
the status in the message and do not make clients parse English.

| Situation | Status | Code example |
|---|---:|---|
| Required field is missing | 400 | `VALIDATION_FAILED` |
| Bearer token is missing or invalid | 401 | `UNAUTHENTICATED` |
| User lacks the required role | 403 | `FORBIDDEN` |
| Report id does not exist | 404 | `REPORT_NOT_FOUND` |
| Email is already registered | 409 | `EMAIL_TAKEN` |
| Rate limit exceeded | 429 | `RATE_LIMITED` |
| Unexpected exception | 500 | `INTERNAL_ERROR` |
| Dependency is down | 503 | `SERVICE_UNAVAILABLE` |

A stable code lets a mobile app show a localized message without matching the server's wording. The
server message remains useful for logs, support and developers.

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Throwing `new Error('Not found')` for a missing record | The client receives `500`. | Throw `NotFoundException`. |
| Returning the stack trace | Internal paths and package versions leak. | Log the stack, return a safe message. |
| Catching every error and returning `400` | Real server bugs look like client mistakes. | Preserve `HttpException` statuses and map unknown errors to `500`. |
| Using one global message for every failure | Clients cannot tell what to fix. | Use specific codes and safe messages. |
| Logging only the message | The stack and request context are lost. | Log the error object and request id. |
| Returning a database error verbatim | Schema and values leak. | Translate at the repository boundary. |
| Adding a filter for every controller | The API has many incompatible shapes. | Use one global contract and rare local exceptions. |
| Forgetting to register the filter | The default NestJS shape is returned. | Use `APP_FILTER` or `useGlobalFilters`. |
| Throwing inside a `catch` without preserving the cause | Debugging loses the original failure. | Log or attach the cause before translating. |
| Treating an empty list as `404` | Clients think the collection is missing. | Return `200` with `data: []`. |
| Ignoring `WWW-Authenticate` or `Retry-After` | Clients cannot recover correctly. | Add the header that matches the failure. |
| Using an HTTP filter for a WebSocket gateway | The filter crashes while reading an HTTP response. | Check the transport or use a gateway filter. |

## Testing an error filter

A filter can be tested without starting an HTTP server. Build a fake `ArgumentsHost` whose response
records the status and body:

```ts title="test/all-exceptions.filter.spec.ts"
import { ArgumentsHost, NotFoundException } from '@nestjs/common';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';

it('turns a NotFoundException into the error contract', () => {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ requestId: 'req_01' }),
    }),
  } as unknown as ArgumentsHost;

  new AllExceptionsFilter().catch(
    new NotFoundException('Report not found'),
    host,
  );

  expect(status).toHaveBeenCalledWith(404);
  expect(json).toHaveBeenCalledWith({
    error: expect.objectContaining({
      statusCode: 404,
      code: 'NOT_FOUND',
      requestId: 'req_01',
    }),
  });
});
```

Test an unknown `Error` separately and assert that the body is safe and the logger received the
stack. A filter test is fast, and it catches a broken contract before an end-to-end test does.

## Practice

!!! example "Exercise 14.1: Add a domain error"

    Create a `ReportAlreadyPublishedException` with status `409` and code `REPORT_ALREADY_PUBLISHED`.
    Throw it when a publish operation runs twice. What should the client do differently from a
    `404` response?

!!! example "Exercise 14.2: Protect a stack trace"

    Make a controller throw a plain `Error` in development. Confirm that the client receives a safe
    `500` response while the server log contains the stack. Then add a request id and include it in
    both the log and the response.

!!! example "Exercise 14.3: Design a validation error"

    Change the validation response to include `details: [{ field, message }]`. Keep the top-level
    `error` object unchanged. Why is it better to build the details where validation runs instead of
    splitting the message string in the filter?

## Summary

- Throw an `HttpException` subclass for expected client failures.
- Let unexpected errors become `500`, and log their details on the server.
- Use stable error codes, not just English messages.
- A global exception filter gives every endpoint the same error shape.
- Preserve validation messages and add field details at the source when needed.
- Translate database errors at the repository boundary.
- Middleware errors need adapter-level handling and explicit tests.

## Related chapters

- Previous: [Requests and Responses](requests-responses.md)
- Next: [Middleware](middleware.md)
- Validation errors: [Validation](validation.md)
- Guards and authorization: [Guards](guards.md)
- Interceptors and RxJS errors: [Interceptors](interceptors.md)
