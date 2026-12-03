# Glossary

You are reading a chapter and a word appears that you have already met but cannot quite remember. This
page exists for that moment. It gives each term a plain-English meaning and a link to the chapter that
teaches it properly.

A glossary entry is a reminder, not a lesson. If a definition still feels unclear, open the chapter in
the last column.

## How to use this page

- Read the middle column first. It answers "what does this word mean?" in one sentence.
- If the sentence is not enough, follow the link. The chapter explains the problem, a small example and
  the common mistakes.
- Terms are grouped by the part of the book that owns them, not alphabetically, because related words
  are easier to learn together.

## Language and runtime

| Term | Plain-English meaning | Taught in |
|---|---|---|
| **Runtime** | The program that runs your code, for example Node.js for JavaScript outside a browser. | [Introduction](getting-started/introduction.md) |
| **Node.js** | A runtime that executes JavaScript on a server. | [Backend Basics](getting-started/backend-development.md) |
| **npm** | The package manager that downloads and records libraries. | [Environment Setup](getting-started/development-environment.md) |
| **Promise** | A placeholder for a value that will arrive later, either successfully or with an error. | [JavaScript](javascript/fundamentals.md) |
| **Event loop** | The queue that lets one thread run many waiting tasks in turn. | [JavaScript](javascript/fundamentals.md) |
| **Closure** | A function that remembers the variables where it was created. | [JavaScript](javascript/fundamentals.md) |
| **Module** | One file or package that exports values for other files to import. | [JavaScript](javascript/fundamentals.md) |
| **CommonJS** | The older Node.js module format built on `require()` and `module.exports`. | [JavaScript](javascript/fundamentals.md) |
| **ESM** | The modern module format built on `import` and `export`. | [JavaScript](javascript/fundamentals.md) |
| **Type** | A label that describes which values are allowed, such as `string` or `number`. | [TypeScript](typescript/from-zero.md) |
| **Generic** | A type with a placeholder, so one function can work with many value types safely. | [TypeScript](typescript/from-zero.md) |
| **Union** | A type that allows one of several shapes, written with `|`. | [TypeScript](typescript/from-zero.md) |
| **Narrowing** | Using a runtime check so the compiler knows a more specific type. | [TypeScript](typescript/from-zero.md) |
| **Decorator** | A `@Name()` label above code that adds behaviour or metadata. | [Decorators](nestjs/decorators.md) |
| **Declaration file** | A `.d.ts` file that describes the types of JavaScript code. | [TypeScript](typescript/from-zero.md) |

## HTTP and the web

| Term | Plain-English meaning | Taught in |
|---|---|---|
| **Server** | A program that waits for requests and answers them. | [Backend Basics](getting-started/backend-development.md) |
| **Client** | The program that sends a request, such as a browser or a mobile app. | [Backend Basics](getting-started/backend-development.md) |
| **HTTP** | The text protocol a client and server use to exchange requests and responses. | [Backend Basics](getting-started/backend-development.md) |
| **API** | A set of routes and rules a server offers so other programs can use it. | [Backend Basics](getting-started/backend-development.md) |
| **JSON** | A text format for structured data, built from objects, arrays, strings and numbers. | [Backend Basics](getting-started/backend-development.md) |
| **Endpoint** | One address and method a server answers, such as `GET /orders`. | [Controllers](nestjs/controllers.md) |
| **Status code** | A three-digit number that summarises the result, such as `404`. | [Controllers](nestjs/controllers.md) |
| **Header** | A name and value sent with a request or response, such as `Content-Type`. | [Requests and Responses](nestjs/requests-responses.md) |
| **Cookie** | A small value the browser stores and sends back to the same site. | [Authentication Basics](security/authentication-fundamentals.md) |
| **CORS** | A browser rule that decides whether another origin may read a response. | [Middleware](nestjs/middleware.md) |
| **Idempotent** | Safe to run more than once with the same result. | [Reliability](advanced/reliability.md) |

## NestJS

| Term | Plain-English meaning | Taught in |
|---|---|---|
| **Module** | A class that groups related controllers and providers. | [Modules](nestjs/modules.md) |
| **Controller** | A class whose methods answer routes. | [Controllers](nestjs/controllers.md) |
| **Provider** | A class or value that NestJS creates and gives to whoever asks for it. | [Providers and DI](nestjs/providers.md) |
| **Dependency injection** | Letting a class receive what it needs instead of creating it. | [Providers and DI](nestjs/providers.md) |
| **Guard** | A check that runs before a handler and can refuse the request. | [Guards](nestjs/guards.md) |
| **Pipe** | A step that validates or transforms a handler argument. | [Pipes](nestjs/pipes.md) |
| **Interceptor** | A step that can run code before and after a handler. | [Interceptors](nestjs/interceptors.md) |
| **Exception filter** | The class that turns a thrown error into a response. | [Error Handling](nestjs/error-handling.md) |
| **Middleware** | A function that runs before routing and receives the raw request. | [Middleware](nestjs/middleware.md) |
| **DTO** | Data transfer object: a class that describes the shape of data crossing a boundary. | [Validation](nestjs/validation.md) |
| **Request lifecycle** | The fixed order of middleware, guards, interceptors, pipes, handler and filter. | [Request Lifecycle](nestjs/lifecycle.md) |
| **Swagger** | A page that lists your API and lets you try requests. | [Swagger and OpenAPI](nestjs/swagger.md) |

## Databases

| Term | Plain-English meaning | Taught in |
|---|---|---|
| **Relational database** | A store that keeps data in tables with rows and columns and enforces relationships. | [Databases](databases/database-fundamentals.md) |
| **SQL** | The language used to read and change relational data. | [Databases](databases/database-fundamentals.md) |
| **Primary key** | The column that uniquely identifies each row. | [Databases](databases/database-fundamentals.md) |
| **Foreign key** | A column that points at a row in another table and protects the reference. | [Databases](databases/database-fundamentals.md) |
| **Index** | A lookup structure that lets the database find rows without scanning the table. | [Databases](databases/database-fundamentals.md) |
| **Transaction** | A group of changes that either all commit or all roll back. | [Databases](databases/database-fundamentals.md) |
| **Isolation level** | The rule for what one transaction may see of another's unfinished work. | [Advanced Databases](databases/advanced-database-engineering.md) |
| **ORM** | A library that maps tables to code objects and builds queries for you. | [Prisma](databases/prisma.md) |
| **Migration** | A versioned file that changes the database schema. | [Prisma](databases/prisma.md) |
| **N+1 query** | One query for a list, then one more query per row. | [Advanced Databases](databases/advanced-database-engineering.md) |
| **Connection pool** | A small set of reusable database connections shared by requests. | [Advanced Databases](databases/advanced-database-engineering.md) |
| **Read replica** | A copy of the database that serves reads and may lag behind the primary. | [Advanced Databases](databases/advanced-database-engineering.md) |

## Security

| Term | Plain-English meaning | Taught in |
|---|---|---|
| **Authentication** | Proving who the caller is. | [Authentication Basics](security/authentication-fundamentals.md) |
| **Authorization** | Deciding what a known caller may do. | [Authorization](security/authorization.md) |
| **Credential** | Evidence offered to prove an identity, such as a password. | [Authentication Basics](security/authentication-fundamentals.md) |
| **Hash** | A one-way transformation of a value, used to store passwords safely. | [Authentication Basics](security/authentication-fundamentals.md) |
| **Salt** | A unique random value added to a password before hashing. | [Authentication Basics](security/authentication-fundamentals.md) |
| **Session** | Server-side state that records an authenticated period. | [Passport Auth](security/nestjs-authentication.md) |
| **JWT** | A signed token format that carries claims such as subject and expiry. | [Authentication Basics](security/authentication-fundamentals.md) |
| **Refresh token** | A longer-lived credential used only to obtain a new access token. | [Authentication Basics](security/authentication-fundamentals.md) |
| **CSRF** | An attack where another site makes the browser send a request the user did not intend. | [Security](security/application-security.md) |
| **Least privilege** | Giving every account and service only the permissions it needs. | [Security](security/application-security.md) |
| **Secret rotation** | Replacing a credential on a schedule or after a suspected leak. | [Security](security/application-security.md) |

## Infrastructure and messaging

| Term | Plain-English meaning | Taught in |
|---|---|---|
| **Docker image** | A packaged filesystem and start command for a container. | [Docker](infrastructure/docker.md) |
| **Container** | One running instance of an image. | [Docker](infrastructure/docker.md) |
| **Compose** | A file that starts several containers together. | [Docker](infrastructure/docker.md) |
| **Cache** | A fast copy of data kept to avoid repeating slow work. | [Redis Caching](infrastructure/redis-caching.md) |
| **TTL** | Time to live: how long a stored value stays valid. | [Redis Caching](infrastructure/redis-caching.md) |
| **Queue** | A waiting line of messages or jobs processed later. | [RabbitMQ](messaging/rabbitmq.md) |
| **Broker** | The server that stores and delivers messages between programs. | [RabbitMQ](messaging/rabbitmq.md) |
| **Acknowledged** | Confirming to the broker that a message was handled, so it can be removed. | [RabbitMQ](messaging/rabbitmq.md) |
| **Dead-letter queue** | A queue for messages that failed repeatedly, kept for inspection. | [RabbitMQ](messaging/rabbitmq.md) |
| **Job** | A unit of work handed to a background worker. | [Background Jobs](infrastructure/background-jobs.md) |
| **Cron** | A schedule written as five fields for minute, hour, day, month and weekday. | [Background Jobs](infrastructure/background-jobs.md) |
| **Worker** | A process that takes jobs from a queue and runs them. | [Background Jobs](infrastructure/background-jobs.md) |

## Reliability and operations

| Term | Plain-English meaning | Taught in |
|---|---|---|
| **Timeout** | A maximum time to wait before giving up. | [Reliability](advanced/reliability.md) |
| **Retry** | Trying a failed operation again. | [Reliability](advanced/reliability.md) |
| **Backoff** | Waiting longer between each retry. | [Reliability](advanced/reliability.md) |
| **Jitter** | Random variation added to a delay so clients do not retry together. | [Reliability](advanced/reliability.md) |
| **Circuit breaker** | A switch that stops calls after repeated failures. | [Reliability](advanced/reliability.md) |
| **Bulkhead** | A limit that keeps one workload from consuming every shared resource. | [Reliability](advanced/reliability.md) |
| **Load shedding** | Rejecting work early to protect the system. | [Reliability](advanced/reliability.md) |
| **Readiness probe** | A check that tells the load balancer whether a replica can serve traffic. | [Reliability](advanced/reliability.md) |
| **SLO** | Service level objective: a measured reliability target. | [Reliability](advanced/reliability.md) |
| **Error budget** | The failure an SLO allows before work pauses. | [Reliability](advanced/reliability.md) |
| **Observability** | Answering new questions about a running system from its logs, metrics and traces. | [Observability](advanced/observability.md) |
| **Metric** | A number that changes over time, such as a request counter. | [Observability](advanced/observability.md) |
| **Trace** | The path of one request across services, made of timed spans. | [Observability](advanced/observability.md) |
| **Span** | One timed operation inside a trace. | [Observability](advanced/observability.md) |
| **Cardinality** | The number of distinct values a metric label can take. | [Observability](advanced/observability.md) |
| **Saturation** | How close a resource is to its limit. | [Performance](advanced/performance.md) |
| **p95** | The value below which 95 percent of requests fall. | [Performance](advanced/performance.md) |

## Architecture and distributed systems

| Term | Plain-English meaning | Taught in |
|---|---|---|
| **Coupling** | How much one part of the code must change when another part changes. | [Architecture Basics](architecture/software-architecture.md) |
| **Hexagonal architecture** | Organising code so business rules sit in the middle and outside tools plug in at the edges. | [Architecture Basics](architecture/software-architecture.md) |
| **Value object** | A small immutable type defined by its values, such as money. | [Domain-Driven Design](architecture/domain-driven-design.md) |
| **Aggregate** | A cluster of objects changed together through one root. | [Domain-Driven Design](architecture/domain-driven-design.md) |
| **CQRS** | Separating the write model from the read model. | [Design Patterns](architecture/design-patterns.md) |
| **Saga** | A multi-step workflow that compensates earlier steps when a later one fails. | [Advanced Architecture](architecture/advanced-architecture.md) |
| **Outbox** | A table that stores events in the same transaction as the data change, then publishes them. | [Advanced Architecture](architecture/advanced-architecture.md) |
| **Partial failure** | One part of a distributed system failing while the rest keeps working. | [Distributed Systems](advanced/distributed-systems.md) |
| **Partition** | A network split that stops two groups of machines from talking. | [Distributed Systems](advanced/distributed-systems.md) |
| **Primary** | The database node that accepts writes. | [Distributed Systems](advanced/distributed-systems.md) |
| **Replica** | A copy of a database that follows the primary. | [Distributed Systems](advanced/distributed-systems.md) |
| **Quorum** | A majority of nodes that must agree before an operation counts. | [Distributed Systems](advanced/distributed-systems.md) |
| **Consensus** | Agreement among nodes on one value or one order of events. | [Distributed Systems](advanced/distributed-systems.md) |
| **Fencing token** | A number that lets a resource reject a write from an old lock holder. | [Distributed Systems](advanced/distributed-systems.md) |
| **Clock skew** | A difference between two machines' clocks. | [Distributed Systems](advanced/distributed-systems.md) |
| **Replication lag** | How far a replica is behind its primary. | [Advanced Databases](databases/advanced-database-engineering.md) |

## Testing

| Term | Plain-English meaning | Taught in |
|---|---|---|
| **Unit test** | A test of one small piece with its dependencies replaced. | [Testing Basics](testing/testing-fundamentals.md) |
| **Integration test** | A test of several real pieces together, often with a real database. | [Testing Basics](testing/testing-fundamentals.md) |
| **End-to-end test** | A test that drives the running application over HTTP. | [Testing Basics](testing/testing-fundamentals.md) |
| **Test double** | A stand-in for a real dependency. | [Testing Basics](testing/testing-fundamentals.md) |
| **Mock** | A double with expectations about the calls it should receive. | [Testing Basics](testing/testing-fundamentals.md) |
| **Fixture** | Reusable test data. | [Jest Testing](testing/jest-nestjs.md) |
| **Coverage** | The share of code that tests executed. | [Testing Basics](testing/testing-fundamentals.md) |
| **Flaky test** | A test that passes and fails without a code change. | [Testing Basics](testing/testing-fundamentals.md) |
| **Contract test** | A test that checks two programs still agree on the shape of their messages. | [Testing Basics](testing/testing-fundamentals.md) |

## Related chapters

- [Book Map](book-map.md): the full curriculum and the level of each chapter.
- [Troubleshooting](troubleshooting.md): what to do when a command or example fails.
- [Introduction](getting-started/introduction.md): how the book works and how to read it.
