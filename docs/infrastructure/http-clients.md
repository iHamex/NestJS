# HTTP Clients

A backend rarely works alone. It calls a payment provider, sends mail through an API, fetches exchange
rates or asks another internal service for a user profile. Each call can be slow, fail, return
malformed data or succeed twice. Calling `fetch` directly in a controller makes those problems hard to
see and hard to test.

This chapter builds an **HTTP client layer**: one place that knows the base URL, timeout, retry policy,
authentication and error mapping for one upstream service.

The current NestJS documentation provides `@nestjs/http-client`, a first-party wrapper around the
`fetch` API built into Node.js. It returns Promises, supports named clients, timeouts, retries and
interceptors. Older NestJS applications often use `@nestjs/axios` and `HttpService`, which return
RxJS Observables. Both exist. This chapter teaches the current package and explains the older shape so
you can read existing code.

## What you will learn

- Why outbound calls need their own layer
- How to install and configure `HttpClientModule`
- The response object and typed `data`
- Timeouts, cancellation and deadlines
- Retries, idempotency and when a retry is dangerous
- Error types and how to map them to your API's errors
- Circuit breakers, bulkheads and fallbacks
- Authentication, SSRF and response validation
- Interceptors for logging and correlation IDs
- How to test without calling the real network
- How the older `HttpService` maps to the current client

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Upstream** | The external service your application calls. |
| **Client** | The configured object that sends requests to one upstream. |
| **Timeout** | The maximum time one attempt may take. |
| **Deadline** | The maximum time for the whole operation, including retries. |
| **Retry** | A new attempt after a transient failure. |
| **Idempotency key** | A value that lets an upstream recognize a repeated write. |
| **Circuit breaker** | A switch that stops calls to a failing dependency for a while. |
| **Bulkhead** | A limit on concurrent calls to one dependency. |
| **SSRF** | Server-side request forgery: making the server fetch an attacker's URL. |
| **Interceptor** | Code that runs around each attempt to add headers, logging or timing. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Setup | Installing the client, base URLs, named clients and defaults |
| Requests | Methods, JSON bodies, response shape and typed data |
| Time | Per-attempt timeouts, deadlines and cancellation |
| Failure | Retries, idempotency, backoff and retry amplification |
| Errors | Upstream errors and mapping them to 502 or 504 |
| Resilience | Circuit breakers, bulkheads and fallbacks |
| Security | Credentials, SSRF and response validation |
| Observability | Interceptors, correlation IDs and safe logs |
| Testing | Stub `fetch`, retry cases and error cases |

## The problem: the network is not reliable

A local function call either returns or throws. A remote call can do more:

- the connection can be refused, reset or dropped mid-response
- the server can take thirty seconds and then fail
- a proxy can return HTML instead of JSON
- the upstream can return `200` with an error object in the body
- a retry can charge a card twice
- a dependency can be down for an hour and take your service down with it

A **timeout** bounds how long you wait. A **retry** repeats an attempt that failed for a transient
reason. An **idempotency key** lets the upstream recognize a repeated request as the same operation.
A **circuit breaker** stops calling a failing dependency for a while so it can recover and so your
service does not waste resources. These are separate controls, and each solves a different failure.

## Decide the policy for each upstream

Before writing code, decide these for each upstream:

| Area | Question |
|---|---|
| Base URL | Which origin and version prefix does this client use? |
| Credentials | Which header or token does the upstream expect, and where is it stored? |
| Timeout | How long may one attempt take? |
| Retry | Which methods and statuses are safe to repeat? |
| Idempotency | Does a write need a key so a retry is safe? |
| Errors | Which upstream statuses become which errors for your callers? |
| Response shape | What fields are required, and how are they validated? |
| Rate limits | Does the upstream publish limits or `Retry-After`? |
| Observability | What is logged, with which correlation ID, and what is redacted? |
| Testing | How is the network replaced in tests? |

One table per upstream is enough. It prevents a generic client configuration from being copied to a
service with different rules.

## Install the current client

```bash
npm install @nestjs/http-client
```

The package depends only on `@nestjs/common` and `@nestjs/core`. Every request method returns a
Promise, so handlers use `await` and `try`/`catch`.

## Register a client

```ts title="src/payments/payments.module.ts"
import { Module } from '@nestjs/common';
import { HttpClientModule } from '@nestjs/http-client';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [
    HttpClientModule.register({
      baseUrl: 'https://api.payments.example.com/v2',
      timeout: '5s',
    }),
  ],
  providers: [PaymentsService],
})
export class PaymentsModule {}
```

`register()` creates a client for the module that imports it. `baseUrl` is joined with request paths,
and one `/` is placed between them. A relative request needs a base URL; a client without one requires
absolute URLs. `timeout` accepts milliseconds or a duration string such as `'500ms'`, `'5s'` or
`'2m'`.

`isGlobal: true` makes the client injectable everywhere. Prefer module scope for a client that one
feature owns: a global client invites unrelated code to use another team's credentials.

### Named clients

One application may talk to several upstreams. Each needs its own settings:

```ts title="src/integrations/integrations.module.ts"
import { Module } from '@nestjs/common';
import { HttpClientModule } from '@nestjs/http-client';

@Module({
  imports: [
    HttpClientModule.register({
      name: 'mail',
      baseUrl: 'https://api.mail.example.com',
      timeout: '3s',
      headers: { authorization: 'Bearer ...' },
    }),
    HttpClientModule.register({
      name: 'rates',
      baseUrl: 'https://rates.example.com',
      timeout: '2s',
    }),
  ],
})
export class IntegrationsModule {}
```

Inject a named client with `@InjectHttpClient('mail')`. The `getHttpClientToken(name)` function returns
the same injection token, which is useful in tests and custom providers. A client registered without a
name is the default client and is injected as `HttpClient`. Named clients keep credentials and retry
policies from leaking between integrations.

### Application-wide defaults

```ts title="src/app.module.ts (excerpt)"
HttpClientModule.forRoot({
  headers: { 'user-agent': 'shop-api/1.0' },
  timeout: '10s',
});
```

`forRoot()` is global and registers defaults only; it does not create a client and does not take a
`baseUrl`. A client's own values override the defaults, except that headers are merged, retry settings
are merged field by field, and `forRoot()` interceptors run before the client's own.

### Async configuration

```ts title="src/payments/payments.module.ts (excerpt)"
HttpClientModule.registerAsync({
  name: 'payments',
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    baseUrl: config.getOrThrow<string>('PAYMENTS_API_URL'),
    headers: {
      authorization: `Bearer ${config.getOrThrow<string>('PAYMENTS_API_KEY')}`,
    },
    timeout: '5s',
  }),
});
```

The factory may be async. `name`, `isGlobal`, `imports` and interceptor classes stay next to the
factory because Nest needs them before the factory runs. This is the same async module pattern from
[Chapter 28](configuration.md), applied to a client.

## Make a request

```ts title="src/payments/payments.service.ts"
import { Injectable } from '@nestjs/common';
import { HttpClient } from '@nestjs/http-client';

type Charge = {
  id: string;
  status: 'succeeded' | 'pending' | 'failed';
  amount: number;
  currency: string;
};

@Injectable()
export class PaymentsService {
  constructor(private readonly http: HttpClient) {}

  async charge(orderId: string, amount: number) {
    const { data } = await this.http.post<Charge>('/charges', {
      json: {
        orderId,
        amount,
        currency: 'USD',
      },
    });

    return data;
  }
}
```

The HTTP method takes a path and an options object. `json` is serialized and sent with a JSON content
type. The type argument describes `data` for the compiler only; nothing checks the response at
runtime. `data` is parsed JSON when the response content type is JSON, otherwise a string, and
`undefined` for an empty body such as a `204`.

The response object also contains `status`, `statusText`, `ok`, `headers`, `url` and `request`. Headers
are a web `Headers` object, so read one with `headers.get('etag')`, not `headers['etag']`.

## Timeouts, cancellation and deadlines

The `timeout` applies to **each attempt**, not to the whole call. With retries, a request can take up
to attempts times timeout, plus the waits between attempts. For a hard limit on the whole operation,
pass an `AbortSignal` as a deadline:

```ts title="src/payments/payments.service.ts (excerpt)"
const { data } = await this.http.post<Charge>('/charges', {
  json: { orderId, amount, currency: 'USD' },
  signal: AbortSignal.timeout(10_000),
});
```

The deadline rejects with a `DOMException` named `TimeoutError`, which the package's
`toHttpException()` maps to `504 Gateway Timeout`. A cancelled request is never retried, even while it
waits between attempts. To combine a caller's cancellation with a deadline, use
`AbortSignal.any([signal, AbortSignal.timeout(10_000)])`.

A timeout is not a guarantee that the upstream did nothing. The request may have reached the server
and the response may have been lost. That is why a timed-out write needs idempotency before it is
retried.

## Retries and idempotency

Retries are **on by default** for `GET`, `HEAD`, `OPTIONS`, `PUT` and `DELETE`, the methods HTTP defines
as idempotent. The client retries connection errors, per-attempt timeouts, and `408`, `429`, `500`,
`502`, `503` and `504` responses. It waits with exponential backoff and full jitter, and honors a
`Retry-After` header within its cap.

Retries are configurable:

```ts title="src/payments/payments.module.ts (excerpt)"
HttpClientModule.register({
  name: 'payments',
  baseUrl: 'https://api.payments.example.com/v2',
  timeout: '5s',
  retry: {
    attempts: 3,
    backoff: { delay: '300ms', factor: 2, maxDelay: '3s', jitter: 'full' },
    statusCodes: [429, 502, 503, 504],
  },
});
```

`attempts` counts the first request. `backoff` controls the wait between attempts. `jitter` spreads
clients out so they do not all retry at the same instant. `statusCodes` and `methods` **replace** the
default lists rather than adding to them, so list every value you still want.

A `POST` is not retried by default because repeating it may create a second payment. If a write must
be retryable, the upstream has to support an **idempotency key**:

```ts title="src/payments/payments.service.ts (excerpt)"
await this.http.post<Charge>('/charges', {
  json: { orderId, amount, currency: 'USD' },
  headers: { 'idempotency-key': `order-${orderId}` },
  retry: { attempts: 3, methods: ['POST'] },
});
```

The key identifies the operation, not the attempt. Every retry sends the same key, so the upstream can
return the original result instead of charging twice. Do not enable POST retries against an upstream
that does not implement this contract.

**Avoid retry amplification.** If service A calls B, and B calls C, and every hop retries three times,
one failing request to C can become nine calls, all arriving while C is struggling. Retry at one layer,
usually the one that talks to the external dependency, and disable retries on clients that call your
own services.

## Errors

A request rejects with one of these errors, all extending `HttpClientError`:

| Error | When it happens | Useful fields |
|---|---|---|
| `HttpResponseError` | The upstream returned a non-2xx status | `status`, `headers`, `body` |
| `HttpTimeoutError` | The per-attempt timeout elapsed | `timeoutMs` |
| `HttpNetworkError` | DNS, connection, TLS or redirect failure | `cause` |
| `HttpParseError` | A successful response was not valid JSON | `body` as raw text |

If one escapes a handler, Nest returns `500 Internal Server Error`, which is usually wrong for the
caller. A failing upstream is a `502 Bad Gateway`; a slow one is a `504 Gateway Timeout`. The package
provides `toHttpException()` for this mapping:

```ts title="src/payments/payments.service.ts (excerpt)"
import { toHttpException } from '@nestjs/http-client';

try {
  const { data } = await this.http.post<Charge>('/charges', { json: body });
  return data;
} catch (error) {
  throw toHttpException(error);
}
```

The upstream response body is not forwarded by default because it can expose internals. If a specific
status carries a useful validation message, forward only that status with the `forward` option. The
original error is kept as the exception's `cause`, which helps logs without exposing it to callers.

You can also let errors leave the handler and map them in one exception filter. That keeps call sites
small and lets outer interceptors observe the original error. [Chapter 14](../nestjs/error-handling.md) owns exception filters. The
important rule is that the mapping is consistent: callers should not see a `500` for an upstream `503`
on one route and a `502` on another.

## Circuit breakers and bulkheads

A **circuit breaker** is a state machine in front of a dependency:

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: too many failures
    Open --> HalfOpen: after a wait
    HalfOpen --> Closed: successful probe
    HalfOpen --> Open: failed probe
```

- **Closed:** calls pass through. Failures are counted.
- **Open:** calls fail immediately without touching the dependency.
- **Half-open:** a limited probe is allowed. Success closes the circuit; failure reopens it.

This gives a failing dependency time to recover and prevents every request from waiting for a full
timeout. It also turns a slow dependency into a fast, clear failure for your callers.

NestJS does not include a circuit breaker in its HTTP client. Use a maintained library or implement a
small breaker around the client, and keep the policy per upstream. Do not open a circuit for errors
that are not the dependency's fault, such as a `400` caused by your own malformed request.

A **bulkhead** limits concurrency for one dependency, for example ten in-flight requests. Without a
limit, a slow upstream can consume every connection and every pending request in your process, and
unrelated routes slow down too. A timeout is not enough: many requests can each be within their
timeout while the total load is already harmful.

A **fallback** is a safe alternative when a dependency is unavailable: cached rates, a queued job, or
a clear "try again later" response. A fallback must not hide a failed write. For a payment, the safe
fallback is to record the intent and retry later with the same idempotency key, not to pretend the
charge succeeded.

## Security for outbound calls

**Server-side request forgery (SSRF)** happens when a caller can influence the URL your server
fetches. Fetching `https://internal-metadata/latest/meta-data` from inside a cloud network can expose
credentials. If a feature accepts a URL, allowlist schemes and hosts, reject private and link-local
addresses, re-check after redirects and DNS resolution, limit response size and set a timeout. A URL
that parses correctly is not automatically safe to request.

Send credentials in headers, never in the URL. The client refuses URLs with embedded credentials for
this reason. Do not log full URLs when query strings may contain tokens or personal data; the package
masks query values in its own error messages, but your logs need the same discipline.

Validate responses from external systems. A 200 with a missing `id` or an unexpected `status` is not
a valid charge. Treat the upstream as untrusted input and check required fields before writing them to
your database. A schema validation library, or explicit checks at the boundary, prevents malformed
data from spreading.

Respect the upstream's rate limits and terms. A client that retries aggressively can turn your bug
into their outage.

## Interceptors for logging and correlation

An **interceptor** here is a function or class that runs around each attempt. Use it for a correlation
header, request timing or safe structured logs. Do not log authorization headers, cookies or full
bodies.

```ts title="src/http/correlation.interceptor.ts"
import { Injectable } from '@nestjs/common';
import type {
  HttpClientInterceptor,
  HttpHandler,
  HttpRequest,
} from '@nestjs/http-client';

@Injectable()
export class CorrelationInterceptor implements HttpClientInterceptor {
  async intercept(
    request: HttpRequest,
    next: HttpHandler,
  ): Promise<Response> {
    const correlationId = request.context?.correlationId;
    if (typeof correlationId === 'string') {
      request.headers.set('x-correlation-id', correlationId);
    }
    return next(request);
  }
}
```

Register the class in the `interceptors` array of `register()` or `forRoot()`, and list it as a module
provider. Interceptors run in the order listed, the first one outermost, and once per attempt, so a
retry gets a fresh header or token.

`request.attempt` tells the interceptor which attempt it is handling. Use the same correlation ID in
your logs and the upstream's; that shared value is what makes a trace useful during an incident.
[Chapter 49](../advanced/observability.md) owns the full observability design.

## Testing

Replace the network, not the code under test. The package accepts a stub `fetch`, so the client keeps
its base URL, headers, retry policy and interceptors while tests stay fast and deterministic.

```ts title="src/payments/payments.service.spec.ts"
import { Test } from '@nestjs/testing';
import { HttpClientModule } from '@nestjs/http-client';
import { PaymentsService } from './payments.service.js';

describe('PaymentsService', () => {
  it('returns the charge id', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'ch_1', status: 'succeeded' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const moduleRef = await Test.createTestingModule({
      imports: [
        HttpClientModule.register({ name: 'payments', baseUrl: 'https://payments.test' }),
        HttpClientModule.forRoot({ fetch }),
      ],
      providers: [PaymentsService],
    }).compile();

    const service = moduleRef.get(PaymentsService);
    await expect(service.charge('order-1', 25)).resolves.toMatchObject({ id: 'ch_1' });
  });
});
```

Give every attempt its own `Response`, because a body can be read only once. Use
`mockResolvedValueOnce()` for each attempt, including tests where a retry is expected; a single
`mockResolvedValue()` would hand an already-read response to the second attempt. Test at least:

1. A successful response with the expected shape.
2. A `502` response mapped to a gateway error.
3. A timeout mapped to `504`.
4. A retry that succeeds on the second attempt.
5. A `POST` that is not retried without an idempotency key.
6. Invalid JSON producing a parse error rather than a crash.
7. That secrets do not appear in captured logs.

## The older `HttpService`

Older NestJS code uses `@nestjs/axios`:

```ts title="src/legacy/legacy.service.ts (older style)"
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';

const response = await firstValueFrom(
  this.httpService.get('https://api.example.com/cats'),
);
return response.data;
```

`HttpService` methods return RxJS Observables, which do nothing until subscribed. `firstValueFrom()`
turns one into a Promise. Settings live in `HttpModule.register({ baseURL, timeout })`, and errors are
Axios errors. The current `@nestjs/http-client` uses `baseUrl`, returns Promises directly, has retries
on by default and has different error classes.

When migrating, do it per client, not by mixing both packages in one feature. The table below is the
short version of the mapping; the official HTTP client page has the full comparison.

| Older `HttpService` | Current `HttpClient` |
|---|---|
| `firstValueFrom(this.httpService.get(url))` | `await this.http.get(url)` |
| `post(url, data)` | `post(url, { json: data })` |
| `response.headers['etag']` | `response.headers.get('etag')` |
| `AxiosError` with `error.response?.status` | `HttpResponseError` with `error.status` |
| `error.code === 'ECONNABORTED'` | `HttpTimeoutError` |
| `validateStatus: () => true` | `throwOnHttpError: false` |
| No retries unless you add `axios-retry` | Retries on by default for idempotent methods |

Do not describe one as removed. Both can run in the same repository, but a single feature should use
one style so error handling and tests are consistent.

## Common mistakes

- **No timeout.** A stuck connection holds a request and a socket until the platform kills it.
- **Retrying a non-idempotent write.** A retried `POST` can create duplicate records or charges.
- **Enabling POST retries without an idempotency key.** The retry is only safe if the upstream
  recognizes it.
- **Treating a type argument as validation.** `post<Charge>()` does not check the response.
- **Returning the upstream body to your callers.** It can leak internal detail and confuse your API
  contract.
- **Logging full URLs and headers.** Tokens and personal data end up in logs.
- **Fetching user-supplied URLs without an allowlist.** This is SSRF.
- **Retrying at every layer.** Failure multiplies and slows recovery.
- **Testing with the real network.** Tests become slow, flaky and dependent on someone else's uptime.

## Practice

!!! example "Exercise 29.1: Map an upstream failure"

    Make a local endpoint return `503` and call it through the client with retries enabled. Record how
    many attempts arrive, then map the final error to `502` and confirm the client sees that status.

!!! example "Exercise 29.2: Retry a write safely"

    Add an idempotency key to a charge request. Make the first attempt time out and the retry succeed,
    and confirm that the upstream created only one charge.

!!! example "Exercise 29.3: Bound the whole call"

    Set a two-second per-attempt timeout and a three-second deadline with a slow local endpoint.
    Explain why the call fails earlier than two attempts would suggest.

!!! example "Exercise 29.4: Test without the network"

    Replace `fetch` with a stub that returns `500` once and then `200`. Assert that the service returns
    the parsed data and that the stub was called twice.

## Summary

- Put each upstream behind one client with an explicit base URL, timeout, retry and error policy.
- The current `@nestjs/http-client` returns Promises and retries idempotent requests by default.
- A timeout bounds one attempt; a deadline bounds the whole operation.
- Retry only what is safe. Writes need idempotency support from the upstream.
- Map upstream failures to `502` or `504` instead of leaking a `500`.
- Add a circuit breaker and a concurrency limit for dependencies that can fail slowly.
- Validate responses and protect outbound URLs from SSRF.
- Replace `fetch` in tests and cover success, failure, timeout and retry paths.

## Related chapters

- Previous: [Configuration](configuration.md)
- Next: [Redis Caching](redis-caching.md)
- [Error Handling](../nestjs/error-handling.md)
- [Interceptors](../nestjs/interceptors.md)
- [Security](../security/application-security.md)
- [Reliability](../advanced/reliability.md)
- [Observability](../advanced/observability.md)
