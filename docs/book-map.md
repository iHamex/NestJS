# Book Map

This page is the full plan for the book. It shows every part, what each part teaches, the level it assumes
and what you should know before you start it.

!!! note "Terms appear here before their chapter"

    The map names topics such as DTOs, JWT, RBAC and CQRS so you can see the whole journey. Each one is
    explained from scratch in the chapter that teaches it. This page is a plan, not a lesson.

!!! info "What is available"

    54 teaching chapters, a build-along capstone and six reference pages are written and published. A
    chapter is only marked available when it contains complete teaching content, never because a file
    exists. Chapters 24 to 30 were reviewed for structure, cross-links, tool consistency and the framework
    claims named in the change log; a page that still carries a visible `Check before publishing` note has
    at least one claim that must be confirmed against the named library version before release.

## The levels

| Level | What it assumes | What it gives you |
|---|---|---|
| **Beginner** | You can use a computer and a terminal, but may never have written code. | The vocabulary and the first working programs. |
| **Intermediate** | You can write a small API and read TypeScript. | The tools a real backend needs: a database, auth, queues, tests. |
| **Advanced** | You have shipped and operated a service. | Architecture, failure, performance and production trade-offs. |

A chapter's level is the level of its explanations, not a gate. A beginner can read an advanced chapter and
skip the parts that do not apply yet.

## Before you start each part

| Part | Before the first chapter, you need |
|---|---|
| I. Getting Started | Nothing beyond a computer and the ability to install a program. |
| II. Language Foundations | Part I, or some experience with any programming language. |
| III. NestJS Fundamentals | Part II: functions, objects, promises and TypeScript types. |
| IV. API Development | Part III: modules, controllers, providers and the request lifecycle. |
| V. Databases | Part IV, plus a running PostgreSQL 16 instance and Node.js 24. |
| VI. Authentication and Security | Part V: tables, unique constraints and migrations. |
| VII. External Services and Infrastructure | Part VI, plus Docker, Redis and a terminal you can run several services from. |
| VIII. Real-Time Communication | Part IV and Part VII: HTTP, modules and a running server. |
| IX. AI and Vector Search | Part IV and Part V: an API, a database and an HTTP client. |
| X. Testing and Quality | Part IV: you need something worth testing. |
| XI. Architecture and Design | Parts III to X, or equivalent experience on a real service. |
| XII. Advanced Engineering | Part XI and at least one deployed application you have operated. |

The capstone assumes the whole book. Start it after Part XII, or use it as a revision project and open the
chapters as each stage needs them.

## Part I: Getting Started

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [Introduction](getting-started/introduction.md) | How the book works, learning paths, conventions | Beginner | :material-check-circle:{ .available } Available |
| [Backend Basics](getting-started/backend-development.md) | Servers, clients, HTTP, JSON, APIs, databases | Beginner | :material-check-circle:{ .available } Available |
| [Environment Setup](getting-started/development-environment.md) | Terminal, Node.js, npm, Git, VS Code, debugging | Beginner | :material-check-circle:{ .available } Available |

## Part II: Language Foundations

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [JavaScript](javascript/fundamentals.md) | Values, functions, objects, promises, the event loop | Beginner | :material-check-circle:{ .available } Available |
| [TypeScript](typescript/from-zero.md) | Types, generics, narrowing, decorators, runtime vs compile time | Beginner | :material-check-circle:{ .available } Available |

## Part III: NestJS Fundamentals

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [NestJS Intro](nestjs/introduction.md) | What NestJS is, creating a project, running it | Beginner | :material-check-circle:{ .available } Available |
| [Modules](nestjs/modules.md) | Feature modules, re-exports, dynamic and async modules, boundaries | Beginner | :material-check-circle:{ .available } Available |
| [Controllers](nestjs/controllers.md) | Routes, parameters, bodies, status codes, wildcards, redirects, REST conventions | Beginner | :material-check-circle:{ .available } Available |
| [Decorators](nestjs/decorators.md) | Decorator groups, request decorators, custom decorators, `applyDecorators`, metadata, `Reflector` | Beginner | :material-check-circle:{ .available } Available |
| [Providers and DI](nestjs/providers.md) | Tokens, scopes, factories, request and durable providers, `ModuleRef`, lifecycle hooks, testing | Beginner | :material-check-circle:{ .available } Available |
| [Request Lifecycle](nestjs/lifecycle.md) | Middleware to guards to interceptors to pipes to controller, `ArgumentsHost` | Beginner | :material-check-circle:{ .available } Available |

## Part IV: API Development

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [Validation](nestjs/validation.md) | `class-validator`, `class-transformer`, whitelisting, serialization, custom rules | Intermediate | :material-check-circle:{ .available } Available |
| [Requests and Responses](nestjs/requests-responses.md) | Query parsing, serialization, pagination, filtering, versioning | Intermediate | :material-check-circle:{ .available } Available |
| [Error Handling](nestjs/error-handling.md) | HTTP exceptions, filters, error contracts, safe messages | Intermediate | :material-check-circle:{ .available } Available |
| [Middleware](nestjs/middleware.md) | Functional and class middleware, route scopes, body parsing, CORS, adapters, testing | Intermediate | :material-check-circle:{ .available } Available |
| [Pipes](nestjs/pipes.md) | Validation and transformation, built-in pipes, custom pipes | Intermediate | :material-check-circle:{ .available } Available |
| [Guards](nestjs/guards.md) | Authentication, roles, permissions, `ExecutionContext` | Intermediate | :material-check-circle:{ .available } Available |
| [Interceptors](nestjs/interceptors.md) | RxJS, response mapping, timeouts, caching, logging | Intermediate | :material-check-circle:{ .available } Available |
| [Swagger and OpenAPI](nestjs/swagger.md) | Documenting controllers, DTOs, auth and errors, Swagger UI tour and options | Intermediate | :material-check-circle:{ .available } Available |

## Part V: Databases, Prisma and TypeORM

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [Databases](databases/database-fundamentals.md) | Tables, keys, relations, indexes, transactions, SQL, PostgreSQL | Intermediate | :material-check-circle:{ .available } Available |
| [Prisma](databases/prisma.md) | Schema, client, migrations, CRUD, relations, seeding | Intermediate | :material-check-circle:{ .available } Available |
| [TypeORM](databases/typeorm.md) | Entities, data source, repositories, relations, migrations, query builder | Intermediate | :material-check-circle:{ .available } Available |
| [Advanced Databases](databases/advanced-database-engineering.md) | N+1, locking, isolation, deadlocks, query plans, pooling, read replicas | Intermediate | :material-check-circle:{ .available } Available |

## Part VI: Authentication and Security

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [Authentication Basics](security/authentication-fundamentals.md) | Password verifiers, sessions, cookies, bearer tokens, MFA, recovery and OIDC | Intermediate | :material-check-circle:{ .available } Available |
| [Passport Auth](security/nestjs-authentication.md) | Current first-party NestJS authentication, guards, password hashing, sessions and Passport context | Intermediate | :material-check-circle:{ .available } Available |
| [Authorization](security/authorization.md) | Policies, RBAC, resource ownership, multi-tenancy and deny-by-default rules | Intermediate | :material-check-circle:{ .available } Available |
| [Security](security/application-security.md) | Threat modeling, OWASP Top 10:2025, CSRF, CORS, rate limits, secrets and supply chain | Intermediate | :material-check-circle:{ .available } Available |

## Part VII: External Services and Infrastructure

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [Configuration](infrastructure/configuration.md) | `@nestjs/config`, environment validation, typed namespaces, secrets | Intermediate | :material-check-circle:{ .available } Available |
| [HTTP Clients](infrastructure/http-clients.md) | NestJS HTTP client, timeouts, retries, idempotency, circuit breakers | Intermediate | :material-check-circle:{ .available } Available |
| [Redis Caching](infrastructure/redis-caching.md) | Cache-aside, TTLs, invalidation, stampedes, rate limits, pub/sub | Intermediate | :material-check-circle:{ .available } Available |
| [RabbitMQ](messaging/rabbitmq.md) | Exchanges, queues, acknowledgements, dead-letter queues | Intermediate | :material-check-circle:{ .available } Available |
| [Events](messaging/events.md) | Domain events, `EventEmitter2`, outbox, sagas | Intermediate | :material-check-circle:{ .available } Available |
| [Docker](infrastructure/docker.md) | Images, containers, Compose, multi-stage builds | Intermediate | :material-check-circle:{ .available } Available |
| [Background Jobs](infrastructure/background-jobs.md) | BullMQ workers, retries, cron, repeatable jobs, one scheduler across many instances | Intermediate | :material-check-circle:{ .available } Available |

## Part VIII: Real-Time Communication

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [WebSockets](realtime/websockets.md) | Gateways, rooms, broadcasting, authentication, scaling | Intermediate | :material-check-circle:{ .available } Available |
| [Server-Sent Events](realtime/streaming.md) | SSE, observable streams, AI response streaming | Intermediate | :material-check-circle:{ .available } Available |
| [File Uploads](realtime/file-uploads.md) | Multipart uploads, validation, object storage, presigned URLs | Intermediate | :material-check-circle:{ .available } Available |

## Part IX: AI and Vector Search

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [AI Integration](ai/ai-integration.md) | LLMs, embeddings, semantic search, RAG | Intermediate | :material-check-circle:{ .available } Available |
| [Qdrant](ai/qdrant.md) | Collections, points, payloads, filtering, hybrid search | Intermediate | :material-check-circle:{ .available } Available |
| [AI Backends](ai/ai-backends.md) | Ingestion, retrieval pipelines, cost and failure handling | Intermediate | :material-check-circle:{ .available } Available |

## Part X: Testing and Quality

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [Testing Basics](testing/testing-fundamentals.md) | Unit, integration and E2E tests, doubles, coverage | Intermediate | :material-check-circle:{ .available } Available |
| [Jest Testing](testing/jest-nestjs.md) | `Test.createTestingModule`, mocks, fixtures, CI | Intermediate | :material-check-circle:{ .available } Available |
| [Code Quality](testing/code-quality.md) | oxlint, Prettier, strict mode, reviews, pipelines | Intermediate | :material-check-circle:{ .available } Available |

## Part XI: Architecture and Design

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [Architecture Basics](architecture/software-architecture.md) | Separation of concerns, SOLID, clean and hexagonal design | Advanced | :material-check-circle:{ .available } Available |
| [Design Patterns](architecture/design-patterns.md) | Repository, strategy, factory, CQRS, mediator and when to stop | Advanced | :material-check-circle:{ .available } Available |
| [Domain-Driven Design](architecture/domain-driven-design.md) | Entities, value objects, aggregates, bounded contexts | Advanced | :material-check-circle:{ .available } Available |
| [Advanced Architecture](architecture/advanced-architecture.md) | Modular monoliths, microservices, sagas, multi-tenancy | Advanced | :material-check-circle:{ .available } Available |

## Part XII: Advanced Engineering

| Chapter | What you learn | Level | Status |
|---|---|---|---|
| [Performance](advanced/performance.md) | Event loop blocking, worker threads, query tuning, profiling, keep-alive | Advanced | :material-check-circle:{ .available } Available |
| [Reliability](advanced/reliability.md) | Timeouts, retries, backoff, circuit breakers, graceful shutdown | Advanced | :material-check-circle:{ .available } Available |
| [Observability](advanced/observability.md) | Structured logs, metrics, tracing, correlation IDs, alerts, a local stack | Advanced | :material-check-circle:{ .available } Available |
| [Deployment](advanced/production-deployment.md) | Builds, Nginx, TLS, CI/CD, blue-green, scaling, backups, SLO, RPO and RTO | Advanced | :material-check-circle:{ .available } Available |
| [Distributed Systems](advanced/distributed-systems.md) | CAP, partial failure, delivery guarantees, distributed locks, consensus | Advanced | :material-check-circle:{ .available } Available |
| [Advanced TypeScript](advanced/advanced-typescript.md) | Conditional and mapped types, branded types, type-safe APIs | Advanced | :material-check-circle:{ .available } Available |
| [Recipes](advanced/recipes.md) | Complete recipes for CRUD, auth, caching, queues, webhooks and uploads | Advanced | :material-check-circle:{ .available } Available |

## Capstone and reference library

| Page | What it gives you | Level | Status |
|---|---|---|---|
| [Build the Capstone](capstone.md) | One order API in eight stages, each with an acceptance check | All levels | :material-check-circle:{ .available } Available |
| [Glossary](glossary.md) | One-line meanings for every term, grouped by area | All levels | :material-check-circle:{ .available } Available |
| [Troubleshooting](troubleshooting.md) | The common errors readers hit, with the smallest fix | All levels | :material-check-circle:{ .available } Available |
| [Companion Code](companion-code.md) | The one-folder-per-chapter layout and how excerpts map to files | All levels | :material-check-circle:{ .available } Available |
| [Decorator Reference](reference/decorators.md) | Every NestJS decorator, grouped, with examples and mistakes | Intermediate | :material-check-circle:{ .available } Available |
| [Package Reference](reference/packages.md) | The packages used in real NestJS projects and when to use them | Intermediate | :material-check-circle:{ .available } Available |
| [CLI Reference](reference/cli.md) | Nest CLI, npm, npx, Prisma, Docker and Git commands | All levels | :material-check-circle:{ .available } Available |

## What is deliberately out of scope

These appear in the book only where a chapter needs them, and each has a named owner:

| Topic | Decision |
|---|---|
| Read replicas | A short section in [Advanced Databases](databases/advanced-database-engineering.md) and [Distributed Systems](advanced/distributed-systems.md). |
| Webhooks | A full recipe in [Recipes](advanced/recipes.md), plus signature guidance in [Security](security/application-security.md). |
| Disaster recovery | Backup, restore, RPO and RTO in [Deployment](advanced/production-deployment.md). A region-failover runbook is left to the platform docs. |
| PII deletion | Deletion and redaction rules in [Security](security/application-security.md); the data model belongs to the database chapters. |
| Contract tests | A short section in [Testing Basics](testing/testing-fundamentals.md); not a full chapter. |
| Testcontainers | A short section in [Testing Basics](testing/testing-fundamentals.md); Docker Compose remains the default. |
