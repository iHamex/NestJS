# Package Reference

A NestJS project starts with about ten packages and grows to forty. Some are maintained by the NestJS team,
some are official wrappers around a third-party library, and some are community packages that solve one
problem well. Installing the wrong one, or two that do the same job, is a common source of confusion.

This page lists the packages that appear in real projects, what each one provides, and when it is worth
adding. It does not list every package on npm. If a package here has an official alternative, the
alternative is named.

## How to read the tables

| Column | Meaning |
|---|---|
| **Package** | The name you install |
| **Provides** | The main export or feature |
| **Add it when** | The problem it solves |
| **Owner** | NestJS team, vendor, or community |

"Official" means the package is maintained in the `nestjs` GitHub organisation. "Vendor" means it is
maintained by the company behind the service. "Community" means it is maintained by other developers.

## The minimum

A generated NestJS application already contains these. You do not install them by hand.

| Package | Provides | Owner |
|---|---|---|
| `@nestjs/common` | Decorators, pipes, guards, exceptions, `Logger` | Official |
| `@nestjs/core` | `NestFactory`, the injector, `Reflector`, `ModuleRef` | Official |
| `@nestjs/platform-express` | Express adapter, the default HTTP platform | Official |
| `reflect-metadata` | Metadata reflection used by decorators and DI | Community |
| `rxjs` | Observables used by interceptors and streams | Community |

```bash
npm install @nestjs/common @nestjs/core @nestjs/platform-express reflect-metadata rxjs
```

| Need | Package |
|---|---|
| A different HTTP adapter | `@nestjs/platform-fastify` |
| A CLI to generate and build | `@nestjs/cli` (dev) |
| The test harness | `@nestjs/testing` (dev) |

`@nestjs/platform-fastify` replaces Express. Install `fastify` as well, and create the app with
`NestFactory.create(AppModule, new FastifyAdapter())`. Do not install both adapters intentionally; pick one.

## Configuration and validation

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `@nestjs/config` | `ConfigModule`, `ConfigService`, `registerAs` | Any app with environment settings | Official |
| `zod` | Schema validation and type inference | You want one schema for env and requests | Community |
| `joi` | Schema validation | The team already uses it; version 18+ | Community |
| `class-validator` | Decorator-based validation | DTO classes with `ValidationPipe` | Community |
| `class-transformer` | Plain object to class conversion, `@Type`, `@Exclude` | DTO validation and serialisation | Community |
| `@nestjs/mapped-types` | `PartialType`, `PickType`, `OmitType` | Update DTOs derived from create DTOs | Official |

```bash
npm install @nestjs/config zod
npm install class-validator class-transformer
npm install @nestjs/mapped-types
```

```ts title="src/reports/dto/update-report.dto.ts"
import { PartialType } from '@nestjs/mapped-types';
import { CreateReportDto } from './create-report.dto';

export class UpdateReportDto extends PartialType(CreateReportDto) {}
```

`PartialType` makes every property optional and keeps the validation decorators. Writing the update DTO by
hand is a second place for the two shapes to drift.

You do not need both Zod and `class-validator`. Choose one style for request validation. Zod is a natural
fit if you already use it for environment variables; `class-validator` fits the NestJS DTO pattern and the
Swagger plugin.

## Databases and storage

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `@prisma/client` | Generated type-safe database client | You use Prisma | Vendor |
| `prisma` | CLI, migrations, generate | Development and release jobs | Vendor |
| `@nestjs/typeorm` | TypeORM integration and repository injection | You use TypeORM | Official |
| `typeorm` | Entities, repositories, migrations | You use TypeORM | Community |
| `pg` | PostgreSQL driver | Prisma or TypeORM with PostgreSQL | Community |
| `ioredis` | Redis client | Cache, locks, rate limits, pub/sub | Community |
| `@nestjs/cache-manager` | `CacheModule` and the `Cache` object | You want a replaceable cache abstraction | Official |
| `cache-manager` | Cache stores and TTL handling | With `@nestjs/cache-manager` | Community |

```bash
npm install @prisma/client
npm install -D prisma
```

```bash
npm install @nestjs/typeorm typeorm pg
npm install ioredis
```

Prisma is a runtime client plus a development CLI. Put `prisma` in `devDependencies` and
`@prisma/client` in `dependencies`. The generated client must exist before the application starts, so run
`npx prisma generate` in the build.

`@nestjs/cache-manager` and `ioredis` overlap. Use the cache manager for simple key-value caching with a
TTL; use `ioredis` directly when you need locks, counters, streams or pub/sub. It is normal to have both,
but do not build two caching layers with different invalidation rules.

## Authentication and security

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `@nestjs/jwt` | `JwtService`, sign and verify | You issue JWTs | Official |
| `@nestjs/passport` | `AuthGuard`, Passport integration | You use Passport strategies | Official |
| `passport` | Strategy framework | With `@nestjs/passport` | Community |
| `passport-jwt` | JWT strategy | Bearer token authentication with Passport | Community |
| `argon2` | Password hashing | You store passwords | Community |
| `bcrypt` | Password hashing | The team already uses it | Community |
| `@nestjs/throttler` | Rate limiting guard and storage | Public endpoints | Official |
| `helmet` | Security headers | Every HTTP app | Community |
| `cookie-parser` | Cookie parsing | Session cookies or signed cookies | Community |
| `compression` | Response compression | Large text or JSON responses | Community |

```bash
npm install @nestjs/jwt argon2
npm install helmet cookie-parser
npm install @nestjs/throttler
```

`argon2` is the current recommendation for new password storage because it is memory-hard. `bcrypt` is
still acceptable and widely deployed. Do not use both in one application unless you are migrating hashes,
and if you migrate, rehash on the next successful login.

`helmet`, `cookie-parser` and `compression` are Express middleware. With Fastify, use the Fastify equivalents
or register the plugins. [Chapter 15](../nestjs/middleware.md) shows where middleware attaches.

## HTTP clients and external APIs

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `@nestjs/axios` | `HttpModule` and `HttpService` returning observables | You want NestJS integration | Official |
| `axios` | HTTP client | With `@nestjs/axios` | Community |
| `undici` | Fast HTTP client built into Node.js | You want `fetch`-style calls | Community |
| `p-limit` | Concurrency cap | You fan out to many endpoints | Community |
| `opossum` | Circuit breaker | You call an unreliable dependency | Community |
| `cockatiel` | Retry, timeout, breaker policies | You want composable resilience policies | Community |

```bash
npm install @nestjs/axios axios
```

```ts title="src/rates/rates.service.ts (excerpt)"
const response = await lastValueFrom(
  this.http.get<Rate[]>('https://api.example.com/rates', {
    timeout: 2_000,
  }),
);
```

Node.js 24 has a stable global `fetch`, so a simple call does not need a package at all. Use
`@nestjs/axios` when you want `HttpService` injected and observable-based composition; use `fetch` when
you want fewer dependencies.

`p-limit` is ESM-only in recent major versions. In a CommonJS build, either use an older major or import it
dynamically. Check the package's `type` field before adding it to a CommonJS project.

## Messaging and background work

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `@nestjs/microservices` | Transports, `@MessagePattern`, `ClientProxy` | Services communicate over a broker or TCP | Official |
| `@nestjs/bullmq` | BullMQ integration, `@Processor`, queue injection | Background jobs on Redis | Official |
| `bullmq` | Queue, worker, scheduler | With `@nestjs/bullmq` | Community |
| `amqplib` | RabbitMQ client | RabbitMQ transport | Community |
| `amqp-connection-manager` | Reconnecting AMQP connection | Long-running RabbitMQ consumers | Community |
| `kafkajs` | Kafka client | Kafka transport | Community |
| `@nestjs/event-emitter` | `EventEmitter2` integration, `@OnEvent` | In-process events | Official |
| `eventemitter2` | Event emitter | With `@nestjs/event-emitter` | Community |

```bash
npm install @nestjs/bullmq bullmq
npm install @nestjs/event-emitter
```

```bash
# RabbitMQ transport
npm install @nestjs/microservices amqplib amqp-connection-manager

# Kafka transport
npm install @nestjs/microservices kafkajs
```

`@nestjs/event-emitter` is for events inside one process. It does not survive a restart and does not reach
another service. Use a queue or a broker when the event must be durable or cross a process boundary.

BullMQ and RabbitMQ overlap. BullMQ is a job queue with retries, delays and repeatable jobs, backed by Redis.
RabbitMQ is a general message broker with exchanges and routing. Choose BullMQ for "run this task later" and
RabbitMQ for "publish this event to several consumers".

## Real-time communication

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `@nestjs/websockets` | `@WebSocketGateway`, `@SubscribeMessage` | Any WebSocket feature | Official |
| `@nestjs/platform-socket.io` | Socket.IO adapter | You want rooms, acknowledgements and fallbacks | Official |
| `socket.io` | Socket.IO server | With the Socket.IO adapter | Community |
| `@nestjs/platform-ws` | Native `ws` adapter | You want a minimal WebSocket server | Official |
| `ws` | WebSocket implementation | With the `ws` adapter | Community |

```bash
npm install @nestjs/websockets @nestjs/platform-socket.io socket.io
```

```bash
# Minimal adapter instead
npm install @nestjs/websockets @nestjs/platform-ws ws
```

Socket.IO and `ws` are not interchangeable. Socket.IO has its own protocol, so a plain `ws` client cannot
connect to a Socket.IO server. Pick the adapter that matches the client you will actually use.

## Files and object storage

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `multer` | Multipart parsing | File uploads through the API | Community |
| `@types/multer` | Types for Multer | TypeScript upload code | Community |
| `@aws-sdk/client-s3` | S3 client | S3, R2, MinIO or another S3-compatible store | Vendor |
| `@aws-sdk/s3-request-presigner` | Presigned URLs | Direct browser uploads or downloads | Vendor |

```bash
npm install multer
npm install -D @types/multer
```

```bash
npm install @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
```

`multer` buffers or writes a file to disk before your handler runs. For large files, prefer a presigned URL
so the bytes go straight to object storage. [Chapter 36](../realtime/file-uploads.md) covers both flows.

## AI and vector search

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `openai` | Responses API, embeddings, streaming | You call OpenAI models | Vendor |
| `@qdrant/js-client-rest` | Qdrant REST client | Vector search with Qdrant | Vendor |

```bash
npm install openai @qdrant/js-client-rest
```

```ts title="src/ai/embeddings.service.ts (excerpt)"
const response = await this.openai.embeddings.create({
  model: 'text-embedding-3-small',
  input: text,
});

return response.data[0].embedding;
```

Model names and client APIs change. Read the vendor's current documentation before copying an example, and
keep the model id in configuration rather than scattered through the code. Chapters 37 to 39 cover the
integration.

## Observability

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `nestjs-pino` | NestJS logger backed by Pino | Structured JSON logs | Community |
| `pino-http` | HTTP request logging | With `nestjs-pino` | Community |
| `prom-client` | Prometheus metrics | You expose `/metrics` | Community |
| `@opentelemetry/sdk-node` | Tracing SDK | You export traces | Community |
| `@opentelemetry/auto-instrumentations-node` | Automatic spans for libraries | You want traces without manual spans | Community |
| `@opentelemetry/exporter-trace-otlp-http` | OTLP exporter | You send traces to a collector | Community |
| `@nestjs/terminus` | Health check helpers | Liveness and readiness endpoints | Official |

```bash
npm install nestjs-pino pino-http
npm install prom-client
npm install @opentelemetry/sdk-node \
  @opentelemetry/auto-instrumentations-node \
  @opentelemetry/exporter-trace-otlp-http
```

`nestjs-pino` replaces the built-in logger. Call `app.useLogger(app.get(Logger))` after creating the app,
or the startup logs use the default logger. [Chapter 49](../advanced/observability.md) covers the full setup.

Terminus provides indicators for HTTP, memory, disk, microservices and common databases. A Prisma check is
usually a small custom indicator that runs `SELECT 1`.

## Scheduling and health

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `@nestjs/schedule` | `@Cron`, `@Interval`, `@Timeout`, `SchedulerRegistry` | Recurring or delayed tasks in-process | Official |
| `@nestjs/terminus` | `HealthCheckService` and indicators | Probes for Kubernetes or a load balancer | Official |

```bash
npm install @nestjs/schedule
npm install @nestjs/terminus
```

`@nestjs/schedule` runs inside the application process. With three replicas, a `@Cron()` method runs three
times. Use a distributed lock, or run one scheduler replica, as [Chapter 50](../advanced/production-deployment.md) explains.

## Testing and quality

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `@nestjs/testing` | `Test.createTestingModule` | Unit and integration tests | Official |
| `jest` | Test runner | The default for CommonJS projects | Community |
| `ts-jest` | TypeScript transform for Jest | Jest with TypeScript | Community |
| `@types/jest` | Jest types | TypeScript tests | Community |
| `supertest` | HTTP assertions | E2E tests | Community |
| `@types/supertest` | Supertest types | TypeScript E2E tests | Community |
| `vitest` | Test runner | ESM projects generated by the current CLI | Community |
| `oxlint` | Fast linter | Every project generated by the current CLI | Community |
| `prettier` | Formatter | Consistent formatting | Community |
| `@faker-js/faker` | Test data | Realistic fixtures | Community |
| `@nestjs/cli` | `nest build`, `nest generate`, `nest start` | Every project | Official |
| `@nestjs/schematics` | Generators used by the CLI | With the CLI | Official |

```bash
npm install -D @nestjs/cli @nestjs/schematics typescript
npm install -D jest ts-jest @types/jest supertest @types/supertest
npm install -D oxlint prettier
```

The current Nest CLI asks whether to use ESM with Vitest or CommonJS with Jest. Generated projects use
oxlint, not ESLint. If you add ESLint to an existing project, keep one linter as the source of truth;
running both produces duplicate and sometimes contradictory errors.

`@nestjs/testing` is a runtime dependency of the test harness but is usually installed as a dev dependency
in application projects. It is not needed in production.

## Utilities

| Package | Provides | Add it when | Owner |
|---|---|---|---|
| `uuid` | UUID generation | You need UUID v4 or v7 strings | Community |
| `nanoid` | Short random ids | URL-safe short ids | Community |
| `dayjs` | Date formatting and arithmetic | You need more than `Intl` and `Date` | Community |
| `p-limit` | Concurrency limit | You fan out many async calls | Community |
| `p-retry` | Retry helper | You want a small retry utility | Community |

Node.js already provides `crypto.randomUUID()` and `Intl.DateTimeFormat`. Add a package only when it removes
real code, not because it is familiar.

## Minimal sets

These are starting points, not requirements. Add a package when the feature needs it.

```bash
# REST API with PostgreSQL and JWT
npm install @nestjs/config @nestjs/jwt argon2
npm install @prisma/client
npm install class-validator class-transformer
npm install helmet
```

```bash
# API plus background jobs and cache
npm install @nestjs/bullmq bullmq ioredis
npm install @nestjs/schedule
```

```bash
# AI service with vector search
npm install openai @qdrant/js-client-rest
npm install @nestjs/config
```

```bash
# Production observability
npm install nestjs-pino pino-http prom-client
npm install @nestjs/terminus
```

| Project type | Usually skip |
|---|---|
| Small internal API | Redis, queue, tracing, Swagger |
| Prototype | Passport, TypeORM if Prisma is chosen, a second cache |
| Worker only | Swagger, WebSockets, static file serving |
| Read-heavy API | Passport if an upstream gateway authenticates |

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Installing both Prisma and TypeORM | Two schemas, two migration histories | Pick one |
| Installing `@nestjs/platform-express` and Fastify | Confusing adapter behaviour | Pick one platform |
| Using `cache-manager` and `ioredis` for the same cache | Two TTLs, two invalidation paths | One owner per key |
| Putting `prisma` in `dependencies` | A CLI in the production image | Move it to `devDependencies` |
| Forgetting `prisma generate` in the build | The client is missing at runtime | Run it before `nest build` ships |
| Adding `@nestjs/microservices` without a transport client | The transport fails to start | Install `amqplib` or `kafkajs` |
| Mixing Socket.IO and `ws` clients | The handshake fails | Match the adapter and the client |
| Using an ESM-only package in CommonJS | `ERR_REQUIRE_ESM` at startup | Upgrade the module system or pin a compatible major |
| Two linters | Duplicate and conflicting errors | One linter, one config |
| Installing a package for a few lines | A dependency to audit and update | Use the platform API first |

## Verifying a dependency

Before adding a package, check four things:

```bash
npm view <package> version
npm view <package> peerDependencies
npm view <package> engines
npm view <package> repository.url
```

| Check | Why |
|---|---|
| Latest version | Avoid a version with a known bug |
| Peer dependencies | A mismatched NestJS major breaks at runtime |
| `engines` | The package may require a newer Node.js |
| Repository | An unmaintained package is a long-term cost |
| Weekly downloads | Low usage is not disqualifying, but investigate |
| License | A license incompatible with the product is a legal problem |

Run `npm audit` after installing, and read the advisory rather than applying a blind `npm audit fix`. A major
version bump can break the API the code depends on.

## Related pages

- Decorators by package: [Decorator Reference](decorators.md)
- Commands: [CLI Reference](cli.md)
- Configuration: [Configuration](../infrastructure/configuration.md)
- Testing tools: [Jest Testing](../testing/jest-nestjs.md)
- Deployment: [Deployment](../advanced/production-deployment.md)
