# Middleware

Middleware is the first code that sees a request after the HTTP adapter accepts it. It can inspect
headers, attach a request id, start a timer, log the final status, or reject a request before it
reaches a controller. It is powerful because it is early, and dangerous for the same reason: it does
not know which route will eventually handle the request.

This chapter shows where middleware belongs, how to write functional and class middleware, and how
to avoid the mistakes that make requests hang or bypass NestJS features.

## What you will learn

- What middleware is and what it is not
- How to write functional and class middleware
- How dependency injection and async middleware work
- How to target controllers, paths, methods and exclusions
- The difference between global and module middleware
- How ordering and the request lifecycle affect behaviour
- How body parsers, limits and raw bodies work
- Where CORS and preflight middleware attach, and which chapter owns the policy
- Where security headers, compression, cookies, sessions and static files attach
- How proxy trust changes the client address and secure cookies
- How to keep request-scoped context without global variables
- How Express and Fastify differ at the middleware boundary
- How middleware errors, testing, security and performance work

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Middleware** | A function that runs before route handling and can change the request or response. |
| **`next`** | The function that passes control to the next handler. |
| **Request id** | A unique value attached to one request for tracing. |
| **Correlation id** | An id shared by services working on the same request. |
| **Route group** | A controller or path that middleware is configured to cover. |
| **Raw body** | The unparsed request body, needed for signature checks. |
| **Body parser** | Middleware that reads bytes and turns JSON, form data or text into `request.body`. |
| **CORS** | Browser rules that decide which origins may call the API. |
| **Preflight** | An `OPTIONS` request a browser sends before some cross-origin requests. |
| **Proxy** | A server between the client and the application, such as Nginx or a load balancer. |
| **Adapter** | The HTTP integration, such as Express, Fastify or the Node adapter. |
| **`res.locals`** | A per-response object for values shared inside one request. |
| **Static asset** | A file served directly, such as an image, CSS file or font. |

## Feature map

Middleware is a category, not one function. A complete middleware chapter has to answer the
questions a real application asks. This table is the inventory for the rest of the page.

| Area | What this chapter covers |
|---|---|
| Writing middleware | Functional functions, classes, dependency injection, async work |
| Registration | Global `app.use`, module `configure`, controllers, paths, methods, exclusions |
| Ordering | Global versus module order, multiple middleware, guards and body parsers |
| Request bodies | JSON, URL encoded, text, raw, size limits and raw body signatures |
| Browser traffic | Where CORS and preflight middleware attach, and which chapter owns the policy |
| Response concerns | Where security headers, compression, cookies and static file middleware attach |
| Network context | How proxy trust changes the client address and protocol |
| Request state | Request ids, `res.locals`, correlation ids and async context |
| Adapters | Express, Fastify, raw request objects and helper differences |
| Failure | `next(error)`, headers already sent and adapter error handlers |
| Testing | Unit tests for functions and classes, plus an HTTP integration test |
| Production | Performance, body limits, log safety and security boundaries |

The sections below explain the rows in the order a request meets them.

## Where middleware runs

The request pipeline from [Chapter 11](lifecycle.md) is:

```text
request
  -> middleware
  -> guards
  -> interceptors (before)
  -> pipes
  -> controller
  -> service
  -> interceptors (after)
  -> exception filter, if something failed
  -> response
```

Middleware runs before NestJS knows which controller method will handle the request. It cannot read
route parameters reliably, it does not run guards, and it does not use the NestJS parameter
decorators. It works with the adapter's `Request` and `Response` objects.

Use middleware for concerns that apply to a whole route group:

- Assign a request id.
- Record request start and finish times.
- Add security headers.
- Log the method, path and status.
- Reject malformed content types before the controller runs.

Use guards for authentication and authorization. Use interceptors for response shaping and
cross-cutting logic that needs the handler context. Use pipes for validation and transformation.
Middleware is the wrong place for all three.

| Layer | Knows the route? | Knows the handler? | Best for |
|---|---|---|---|
| Middleware | Partly, from its configured path | No | Request ids, logging, headers, body limits |
| Guard | Yes | Yes | Authentication and authorization |
| Interceptor | Yes | Yes | Response mapping, timing, caching |
| Pipe | Yes | Yes | Validation and transformation |
| Filter | Yes, after a failure | Yes | Error responses and logging |

Middleware is HTTP-only in a NestJS application. It does not wrap WebSocket gateways, and it does
not run for messages delivered through an RPC transport. Use gateway guards, interceptors and pipes
for those transports. A middleware that assumes every request has an Express `Request` will fail in
an application that also uses WebSockets or a different adapter.

The table also explains why authentication does not belong here. Middleware can read a header, but
it cannot reliably use route metadata such as `@Roles('admin')` or the final validated body. A guard
is designed for that decision.

## Functional middleware

A functional middleware is a plain function. It is easy to test and has no dependencies.

```ts title="src/common/middleware/request-id.middleware.ts"
import { randomUUID } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';

export function requestId(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const incoming = request.header('x-request-id');
  const id = incoming && incoming.length <= 100 ? incoming : randomUUID();

  request.requestId = id;
  response.setHeader('x-request-id', id);

  next();
}
```

The middleware accepts an incoming id when a gateway or client already supplied one. Limiting its
length prevents a client from sending an enormous header. If no id exists, `randomUUID()` creates
one.

The request object needs a type for the new property:

```ts title="src/types/express.d.ts"
declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export {};
```

The `export {}` makes the file a module, which is required for `declare global` to work correctly.
After TypeScript sees this declaration, `request.requestId` is typed everywhere.

Register the function in `main.ts` when it should apply to every request:

```ts title="src/main.ts (fragment)"
import { requestId } from './common/middleware/request-id.middleware';

app.use(requestId);
```

`app.use()` is the adapter's global middleware registration. It runs before NestJS module middleware.
That makes it a good place for a request id that even error handlers need.

## Class middleware

A class middleware implements `NestMiddleware`. It can use constructor injection, so it can call a
logging, metrics or audit service.

```ts title="src/common/middleware/request-metrics.service.ts"
import { Injectable } from '@nestjs/common';

@Injectable()
export class RequestMetricsService {
  private readonly durations: number[] = [];

  record(durationMs: number): void {
    this.durations.push(durationMs);
  }

  average(): number {
    if (this.durations.length === 0) {
      return 0;
    }

    const total = this.durations.reduce((sum, value) => sum + value, 0);
    return total / this.durations.length;
  }
}
```

The in-memory array keeps the example small, but it grows forever. A production metrics service
should use a bounded histogram or an external metrics system.

```ts title="src/common/middleware/request-timer.middleware.ts"
import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { RequestMetricsService } from './request-metrics.service';

@Injectable()
export class RequestTimerMiddleware implements NestMiddleware {
  private readonly logger = new Logger(RequestTimerMiddleware.name);

  constructor(private readonly metrics: RequestMetricsService) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const startedAt = Date.now();

    response.on('finish', () => {
      const duration = Date.now() - startedAt;
      this.metrics.record(duration);
      this.logger.log(
        `${request.method} ${request.originalUrl} ${response.statusCode} ${duration}ms`,
      );
    });

    next();
  }
}
```

`use()` is called once per request. The `finish` listener runs after the response has been sent, so
the status code is final and the duration includes controller and database work. `next()` must be
called exactly once. If it is missing, the request hangs. If it is called twice, later handlers may
run twice.

Class middleware is registered through a module's `configure()` method:

```ts title="src/reports/reports.module.ts"
import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { RequestMetricsService } from '../common/middleware/request-metrics.service';
import { RequestTimerMiddleware } from '../common/middleware/request-timer.middleware';

@Module({
  controllers: [ReportsController],
  providers: [ReportsService, RequestMetricsService],
})
export class ReportsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(RequestTimerMiddleware)
      .exclude({ path: 'reports/health', method: RequestMethod.GET })
      .forRoutes(ReportsController);
  }
}
```

`forRoutes(ReportsController)` applies the middleware to every route in that controller. You can
also use a path:

```ts title="src/reports/reports.module.ts (fragment)"
consumer.apply(RequestTimerMiddleware).forRoutes('reports');
```

The controller form is safer when routes move. The path form is useful when the middleware should
cover several controllers under one prefix. Repeat `apply` for each route group, or use `app.use`
for a truly global function.

Do not use a bare wildcard path casually. Express 5 names wildcards such as `*splat`, a middle
wildcard such as `ab{*splat}cd` works only on Express, and Fastify rejects middle wildcards.
[Chapter 08](controllers.md) owns route syntax. A controller class or an explicit prefix is clearer
and less fragile.

### Async middleware

A class middleware can await work before calling `next()`. The important rule is that a rejected
promise must become `next(error)`; otherwise the request can hang or produce an unhandled rejection.

```ts title="src/common/middleware/rate-limit.middleware.ts"
import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { RateLimiterService } from './rate-limiter.service';

@Injectable()
export class RateLimitMiddleware implements NestMiddleware {
  constructor(private readonly limiter: RateLimiterService) {}

  async use(
    request: Request,
    _response: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      await this.limiter.consume(request.ip);
      next();
    } catch (error) {
      next(error);
    }
  }
}
```

The `await` may call Redis or another shared store. That is a real cost on every request. Cache
local decisions when safe, and do not put a slow report query inside middleware. A rate limiter
should usually use a dedicated NestJS throttler or a shared store, not a process-local counter that
disappears on restart.

The module's `configure()` method may also be async when setup needs to await work:

```ts title="src/reports/reports.module.ts (fragment)"
async configure(consumer: MiddlewareConsumer): Promise<void> {
  await this.metrics.ready();
  consumer.apply(RequestTimerMiddleware).forRoutes(ReportsController);
}
```

Use async setup only when it is needed. Application startup should fail clearly if a required
resource is unavailable, rather than serving traffic with half-configured middleware.

## Route selection and exclusion

`forRoutes()` accepts a controller, a path, several paths, or route information with a method. The
method restriction is important: a request id middleware may run on every method, while a write
audit middleware should run only on `POST`, `PATCH` and `DELETE`.

```ts title="src/reports/reports.module.ts (fragment)"
consumer
  .apply(RequestTimerMiddleware)
  .forRoutes(
    { path: 'reports', method: RequestMethod.GET },
    { path: 'reports/:id', method: RequestMethod.PATCH },
  );
```

Use `RequestMethod.ALL` when every method should match. The route object form is explicit and works
well when one controller contains both public reads and protected writes.

Exclusions run before the middleware is attached. Put all excluded routes in one `exclude()` call so
the policy is easy to review:

```ts title="src/reports/reports.module.ts (fragment)"
consumer
  .apply(RequestTimerMiddleware)
  .exclude(
    { path: 'reports/health', method: RequestMethod.GET },
    { path: 'reports/:id/preview', method: RequestMethod.ALL },
  )
  .forRoutes(ReportsController);
```

An exclusion path must match the path Nest uses for middleware matching. A global prefix, a URI
version or an adapter-specific path pattern can change the final URL. Test the exclusion with a real
request instead of assuming that a string from one setup works in another. The same applies to URI
versioning: a middleware attached to a controller may cover every version unless you narrow the
route information.

Several paths can be attached in one call:

```ts title="src/app.module.ts (fragment)"
consumer.apply(requestId).forRoutes('reports', 'admin');
```

This attaches the middleware to the `reports` and `admin` prefixes. It does not attach it to every
route in the application. Use `app.use()` for a truly global function, or configure middleware in the
root module with an explicit list of route groups. A bare wildcard is easy to write and hard to
reason about when the API grows.

## Global and module registration

The two registration styles have different jobs.

| Registration | Scope | NestJS dependency injection | Best for |
|---|---|---|---|
| `app.use(fn)` in `main.ts` | Every adapter request | No module injection; close over config | Request ids, Helmet, compression, CORS helpers |
| `consumer.apply(...).forRoutes(...)` | Selected routes | Yes, providers from the module | Metrics, audit, feature-specific limits |
| `AppModule.configure` | Routes selected by the root module | Yes | Middleware shared by several feature modules |

A class middleware can inject a provider that is available in the module where it is configured. If
`ReportsModule` applies `RequestTimerMiddleware`, then `RequestMetricsService` must be a provider in
`ReportsModule` or in an imported module that exports it. A provider that exists only in another
feature module is not visible by accident.

Do not register the same request id middleware globally and again in a feature module. It will run
twice, generate two ids, and produce logs that disagree with each other. Pick one registration point
for each concern.

## Ordering

Middleware runs in the order it is registered. If request id middleware must run before the timer,
register it first:

```ts title="src/reports/reports.module.ts (fragment)"
import { requestId } from '../common/middleware/request-id.middleware';

consumer
  .apply(requestId, RequestTimerMiddleware)
  .forRoutes(ReportsController);
```

Global `app.use()` middleware runs before module middleware. A request id registered in `main.ts` is
therefore available to module middleware, guards and controllers. The example above assumes the
request id is not already global; choose one registration point so it does not run twice.

Order matters for headers too. If one middleware sets `Cache-Control` and another overwrites it, the
last writer wins. Keep a short, documented chain instead of many middlewares that each mutate the
same request.

## Response timing and logging

Logging after `finish` is useful, but it has limits:

- It does not log requests that never finish because the client disconnected.
- It cannot change the response body after it has been sent.
- It runs outside the controller's exception handling.

For structured logs, include the request id, method, path, status, duration and user id when
available. Do not log authorization headers, cookies, passwords or full request bodies. Those values
end up in log storage and are difficult to remove later.

If the application uses a logger with request context, attach the request id before guards so an
authentication failure also has a correlation id.

## Body parsing and raw bodies

A body parser is middleware that reads the request stream and turns bytes into `request.body`. NestJS
registers a JSON parser and a URL encoded parser by default. The default JSON limit is about `100kb`
on Express and about `1 MiB` on Fastify. A body over the limit is rejected with `413 Payload Too
Large`, before the controller runs.

For an ordinary JSON API, do not parse the body a second time. A second parser sees a consumed stream
or replaces the parsed object with a different value. If middleware needs `request.body`, make sure
the parser has run first. NestJS registers its default parser during application initialization, so
the normal module middleware sees the parsed body.

### Raise or lower the limit

Use `useBodyParser()` on a `NestExpressApplication` when the default limit is wrong for the whole application. The setting applies to every request, not to one endpoint:

```ts title="src/main.ts"
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

const app = await NestFactory.create<NestExpressApplication>(AppModule);

app.useBodyParser('json', { limit: '1mb' });
app.useBodyParser('urlencoded', { limit: '1mb', extended: true });

await app.listen(3000);
```

`limit` accepts a byte count or a string such as `'1mb'`. Keep the limit as small as the product
allows. A large JSON limit makes every request a possible memory pressure event, even if most clients
send small bodies.

`useBodyParser()` needs the platform type. If `NestFactory.create(AppModule)` is used without
`NestExpressApplication`, TypeScript does not expose the method. The same rule applies to
`useStaticAssets()` later in this chapter.

### Other content types

JSON and URL encoded forms cover most APIs, but not every request. Register only the parsers the
application needs:

```ts title="src/main.ts (fragment)"
app.useBodyParser('text', {
  type: 'text/plain',
  limit: '10kb',
});

app.useBodyParser('raw', {
  type: 'application/octet-stream',
  limit: '1mb',
});
```

A text parser produces a string. A raw parser produces a `Buffer`. Check the `Content-Type` before
assuming which one ran. A request with `Content-Type: application/xml` has no parsed body unless an
XML parser is registered.

If you disable Nest's default parser with `bodyParser: false`, you must register your own parser
before the routes that need it. Customizing through `MiddlewareConsumer` is possible, but the parser
must run early enough for the controller and any body-reading middleware. Prefer `useBodyParser()`
unless a custom parser is genuinely required.

### Raw bodies for signatures

Some integrations need the exact bytes, not the parsed object. Payment webhooks and signed requests
are common examples. Create the application with raw body support:

```ts title="src/main.ts (fragment)"
const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  rawBody: true,
});
```

Then read `request.rawBody` in the webhook handler:

```ts title="src/webhooks/webhooks.controller.ts"
import {
  BadRequestException,
  Controller,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { Request } from 'express';

@Controller('webhooks')
export class WebhooksController {
  @Post('payments')
  handlePayment(@Req() request: RawBodyRequest<Request>) {
    const raw = request.rawBody;

    if (!raw) {
      throw new BadRequestException('The raw request body is missing');
    }

    // Verify the signature against the raw Buffer, then parse it.
    return { received: true };
  }
}
```

`rawBody` is a `Buffer`. Do not reconstruct it with `JSON.stringify(request.body)`; key order,
whitespace and number formatting can change, and the signature will fail. Raw body support also
requires the built-in parser to stay enabled. Setting `bodyParser: false` disables the feature.

Prototype pollution is another body parser concern. A JSON body containing `__proto__` or
`constructor.prototype` must not be merged blindly into an object. Modern parsers reject or remove
these keys, and application code should still validate and whitelist DTO fields. [Chapter 12](validation.md) covers
whitelisting.

Large uploads should use multipart handling rather than a JSON or URL encoded parser. [Chapter 36](../realtime/file-uploads.md)
covers file uploads, and [Chapter 29](../infrastructure/http-clients.md) covers webhook integrations.

## Adapter middleware

Not every middleware in a NestJS application is a `NestMiddleware` class. NestJS sits on top of an
HTTP adapter, and the adapter has its own middleware stack. CORS handling, security headers,
compression, cookie parsing and static file serving are normally installed there with `app.use()`, or
with a method such as `app.enableCors()` that registers adapter middleware for you.

Why does the difference matter? Adapter middleware runs on the raw HTTP layer. It cannot use
constructor injection from a feature module, it does not know which controller will run, and it is
registered by the application object instead of by `configure()`. It is still middleware, because it
sees the request early and decides what happens next.

Use the adapter layer for concerns that must apply to every response, including responses produced
before NestJS handler code runs. Use a `NestMiddleware` class for concerns that need module providers
or that must be limited to selected routes.

The table maps each concern to the method that installs it. It is a map, not a claim that this
chapter teaches every policy. The last column names the chapter that owns the decisions, options and
failure modes in depth.

| Concern | Registered with | Full coverage |
|---|---|---|
| CORS and preflight | `app.enableCors()` | [Chapter 27](../security/application-security.md), Application Security |
| Security headers | `app.useSecurityHeaders()` | [Chapter 27](../security/application-security.md), Application Security |
| Compression | `app.use(compression())` | [Chapter 47](../advanced/performance.md), Performance Engineering |
| Cookie parsing | `app.use(cookieParser(secret))` | [Chapter 24](../security/authentication-fundamentals.md), Authentication Fundamentals |
| Sessions | `app.use(session(...))` | [Chapter 24](../security/authentication-fundamentals.md), Authentication Fundamentals |
| Proxy trust | an adapter setting, not a function | [Chapter 50](../advanced/production-deployment.md), Production and Deployment |
| Static files | `app.useStaticAssets()` | [Chapter 36](../realtime/file-uploads.md) and [Chapter 50](../advanced/production-deployment.md) |
| Body parsers | built in, or `useBodyParser()` | This chapter |

The sections below explain only what the middleware layer does with each concern.

### CORS and preflight requests

CORS means Cross-Origin Resource Sharing. A browser blocks JavaScript running on
`https://app.example.com` from reading a response from `https://api.example.com` unless the API sends
headers that allow the origin. For requests that are not simple, the browser first sends an `OPTIONS`
request, called a preflight, and waits for the answer before sending the real request.

Why is this middleware? The headers must be added to every cross-origin response, including the
`OPTIONS` response that no controller handles. `enableCors()` installs the platform's CORS
middleware (`cors` on Express, `@fastify/cors` on Fastify), so it can answer the preflight before
route matching:

```ts title="src/main.ts (fragment)"
app.enableCors({
  origin: ['https://app.example.com'],
  methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  exposedHeaders: ['X-Request-Id'],
  credentials: true,
  maxAge: 86_400,
});
```

`origin` is a list of browser origins, not a list of users. `methods` is the set of methods the
browser may use. `allowedHeaders` names the request headers the browser may send. `exposedHeaders`
names the response headers that JavaScript is allowed to read. `credentials` allows cookies and HTTP
authentication in a cross-origin request. `maxAge` tells the browser how long it may cache the
preflight result, in seconds.

Without options, the two adapters do not agree. Express answers `GET,HEAD,PUT,PATCH,POST,DELETE`,
while Fastify answers only the safelisted `GET,HEAD,POST`. A cross-origin `PATCH` or `DELETE`
therefore fails at the preflight on Fastify until you list it. Passing `methods` explicitly is the
portable choice.

In a real project the API usually serves several frontends: a customer app, an admin app and a
partner portal. Each origin is listed, and the list comes from validated configuration rather than a
constant inside the source file.

CORS is not authentication. A client outside a browser can ignore it, and an allowed origin can still
send a request without a token. It only decides which browser pages may read responses. The
credential rules, the wildcard danger and the policy review belong to [Chapter 27](../security/application-security.md), Application
Security, which also covers CSRF and rate limiting.

### Security headers

Security headers are response headers that tell the browser to use safer defaults, such as refusing to
render the page inside a frame or refusing to guess a file type. They must be present on every
response, including errors and redirects, so they are added by middleware before any route runs.

Current NestJS releases set a tested group of these headers for you:

```ts title="src/main.ts (fragment)"
const app = await NestFactory.create(AppModule);
app.useSecurityHeaders();
await app.listen(process.env.PORT ?? 3000);
```

`useSecurityHeaders()` uses the same defaults as Helmet 8, works the same way on Express, Fastify and
the Node adapter, and needs no extra package. Call it after `NestFactory.create()` and before
`app.init()` or `app.listen()`. It sets headers on route responses, `404` responses, errors and
streams, and removes `X-Powered-By`. Calling it twice throws an error, and a bad option fails at
startup instead of silently doing nothing.

The method also sets a Content Security Policy (CSP), which declares which sources a page may load
scripts, styles and images from, and which pages may frame it. Swagger UI served by
`@nestjs/swagger` loads its assets from your own application, so it works with the default policy.
Custom scripts added with `customJs` need their host in `scriptSrc`, and inline code from
`customJsStr` needs `'unsafe-inline'`. The default `upgrade-insecure-requests` directive also
rewrites asset URLs to HTTPS, which breaks Swagger UI on a plain HTTP staging server.

To change one directive, pass the same option names that Helmet uses:

```ts title="src/main.ts (fragment)"
app.useSecurityHeaders({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: ["'self'", 'https://cdn.example.com'],
      upgradeInsecureRequests: null,
    },
  },
});
```

A directive you set replaces the default directive of the same name, so include `'self'` when you
want to keep it. To remove a default directive, set it to `null`. `reportOnly: true` sends
`Content-Security-Policy-Report-Only` while you test a policy.

An application that already uses Helmet can keep calling `app.use(helmet())`. Choose one owner for
the headers and do not enable both. Middleware runs in registration order, so register the chosen
method before other middleware that can send a response. A request id middleware that rejects a bad
header, for example, would otherwise send that response without the security headers.

In a real project, set the headers once in `main.ts` and configure the policy for the assets the
application actually loads. Do not switch a header off because one page fails; adjust the directive
that conflicts. [Chapter 27](../security/application-security.md) covers the full header set and CSP design, and [Chapter 50](../advanced/production-deployment.md) covers HTTPS
and proxy termination in deployment.

### Compression

Compression middleware compresses a response body before it is sent, when the client advertises
support with `Accept-Encoding`. It matters most for JSON, HTML and CSS, which shrink well.

```bash
npm install compression
npm install --save-dev @types/compression
```

```ts title="src/main.ts (fragment)"
import compression from 'compression';

app.use(compression());
```

`compression()` returns middleware. It reads `Accept-Encoding`, compresses eligible responses above a
size threshold and sets `Content-Encoding`. It watches the response rather than the request, so
register it before the routes.

Compression costs CPU for every compressed response. Do not compress images, video or archives that
are already compressed, and do not compress tiny payloads where the headers cost more than the
saving. Compression also does not fix a response that is too large to build in memory; paginate or
stream instead.

In a real project, a large JSON list endpoint benefits while a health check does not. [Chapter 47](../advanced/performance.md)
covers measuring the cost and choosing a threshold. On Fastify, register `@fastify/compress`; the
Express package is not a Fastify plugin.

### Cookie parsing and sessions

The browser sends cookies in one `Cookie` header. Cookie parsing middleware splits that header into
an object, so handlers do not parse strings by hand. It is middleware because every request that
reads a cookie needs the same parsing before the handler runs.

```bash
npm install cookie-parser
npm install --save-dev @types/cookie-parser
```

```ts title="src/main.ts (fragment)"
import cookieParser from 'cookie-parser';

const cookieSecret = process.env.COOKIE_SECRET;

if (!cookieSecret) {
  throw new Error('COOKIE_SECRET is required');
}

app.use(cookieParser(cookieSecret));
```

`cookieParser(secret)` reads the header into `request.cookies` and puts cookies with a valid
signature into `request.signedCookies`. The secret verifies signatures; it does not encrypt the
value, so a signed cookie is still readable by the client. Read the secret from validated
configuration, as [Chapter 28](../infrastructure/configuration.md) explains, and fail at startup when it is missing instead of signing
with `undefined`.

A session is server-side state identified by a cookie. `express-session` is middleware that creates
the session object, loads it from a store and saves changes:

```bash
npm install express-session
npm install --save-dev @types/express-session
```

```ts title="src/main.ts (fragment)"
import session from 'express-session';

app.use(
  session({
    name: 'sid',
    secret: cookieSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    },
  }),
);
```

`resave: false` stops an unchanged session from being written on every request.
`saveUninitialized: false` avoids storing a session for visitors who have not logged in. The default
memory store is for development only: it loses sessions on restart and is not shared between
instances, so choose a shared store before running more than one process. [Chapter 24](../security/authentication-fundamentals.md) covers sessions,
JWT and refresh tokens, and [Chapter 30](../infrastructure/redis-caching.md) covers Redis as the shared store. On Fastify, use
`@fastify/cookie` and a Fastify session plugin instead.

### Proxy trust

A reverse proxy or load balancer hides the direct client connection and forwards the request with
headers such as `X-Forwarded-For` and `X-Forwarded-Proto`. Those headers are just text, so the
application must know which proxies it can believe before it reads the client address or protocol.

Express exposes this as an application setting. It is not a middleware function, but it changes how
Express middleware and helpers read the connection:

```ts title="src/main.ts"
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

const app = await NestFactory.create<NestExpressApplication>(AppModule);

app.set('trust proxy', 1);

await app.listen(3000);
```

`1` means "trust the closest proxy". Express then reads the forwarded address instead of the socket
address, and `request.protocol` and secure cookies follow the forwarded protocol. The value is the
number of proxies in front of the application, not a boolean switch. `true` trusts every hop, so a
client that reaches the application directly can forge the header and change its apparent IP address
and protocol.

In a real project this setting affects rate limits, audit logs and `Secure` cookies, so it must match
the deployment. Test it behind the real proxy, not only on localhost. Fastify takes the same idea as
an adapter option, `new FastifyAdapter({ trustProxy: true })`. [Chapter 50](../advanced/production-deployment.md) covers proxy and TLS
configuration for both adapters.

### Static files

A static file server is middleware that maps a URL prefix to a directory and returns the file without
running a controller. It is useful for a small public folder of images, fonts or a built frontend.

```ts title="src/main.ts"
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

const app = await NestFactory.create<NestExpressApplication>(AppModule);

app.useStaticAssets(join(__dirname, '..', 'public'), {
  prefix: '/static/',
});

await app.listen(3000);
```

`useStaticAssets()` exists on the Express application type, which is why `NestFactory.create()` names
`NestExpressApplication`. The path is resolved from the compiled file, so `__dirname` in CommonJS
output points inside `dist`. In an ES module build, use `import.meta.dirname` instead. Requests under
`/static/` are answered by the file middleware and never reach a controller, a guard or an
interceptor.

In a real project, keep the public directory small and intentional. Never put `.env` files, source
maps, database dumps or user uploads there, because everything in it is downloadable. User uploads
belong in object storage with validation and a controlled URL, which [Chapter 36](../realtime/file-uploads.md) covers. On Fastify,
register `@fastify/static` instead; the Express method does not exist there. Serving a frontend from
the API process is a deployment decision discussed in [Chapter 50](../advanced/production-deployment.md).

## Request context

A request id is useful only if code deeper in the call stack can find it. Passing it through every
function is noisy. `AsyncLocalStorage` keeps a value attached to the current asynchronous chain
without making it a global variable:

```ts title="src/common/context/request-context.ts"
import { AsyncLocalStorage } from 'node:async_hooks';
import { NextFunction, Request, Response } from 'express';

type RequestStore = {
  requestId: string;
};

export const requestStore = new AsyncLocalStorage<RequestStore>();

export function withRequestContext(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  requestStore.run(
    { requestId: request.requestId ?? 'unknown' },
    next,
  );
}
```

Register it after the request id middleware:

```ts title="src/main.ts (fragment)"
app.use(requestId);
app.use(withRequestContext);
```

A logger or service can call `requestStore.getStore()` and read the id. The value follows promises and
callbacks created inside `run()`. It does not automatically follow a callback scheduled outside that
chain. `AsyncLocalStorage` is useful for logging and tracing; it is not a reason to hide required
dependencies. Pass important data explicitly when the function needs it.

`response.locals` is a simpler per-response object. It is useful for values read later by a view or a
response interceptor, but it is not shared with background jobs after the response ends. Do not put
secrets there.

## Express and Fastify differences

NestJS supports Express, Fastify and a Node adapter, but middleware signatures are not identical.
The default Express application receives `express.Request` and `express.Response`. Fastify middleware
runs through `@fastify/middie` and receives the raw Node request and response:

```ts title="src/common/middleware/fastify-logger.middleware.ts"
import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';

@Injectable()
export class FastifyLoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger(FastifyLoggerMiddleware.name);

  use(
    request: FastifyRequest['raw'],
    response: FastifyReply['raw'],
    next: () => void,
  ): void {
    response.on('finish', () => {
      this.logger.log(
        `${request.method} ${request.url} ${response.statusCode}`,
      );
    });

    next();
  }
}
```

The Fastify raw response has no Express helpers such as `response.status()` or `response.json()`.
Calling them throws a `TypeError`. Set `response.statusCode` and call `response.end()`, or move the
decision to a guard so NestJS can use its normal exception layer. Fastify middleware also runs before
Fastify parses the body in some configurations, so `request.body` and route parameters may be
undefined. Checks that depend on a signed body belong in a guard or a controller, not in this
middleware.

`app.use()` accepts Express-style middleware through middie, but Express-only packages may depend on
Express request helpers that the raw Fastify objects do not have. Check adapter compatibility before
adding a package. Use Fastify hooks or plugins for adapter-specific behavior, and test with the
adapter the application actually deploys.

## Errors in middleware

Middleware is adapter-level code. If it calls `next(error)`, Express looks for an error-handling
middleware function with four arguments:

```ts title="src/main.ts (fragment)"
await app.init();

app.use(
  (
    error: unknown,
    request: Request,
    response: Response,
    next: NextFunction,
  ) => {
    if (response.headersSent) {
      next(error);
      return;
    }

    response.status(500).json({
      error: {
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
        requestId: request.requestId ?? null,
      },
    });
  },
);

await app.listen(3000);
```

Adapter error middleware must be registered after the routes. `app.init()` initializes the NestJS
routes, so the handler above is added after them. This example uses the Express adapter; Fastify has
its own hooks. Do not send a response and then call `next()`. Check `response.headersSent` before
writing; a streaming response may already be in progress.

Keep middleware errors rare. If the failure is a normal client error, such as a missing token, use a
guard and throw `UnauthorizedException` instead. Guards produce the same error contract as the rest
of NestJS.

## Testing middleware

Functional middleware can be called with small fake objects:

```ts title="test/request-id.middleware.spec.ts"
import { requestId } from '../src/common/middleware/request-id.middleware';

it('adds a request id and calls next', () => {
  const request = {
    header: () => undefined,
    requestId: undefined,
  } as never;
  const response = {
    setHeader: jest.fn(),
  } as never;
  const next = jest.fn();

  requestId(request, response, next);

  expect(response.setHeader).toHaveBeenCalledWith(
    'x-request-id',
    expect.any(String),
  );
  expect(next).toHaveBeenCalledTimes(1);
});
```

For class middleware, create a testing module and resolve the middleware or instantiate it with a
mock service. Test the important paths: missing header, valid incoming header, oversized header and
`next` being called once. An HTTP integration test catches the wiring that a unit test misses:

```ts title="test/request-id.e2e-spec.ts"
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ReportsModule } from '../src/reports/reports.module';
import { requestId } from '../src/common/middleware/request-id.middleware';

it('returns the request id header', async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [ReportsModule],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.use(requestId);
  await app.init();

  const response = await request(app.getHttpServer())
    .get('/reports')
    .expect(200);

  expect(response.headers['x-request-id']).toBeDefined();

  await app.close();
});
```

Register the same middleware in the test application that `main.ts` registers. A test that starts a
bare Nest application without the global middleware can pass while production is missing the header.

## Performance and security boundaries

Middleware runs on every request that matches its route. Keep that path cheap:

- Avoid a database query unless the middleware truly needs one. A metrics lookup on every request
  can dominate latency.
- Do not perform CPU-heavy parsing or encryption without a size limit. A body parser limit is a
  security control, not only a convenience.
- Use a shared rate limiter store when running more than one instance. A process-local counter resets
  on restart and is not shared across replicas.
- Set header and body size limits at the proxy and the application. A large header can consume memory
  before the controller runs.
- Do not log authorization headers, cookies, passwords or full bodies. Log a request id and a safe
  summary instead.
- Treat an incoming request id as untrusted input. Limit its length and characters before putting it
  in logs or response headers.
- Do not use middleware as the only authorization layer. Guards know route metadata and run before
  the handler; middleware can be bypassed by a route that is not attached to it.
- Test exclusions and prefix changes. A health check that accidentally requires authentication can
  take down monitoring.
- Serve static files from a dedicated directory and never expose environment files or source maps.

Middleware is close to the network, so its mistakes affect every route. Keep the chain short, make
the order explicit, and test the final URLs rather than only the happy path.

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Forgetting `next()` | The request hangs. | Call it exactly once. |
| Calling `next()` after sending a response | Later handlers run on a closed response. | Return immediately after sending. |
| Putting authentication in middleware | Guards and route metadata are bypassed. | Use a guard. |
| Reading route params in middleware | The route is not resolved yet. | Read the URL or use a guard/interceptor. |
| Logging sensitive headers or bodies | Secrets enter log storage. | Log only safe metadata. |
| Registering on a bare wildcard | Wildcard syntax differs between adapters. | Use a controller or explicit prefix. |
| Parsing `request.body` again | The stream is already consumed. | Use the existing parsed body. |
| Rebuilding a raw body with `JSON.stringify` | Signature checks fail. | Use `rawBody: true`. |
| Writing a response without checking `headersSent` | Headers are sent twice. | Check and delegate with `next(error)`. |
| An async middleware rejects without `next(error)` | The request hangs or the rejection is unhandled. | Wrap awaited work in `try/catch` and call `next(error)`. |
| Registering the same middleware globally and in a module | It runs twice and creates duplicate ids or log lines. | Choose one registration point. |
| Using `origin: '*'` with credentials | The browser rejects the request. | List explicit origins. |
| Setting `trust proxy` to `true` everywhere | Clients can forge their IP address. | Trust only the known proxy count or subnet. |
| Adding a second JSON parser | The stream is consumed or the body is overwritten. | Use `useBodyParser` or one custom parser. |
| Setting `bodyParser: false` and expecting `rawBody` | Signature verification has no raw buffer. | Keep the built-in parser enabled for `rawBody`. |
| Exposing the upload directory as static files | Uploaded scripts, source maps or secrets can be downloaded. | Use object storage and a controlled route. |
| Disabling every Helmet policy to fix one page | Security headers no longer protect users. | Configure the specific policy that conflicts. |
| Answering early before Helmet runs | That response has no security headers. | Register Helmet before middleware that sends responses. |
| Calling `app.set()` or an Express-only package on Fastify | The Express helper or middleware does not exist there. | Use the Fastify adapter option or plugin. |
| Applying auth middleware to health checks | Monitoring receives `401` and reports an outage. | Exclude the health route or use a guard policy. |

## Practice

!!! example "Exercise 15.1: Add a request id"

    Register request id middleware globally. Send a request with and without `X-Request-Id`. Confirm
    that the response header echoes a valid incoming id and generates a new one when it is missing.
    Include the id in an error response.

!!! example "Exercise 15.2: Time only report routes"

    Apply `RequestTimerMiddleware` to `ReportsController` but exclude `GET /reports/health`. Trigger
    one successful request and one validation failure. What duration and status do you expect in the
    log?

!!! example "Exercise 15.3: Choose the right layer"

    For each task, choose middleware, guard, interceptor or pipe: attach a correlation id, reject a
    missing bearer token, trim a string field, add a response envelope. Explain why the other layers
    are a worse fit.

!!! example "Exercise 15.4: Configure a safe body limit"

    Set the JSON limit to `256kb`. Send a body larger than the limit and confirm the response is
    `413`. Then explain why raising the limit to `50mb` for every route is a security and memory
    risk.

!!! example "Exercise 15.5: Add CORS for one frontend"

    Allow `https://app.example.com` to call the API with credentials. Confirm that the preflight
    request succeeds and that another origin is rejected. Why must the origin be explicit when
    credentials are enabled?

!!! example "Exercise 15.6: Compare adapters"

    Write the same request logger for Express and Fastify. Which response helpers are missing on the
    Fastify raw response? Where should a body signature check run if Fastify has not parsed the body
    yet?

## Summary

- Middleware runs before guards, pipes and controllers.
- Use it for request-wide concerns such as ids, headers, logging and timing.
- Use guards for authentication, interceptors for response logic and pipes for validation.
- Call `next()` exactly once and never write after the response is sent.
- Prefer a controller or explicit prefix over fragile wildcard routes.
- Keep sensitive values out of logs.
- Use raw body support for signature verification.
- Configure body limits deliberately; they apply to every request.
- CORS, security headers, compression, cookies, sessions, proxy trust and static files are adapter
  middleware. This chapter shows where they attach; the chapters named above own their policy.
- Trust only known proxies, and keep request context local to the request.
- Express and Fastify expose different raw objects and helpers.
- Treat middleware errors as adapter-level errors and test them.
- Keep middleware cheap, safe and limited to the routes that need it.

## Related chapters

- Previous: [Error Handling](error-handling.md)
- Next: [Pipes](pipes.md)
- Request lifecycle overview: [Request Lifecycle](lifecycle.md)
- Guards: [Guards](guards.md)
- Interceptors: [Interceptors](interceptors.md)
- Webhooks and raw bodies: [Chapter 29](../infrastructure/http-clients.md)
- Sessions, JWT and refresh tokens: [Chapter 24](../security/authentication-fundamentals.md)
- Caching and shared Redis stores: [Chapter 30](../infrastructure/redis-caching.md)
- Queues and background work: [Chapter 31](../messaging/rabbitmq.md)
- Application security, CORS, Helmet and CSP: [Chapter 27](../security/application-security.md)
- Performance and compression: [Chapter 47](../advanced/performance.md)
- File uploads and static hosting: [Chapter 36](../realtime/file-uploads.md)
- Proxies, TLS and deployment: [Chapter 50](../advanced/production-deployment.md)
