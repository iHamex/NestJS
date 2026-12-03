# Build the Capstone

Reading a chapter feels like understanding. Building the same system without the chapter open is what
proves it. This page is one project, built in eight stages, where each stage adds the feature you just
learned and ends with a check that either passes or does not.

The project is an **orders API** for a small shop. Customers sign in, place orders, and receive a receipt
by email. Staff can list orders for their own shop. A nightly job closes stale drafts. That is small
enough to finish and large enough to need authentication, authorization, a database, a cache, a queue,
tests, metrics and a deployment.

## How to use this page

- Build a stage only after reading the chapters it lists.
- Do not copy a later stage into an earlier one. Each stage should run on its own.
- The "Done when" line is the acceptance test. If it does not pass, the stage is not finished.
- Keep a short log of what broke. That log is your revision notes.

```text
capstone/
  src/
    auth/
    orders/
    shops/
    jobs/
    health/
  prisma/schema.prisma
  test/
  docker-compose.yml
  Dockerfile
```

## Stage 1: A running API

**Read:** [NestJS Intro](nestjs/introduction.md), [Controllers](nestjs/controllers.md),
[Modules](nestjs/modules.md).

Create the project with CommonJS so the book's examples and Jest setup match.

```bash
npx @nestjs/cli new capstone --type cjs --package-manager npm
cd capstone
npm run start:dev
```

```text
[Nest] 51204  - 12/03/2026, 10:02:11 AM     LOG [NestFactory] Starting Nest application...
[Nest] 51204  - 12/03/2026, 10:02:11 AM     LOG [RoutesResolver] AppController {/}:
[Nest] 51204  - 12/03/2026, 10:02:11 AM     LOG [NestApplication] Nest application successfully started
```

Replace the generated greeting with a health route and add a version prefix.

```ts title="src/main.ts (excerpt)"
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('v1');
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}

void bootstrap();
```

```bash
curl -s http://localhost:3000/v1/health
```

```json
{ "status": "ok" }
```

**Done when:** `GET /v1/health` returns `200` and the process exits cleanly on `Ctrl+C`.

## Stage 2: The data model

**Read:** [Databases](databases/database-fundamentals.md), [Prisma](databases/prisma.md),
[Validation](nestjs/validation.md).

Start PostgreSQL with Compose, then describe four tables: `Shop`, `User`, `Order` and `OrderItem`.

```yaml title="docker-compose.yml"
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: capstone
      POSTGRES_PASSWORD: capstone
      POSTGRES_DB: capstone
    ports:
      - '5432:5432'
    volumes:
      - db-data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U capstone -d capstone']
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  db-data:
```

```prisma title="prisma/schema.prisma (excerpt)"
model Shop {
  id     Int     @id @default(autoincrement())
  name   String
  orders Order[]
}

model User {
  id           Int    @id @default(autoincrement())
  email        String @unique
  passwordHash String
  shopId       Int
  shop         Shop   @relation(fields: [shopId], references: [id])
}

model Order {
  id        Int         @id @default(autoincrement())
  shopId    Int
  status    String      @default("draft")
  totalCents Int        @default(0)
  createdAt DateTime    @default(now()) @db.Timestamptz(3)
  items     OrderItem[]

  @@index([shopId, createdAt])
}

model OrderItem {
  id        Int   @id @default(autoincrement())
  orderId   Int
  productId Int
  quantity  Int
  unitCents Int

  @@index([orderId])
}
```

```bash
npx prisma migrate dev --name init
```

**Done when:** the migration applies, `npx prisma studio` shows the tables, and inserting the same email
twice is rejected by the database.

## Stage 3: Sign-in

**Read:** [Authentication Basics](security/authentication-fundamentals.md),
[Passport Auth](security/nestjs-authentication.md).

Add sign-up and sign-in, hash passwords with the framework's hasher, and turn every other route into a
protected route by default.

```ts title="src/auth/auth.controller.ts (excerpt)"
@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentials: CredentialsService,
    private readonly signIn: SignInService,
  ) {}

  @Post('sign-in')
  @HttpCode(200)
  async signInWithPassword(@Body() body: SignInDto) {
    const user = await this.credentials.verify(body.email, body.password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    await this.signIn.signIn(user.id, { method: 'password' });
    return { id: user.id, email: user.email };
  }
}
```

**Done when:** a request without a session cookie gets `401`, a correct password gets `200` and a cookie,
and the response body contains no `passwordHash`.

## Stage 4: Ownership

**Read:** [Authorization](security/authorization.md), [Guards](nestjs/guards.md).

Every order query is filtered by the shop in the authenticated user's token, never by a value from the
query string.

```ts title="src/orders/orders.service.ts (excerpt)"
async findOne(orderId: number, shopId: number) {
  const order = await this.prisma.order.findFirst({
    where: { id: orderId, shopId },
  });

  if (!order) {
    throw new NotFoundException('Order not found.');
  }

  return order;
}
```

Returning `404` rather than `403` for another shop's order avoids confirming that the id exists.

**Done when:** a user from shop A receives `404` for an order in shop B, and the access matrix in
[Authorization](security/authorization.md) is written down and tested.

## Stage 5: Speed

**Read:** [Redis Caching](infrastructure/redis-caching.md),
[Advanced Databases](databases/advanced-database-engineering.md).

Cache the product catalogue, which changes rarely, and leave orders uncached, because their correctness
matters more than their latency.

```ts title="src/catalog/catalog.service.ts (excerpt)"
async list(shopId: number) {
  const key = `catalog:${shopId}:v1`;
  const cached = await this.cache.get(key);
  if (cached) return cached;

  const products = await this.prisma.product.findMany({ where: { shopId } });
  await this.cache.set(key, products, 300);
  return products;
}
```

**Done when:** the second request for the same shop is served without a database query, a write
invalidates the key, and a stale value disappears within five minutes at worst.

## Stage 6: Background work

**Read:** [Background Jobs](infrastructure/background-jobs.md), [Events](messaging/events.md).

Move receipt emails out of the request. Enqueue a job with a deterministic id, and let a worker retry it.

```ts title="src/orders/orders.service.ts (excerpt)"
await this.emails.add(
  'receipt',
  { orderId: order.id },
  { jobId: `receipt-${order.id}`, attempts: 5, backoff: { type: 'exponential', delay: 1000 } },
);
```

**Done when:** placing an order returns before the email is sent, the same order enqueued twice produces
one job, and a forced failure is retried and then visible in the failed set.

## Stage 7: Visibility

**Read:** [Observability](advanced/observability.md), [Reliability](advanced/reliability.md).

Add a request id, structured logs, one counter and one histogram, and readiness that checks the database.

```ts title="src/metrics/metrics.interceptor.ts (excerpt)"
const labels = {
  method: request.method,
  route: request.route?.path ?? 'unknown',
  status: String(status),
};
```

**Done when:** a log line for one request can be found by its `x-request-id`, `/metrics` returns a
histogram with real buckets, and readiness returns `503` when the database is stopped.

## Stage 8: A deploy

**Read:** [Docker](infrastructure/docker.md), [Deployment](advanced/production-deployment.md).

Build a multi-stage image, run migrations as a separate step, and keep secrets in the environment.

```bash
docker build -t capstone:local .
docker run --rm -p 3000:3000 --env-file .env.production capstone:local
```

**Done when:** the container runs as a non-root user, `docker run` with no environment variables fails
with a readable configuration error, and a rolling restart drops no requests during a load test.

## The finishing check

Run the whole thing once from an empty database, with no chapter open.

```bash
docker compose up -d
npx prisma migrate deploy
npm run test:e2e
curl -s http://localhost:3000/v1/health/ready
```

If every command succeeds, you have built the system the book describes. The next step is not another
chapter; it is changing one requirement and seeing which stages must change with it.

## Related chapters

- [Book Map](book-map.md): the chapters behind each stage.
- [Companion Code](companion-code.md): where the runnable folders live.
- [Testing Basics](testing/testing-fundamentals.md): how to test each stage.
- [Deployment](advanced/production-deployment.md): the production concerns in stage 8.
