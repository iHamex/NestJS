# Observability

A customer reports that checkout failed at 14:32. The application log says `Request failed`, the error
tracker has 400 events with the same message, and the dashboard shows CPU at 40 percent. Nobody can say
which request failed, which dependency was slow, or whether other customers were affected.

Observability is the ability to answer questions about a running system from its outputs, without adding
new code for each question. It rests on three signals: logs, metrics and traces, joined by a request id.

## What you will learn

- What logs, metrics and traces each answer
- How to log in a structured, searchable way
- How to redact secrets and personal data
- How to attach a request id to every log line
- How to expose Prometheus metrics from NestJS
- Which metrics are worth recording
- How a trace shows where time went across services
- How to propagate context through HTTP and messages
- How sampling keeps tracing affordable
- How to alert on symptoms instead of causes
- How to build one dashboard that answers "is it broken?"

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Observability** | Answering new questions from existing telemetry. |
| **Telemetry** | The data a system emits about itself. |
| **Log** | A timestamped record of one event. |
| **Metric** | A number that changes over time, such as a counter. |
| **Trace** | The path of one request across services. |
| **Span** | One timed operation inside a trace. |
| **Correlation id** | An id shared by every record of one request. |
| **Cardinality** | The number of distinct values a metric label can take. |
| **Sampling** | Recording only a share of traces. |
| **Exporter** | Code that sends telemetry to a backend. |
| **RED** | Rate, errors and duration, for request-driven services. |
| **USE** | Utilization, saturation and errors, for resources. |
| **Burn rate** | How fast an error budget is being consumed. |

## Feature map

| Signal | Question it answers | Cost |
|---|---|---|
| Logs | What happened in this one case? | Storage grows with traffic |
| Metrics | How is the system behaving overall? | Cheap, but low detail |
| Traces | Where did this request spend its time? | Sampling and storage |

## Log for a reader

A log line should be machine-parseable and useful to a human. JSON is the usual format: the backend can
index fields, and a person can still read it.

```ts title="src/orders/orders.service.ts (undifferentiated)"
console.log('order cancelled ' + orderId + ' by ' + userId);
```

```ts title="src/orders/orders.service.ts (structured)"
this.logger.log({
  event: 'order.cancelled',
  orderId,
  userId,
  itemCount: order.items.length,
  durationMs,
});
```

```json
{
  "level": "info",
  "time": "2026-03-14T14:32:07.412Z",
  "event": "order.cancelled",
  "orderId": 8412,
  "userId": 2291,
  "itemCount": 3,
  "durationMs": 42
}
```

The second version can be filtered by `orderId`, counted by `event`, and aggregated by `durationMs`. The
first can only be searched as text.

| Field | Why it is there |
|---|---|
| `level` | Filtering and alerting |
| `time` | Ordering and correlation |
| `event` | A stable name for the kind of record |
| `requestId` | Joining logs from one request |
| `traceId` and `spanId` | Joining logs with a trace |
| Domain ids | Finding the affected entity |
| `durationMs` | Spotting slow operations |
| `error.name` and `error.message` | Grouping failures |

Use a small set of event names, such as `order.cancelled` or `payment.failed`. Free-text messages are
impossible to count reliably.

### Do not log secrets

```ts title="src/common/logger.ts"
const logger = pino({
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.body.password',
      'req.body.card.number',
      '*.token',
    ],
    censor: '[redacted]',
  },
});
```

```ts title="src/main.ts (excerpt)"
const app = await NestFactory.create(AppModule, { bufferLogs: true });
app.useLogger(app.get(Logger));
```

`nestjs-pino` wraps `pino-http` and provides a NestJS `Logger` that writes the same JSON. `bufferLogs`
holds startup logs until the logger is attached, so nothing is lost.

```bash
npm install nestjs-pino pino-http
```

```ts title="src/app.module.ts (excerpt)"
LoggerModule.forRoot({
  pinoHttp: {
    level: process.env.LOG_LEVEL ?? 'info',
    redact: ['req.headers.authorization', 'req.headers.cookie'],
  },
})
```

Redaction is a safety net, not permission to log personal data. If a field is not needed to debug the
problem, do not add it. Log ids, not email addresses or full names.

### Attach a request id

A **correlation id** ties together log lines and spans for one request. Do not trust a public client's `x-request-id`: it can choose a misleading value or inject control characters. Generate a fresh id at the application boundary, or accept one only after a trusted proxy has removed and replaced the public header.

```ts title="src/common/request-context.middleware.ts"
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction) {
    const requestId = randomUUID();

    response.setHeader('x-request-id', requestId);

    requestStore.run({ requestId }, () => next());
  }
}
```

```ts title="src/common/logger.ts (excerpt)"
import { requestStore } from './request-context';

export const logger = pino({
  mixin() {
    return { requestId: requestStore.getStore()?.requestId };
  },
});
```

Every log line tags the current request, so a support engineer can paste the id from the response header
and see the whole story. [Chapter 15](../nestjs/middleware.md) covers the `AsyncLocalStorage` mechanics.

Pass the id to outbound calls and message payloads. A trace that stops at the HTTP boundary is only half a
story.

## Record metrics

A **metric** is a number with labels. The server keeps the current values; a scraper reads them on a
schedule.

```bash
npm install prom-client
```

```ts title="src/metrics/metrics.service.ts"
@Injectable()
export class MetricsService {
  readonly registry = new Registry();

  readonly httpDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration in seconds',
    labelNames: ['method', 'route', 'status'],
    buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 2, 5],
    registers: [this.registry],
  });

  readonly httpTotal = new Counter({
    name: 'http_requests_total',
    help: 'Total HTTP requests',
    labelNames: ['method', 'route', 'status'],
    registers: [this.registry],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }
}
```

```ts title="src/metrics/metrics.interceptor.ts"
import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, finalize, tap } from 'rxjs';
import { MetricsService } from './metrics.service';

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const route = request.route?.path ?? 'unknown';
    const stop = this.metrics.httpDuration.startTimer({
      method: request.method,
      route,
    });

    let status: number | undefined;

    return next.handle().pipe(
      tap({
        error: (error: unknown) => {
          status = error instanceof HttpException ? error.getStatus() : 500;
        },
      }),
      finalize(() => {
        const labels = {
          method: request.method,
          route,
          status: String(status ?? response.statusCode),
        };

        stop(labels);
        this.metrics.httpTotal.inc(labels);
      }),
    );
  }
}
```

The error branch matters. `finalize` runs when the handler throws, but the exception filter that turns the
throw into a `500` response runs outside the interceptor, so `response.statusCode` is still `200` at that
moment. Reading the error's status records the failure instead of counting it as a success.

An interceptor sees the handler, not the finished response. NestJS applies `@HttpCode(201)` after the
interceptor completes, so this counter records `200` for a created resource. When the exact final status
matters, record the metric in a middleware that listens for `finish`, where `response.statusCode` is final.

```ts title="src/metrics/metrics.controller.ts"
import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { MetricsGuard } from './metrics.guard';
import { MetricsService } from './metrics.service';

@Controller('metrics')
@UseGuards(MetricsGuard)
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  scrape() {
    return this.metrics.registry.metrics();
  }
}
```

```ts title="src/metrics/metrics.guard.ts"
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';

@Injectable()
export class MetricsGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const expected = process.env.METRICS_TOKEN ?? '';
    const provided = String(request.headers.authorization ?? '').replace('Bearer ', '');

    if (!expected) {
      throw new UnauthorizedException('Metrics token is not configured.');
    }

    const a = Buffer.from(provided);
    const b = Buffer.from(expected);

    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Invalid metrics token.');
    }

    return true;
  }
}
```

`/metrics` describes your routes, dependency names and error rates, which is useful to an attacker. A
token stops a casual scanner, but network policy is the real control: allow the scrape only from the
monitoring namespace or VPC, and never expose the route through the public ingress. If authentication is
global, this controller also needs the route marked public for the guard to be the only check. The
authentication policy itself belongs to [Passport Auth](../security/nestjs-authentication.md).

```text
# HELP http_request_duration_seconds HTTP request duration in seconds
# TYPE http_request_duration_seconds histogram
http_request_duration_seconds_bucket{method="GET",route="/orders",status="200",le="0.1"} 1841
http_request_duration_seconds_bucket{method="GET",route="/orders",status="200",le="0.5"} 1997
http_request_duration_seconds_sum{method="GET",route="/orders",status="200"} 42.7
http_request_duration_seconds_count{method="GET",route="/orders",status="200"} 2000
```

`collectDefaultMetrics` adds process CPU, memory, event loop lag and garbage collection. Those are the
cheapest early warning signals.

### Choose labels with care

**Cardinality** is the number of distinct label combinations. A label with a user id or a raw URL creates
one time series per user or per id, and the metrics store grows without bound.

```ts title="src/metrics/metrics.interceptor.ts (bad)"
// raw URL includes the id: /orders/8412, /orders/8413, ...
const route = request.originalUrl;
```

```ts title="src/metrics/metrics.interceptor.ts (good)"
// route is the pattern: /orders/:id
const route = request.route?.path ?? 'unknown';
```

| Label | Good | Bad |
|---|---|---|
| Route | `/orders/:id` | `/orders/8412` |
| Status | `200`, `503` | The full error message |
| Method | `GET` | The query string |
| Tenant | A bounded plan name | Every tenant id |
| Dependency | `stripe` | The full URL |

Keep the total series count in the low thousands. If a label can take thousands of values, it belongs in a
log or a trace, not a metric.

| Metric | Type | Answers |
|---|---|---|
| `http_requests_total` | Counter | Rate and error ratio |
| `http_request_duration_seconds` | Histogram | p50, p95, p99 |
| `queue_jobs_total` | Counter | Throughput and failures |
| `queue_depth` | Gauge | Backlog |
| `db_pool_in_use` | Gauge | Saturation |
| `dependency_errors_total` | Counter | Which dependency is failing |

**RED** for request services: rate, errors, duration. **USE** for resources: utilization, saturation,
errors. Together they cover most incidents.

## Trace a request

A **trace** is a tree of **spans**. Each span has a name, a start, a duration and a parent. The tree shows
where time went, including time spent waiting on a dependency.

```bash
npm install @opentelemetry/sdk-node \
  @opentelemetry/auto-instrumentations-node \
  @opentelemetry/exporter-trace-otlp-http
```

```ts title="src/instrumentation.ts"
import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';

const sdk = new NodeSDK({
  serviceName: 'orders-api',
  traceExporter: new OTLPTraceExporter({
    url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
  }),
  instrumentations: [
    getNodeAutoInstrumentations({
      '@opentelemetry/instrumentation-fs': { enabled: false },
    }),
  ],
});

sdk.start();
```

```json title="package.json (excerpt)"
{
  "scripts": {
    "start:prod": "node --require ./dist/instrumentation.js dist/main.js"
  }
}
```

The `--require` loads tracing before NestJS and the database client, so their modules are patched. Loading
it after `main.js` starts misses the first calls and sometimes the whole client. Configure the HTTP exporter with the signal-specific endpoint, for example `http://collector:4318/v1/traces`; when using the generic `OTEL_EXPORTER_OTLP_ENDPOINT`, the SDK appends `/v1/traces`.

Auto-instrumentation records HTTP, Express, PostgreSQL, Redis and many other libraries. A trace for a slow
request then shows the handler, the SQL query and the outbound payment call as separate spans.

```text
GET /checkout                      312 ms
  ├─ OrdersService.place           306 ms
  │   ├─ SELECT orders             4 ms
  │   ├─ POST api.stripe.com       288 ms   <-- the time is here
  │   └─ INSERT order              6 ms
  └─ serialise response            2 ms
```

That tree answers the question the logs could not: the database was fine, and the payment provider was
slow.

### Add a span for your own work

Auto-instrumentation covers libraries, not business steps. Add a span around a step worth measuring.

```ts title="src/checkout/checkout.service.ts (excerpt)"
import { trace } from '@opentelemetry/api';

const tracer = trace.getTracer('checkout');

async placeOrder(input: PlaceOrderInput) {
  return tracer.startActiveSpan('checkout.place', async (span) => {
    try {
      span.setAttribute('cart.items', input.items.length);

      const payment = await this.payments.charge(input.payment);
      span.setAttribute('payment.provider', 'stripe');

      return await this.orders.create(input, payment);
    } catch (error) {
      span.recordException(error as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}
```

`startActiveSpan` makes the span current, so nested spans become children. Always end it in `finally`, or
the trace never completes.

| Attribute | Useful for |
|---|---|
| `order.id` | Finding the trace for a support case |
| `cart.items` | Correlating size with latency |
| `payment.provider` | Comparing providers |
| `error.type` | Grouping failures |

Do not put secrets or personal data in attributes. Attribute values are stored in the tracing backend and
often sampled, not redacted.

### Propagate context through messages

HTTP tracing propagates a `traceparent` header automatically. A message consumer needs the context carried
in the message, or the trace stops at the publish.

```ts title="src/orders/order.publisher.ts (excerpt)"
import { context, propagation } from '@opentelemetry/api';

const carrier: Record<string, string> = {};
propagation.inject(context.active(), carrier);

await this.broker.emit('order.placed', { orderId, traceContext: carrier });
```

```ts title="src/orders/order.consumer.ts (excerpt)"
import { context, propagation, trace } from '@opentelemetry/api';

async handle(message: { orderId: number; traceContext: Record<string, string> }) {
  const parent = propagation.extract(context.active(), message.traceContext);

  return context.with(parent, () =>
    trace.getTracer('orders').startActiveSpan('order.placed.handle', async (span) => {
      try {
        await this.orders.markPlaced(message.orderId);
      } finally {
        span.end();
      }
    }),
  );
}
```

The consumer span now appears under the publisher's trace. Without propagation, the two traces look
unrelated and the incident timeline has a gap.

### Sample

Tracing every request at high volume is expensive. **Sampling** records a share of traces.

```ts title="src/instrumentation.ts (excerpt)"
import { TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace-base';

const sdk = new NodeSDK({
  serviceName: 'orders-api',
  sampler: new TraceIdRatioBasedSampler(0.1),
  traceExporter: new OTLPTraceExporter(),
});
```

Ten percent of traces is enough for latency distributions. Keep all traces for errors and slow requests
with a tail sampler, so the interesting ones are never dropped. A head sampler decides at the start and
cannot know the request will fail.

| Sampler | Decides | Trade-off |
|---|---|---|
| Always on | Every request | Highest cost |
| Ratio | At trace start | Might drop the error you need |
| Tail | After the trace ends | Needs a collector; more complex |

## Alert on symptoms

An alert should fire when users are affected, not when a number crosses a threshold that nobody has
connected to a symptom.

| Alert | Bad version | Better version |
|---|---|---|
| CPU | "CPU above 70 percent" | "p95 latency above 1 s for 5 minutes" |
| Errors | "Any 500" | "Error ratio above 1 percent for 10 minutes" |
| Queue | "Depth above 100" | "Oldest job is older than 5 minutes" |
| Database | "Connections above 50" | "Pool wait time above the request deadline" |
| Deploy | "Pod restarted" | "Restart loop on more than one replica" |

CPU at 70 percent can be perfectly healthy. A queue depth of 100 can be normal at noon. The symptom is
what the user experiences: slow responses, failed requests, missing data.

### Burn rate

An **error budget** is the failure an SLO allows. **Burn rate** is how fast it is being consumed relative
to the budget.

```text
SLO:            99.9% success over 30 days
Budget:         0.1% of requests
Burn rate 1:    the budget lasts exactly 30 days
Burn rate 14.4: the budget is gone in about 2 days
```

A common pair of alerts:

| Window | Burn rate | Meaning |
|---|---|---|
| 1 hour | 14.4 | A fast outage worth waking someone |
| 6 hours | 6 | A slower leak worth a ticket |

Short windows catch fast outages but are noisy. Long windows catch slow degradation but respond late. Use
both.

## One dashboard

A dashboard should answer "is it broken, and where?" in under a minute, in this order:

```text
1. SLO: success ratio and latency, last 24 hours
2. Traffic: requests per second, by route group
3. Errors: 5xx ratio, by route and dependency
4. Latency: p50, p95, p99, by route
5. Saturation: database pool, queue depth, event loop lag
6. Deploys: a vertical line for each release
```

Deploy markers matter. Most incidents start with a change, and a dashboard without them makes the
correlation invisible.

```promql
# Error ratio over five minutes
sum(rate(http_requests_total{status=~"5.."}[5m]))
  /
sum(rate(http_requests_total[5m]))

# p95 latency from a histogram
histogram_quantile(
  0.95,
  sum by (le, route) (rate(http_request_duration_seconds_bucket[5m]))
)
```

These are PromQL queries for a Prometheus-compatible store. The exact syntax belongs to the query language,
not to NestJS; the metric names come from the code above.

## Run the stack locally

A metric you cannot query and a trace you cannot open are not observability. This Compose file starts
Prometheus (the metrics store), Grafana (the dashboard) and Jaeger (the trace viewer) on one machine.

```yaml title="docker-compose.observability.yml"
services:
  prometheus:
    image: prom/prometheus:v2.55.1
    command:
      - --config.file=/etc/prometheus/prometheus.yml
    volumes:
      - ./prometheus.yml:/etc/prometheus/prometheus.yml:ro
    ports:
      - '9090:9090'
    extra_hosts:
      - 'host.docker.internal:host-gateway'

  grafana:
    image: grafana/grafana:11.3.0
    environment:
      GF_SECURITY_ADMIN_PASSWORD: admin
    ports:
      - '3001:3000'

  jaeger:
    image: jaegertracing/all-in-one:1.62.0
    environment:
      COLLECTOR_OTLP_ENABLED: 'true'
    ports:
      - '16686:16686'
      - '4318:4318'
```

```yaml title="prometheus.yml"
global:
  scrape_interval: 15s

scrape_configs:
  - job_name: orders-api
    metrics_path: /v1/metrics
    static_configs:
      - targets: ['host.docker.internal:3000']
```

```bash
docker compose -f docker-compose.observability.yml up -d
curl -s -H "Authorization: Bearer $METRICS_TOKEN" http://localhost:3000/v1/metrics | head -5
```

```text
# HELP http_request_duration_seconds HTTP request duration in seconds
# TYPE http_request_duration_seconds histogram
http_request_duration_seconds_bucket{method="GET",route="/orders",status="200",le="0.01"} 12
```

Open `http://localhost:9090/targets` and confirm the target is `UP`. Open `http://localhost:3001` and add
Prometheus as a data source with the URL `http://prometheus:9090`. Open `http://localhost:16686` and search
for the `orders-api` service after sending a request.

Point the application at Jaeger with the generic endpoint. The SDK appends the signal path itself.

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 npm run start:prod
```

`host.docker.internal` works on Docker Desktop. On Linux it needs the `extra_hosts` entry above, which the
file already includes. If Prometheus reports the target as down, the application is probably listening on
IPv6 only or `/v1/metrics` is not the real route. Check the global prefix before editing the scrape config.

!!! note "Pin the images to versions you have tested"

    The tags above follow the book's baseline date. Run `docker compose pull` and confirm the tags still
exist before publishing, then keep the tested tags in the companion project.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Unstructured text logs | Cannot filter or count reliably | Log JSON with stable event names |
| Logging tokens or card data | Secrets end up in the log store | Redact and do not log them |
| No request id | Logs from one request are scattered | Generate and return an id |
| Metric labels with ids | Series count explodes | Use route patterns and bounded values |
| Tracing loaded after the app | First calls and clients are missed | `--require` before `main.js` |
| No context propagation | Traces stop at the queue | Inject and extract `traceparent` |
| Sampling everything | The tracing bill exceeds the value | Ratio or tail sampling |
| Alerts on causes | Pages fire for healthy systems | Alert on user symptoms |
| No deploy markers | Incidents cannot be correlated with releases | Add them to the dashboard |
| Dashboards nobody uses | Metrics exist, answers do not | One dashboard per service, reviewed |

## Practice

!!! example "Exercise 49.1: Make a log queryable"

    Replace one `console.log` with a structured event. Add `requestId` from a middleware. Query the logs
    for one id and confirm every line of that request appears together.

!!! example "Exercise 49.2: Expose a metric"

    Add `prom-client`, register a counter and a histogram, and expose `/metrics`. Send ten requests and
    confirm the counter increases and the histogram has buckets.

!!! example "Exercise 49.3: Read a trace"

    Instrument an endpoint with one outbound call and one query. Find the span that takes the most time.
    Write down the duration of each child span.

!!! example "Exercise 49.4: Write a symptom alert"

    Turn "CPU above 80 percent" into an alert based on latency or error ratio. State the window and the
    threshold, and explain what a user experiences when it fires.

## Summary

- Logs answer "what happened", metrics answer "how much", traces answer "where".
- Log JSON with stable event names, ids and durations.
- Redact secrets and personal data before they reach the log store.
- A request id joins every record of one request.
- Expose Prometheus metrics from NestJS and keep label cardinality low.
- RED covers requests; USE covers resources.
- A trace is a tree of spans and shows where time actually went.
- Load tracing before the application and propagate context through messages.
- Sample traces by ratio or at the tail to control cost.
- Record the error status in the interceptor, or the error is counted as a success.
- Protect `/metrics` with a token and a network policy.
- Alert on user symptoms and error budget burn, not on raw CPU.
- One dashboard with SLO, traffic, errors, latency, saturation and deploy markers.
- A local Prometheus, Grafana and Jaeger stack makes the exercises real.

## Related chapters

- Previous: [Reliability](reliability.md)
- Next: [Deployment](production-deployment.md)
- Request context: [Middleware](../nestjs/middleware.md)
- Performance measurement: [Performance](performance.md)
- Alerts and SLOs: [Reliability](reliability.md)
