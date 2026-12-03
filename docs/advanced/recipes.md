# Recipes

The concepts are in place. What is missing is the shape of a finished feature: the files, the order of the
steps, the check that proves it works. This chapter is a set of recipes, each one a small vertical slice
that can be copied into a project and adapted.

Every recipe follows the same form: when to use it, the files it touches, the code, and a checklist of the
mistakes that usually break it.

## What you will learn

- A complete CRUD resource with cursor pagination and a stable response shape
- Password login with short-lived access tokens and rotating refresh tokens
- Cache-aside reads with explicit invalidation on write
- A background job queue with retries, backoff and idempotency
- A webhook endpoint with signature verification and replay protection
- A presigned upload flow that keeps file bytes off the API server
- A per-key rate limit that returns a useful `Retry-After`
- How to test each recipe without a live dependency

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Recipe** | A complete, adaptable implementation of one common feature. |
| **Cursor** | A value that marks a position in a sorted list. |
| **Access token** | A short-lived credential sent with each request. |
| **Refresh token** | A long-lived credential used to obtain a new access token. |
| **Rotation** | Replacing a refresh token on every use. |
| **Cache-aside** | The app reads the cache, then the database, then fills the cache. |
| **Invalidation** | Removing a cache entry when the data changes. |
| **Job** | A unit of work handed to a background worker. |
| **Idempotency key** | A value that makes a repeated request return the first result. |
| **Webhook** | An HTTP call from a provider to your server when something happens. |
| **HMAC** | A keyed hash used to prove a message came from someone with the key. |
| **Presigned URL** | A temporary URL that grants upload or download access. |
| **Rate limit** | A cap on requests per client per time window. |

## Feature map

Each recipe is one feature: the files it touches, what it depends on, and the checks that keep it correct.

| Recipe | Files | Depends on |
|---|---|---|
| CRUD resource | controller, service, DTO, repository | Prisma, validation |
| Login and refresh | auth module, session table, guard | `PasswordHasher`, `@nestjs/jwt` |
| Cache-aside | cache service, repository | Redis |
| Background job | queue module, processor, producer | BullMQ |
| Webhook | controller, signature guard, event table | raw body, HMAC |
| Presigned upload | upload controller, storage adapter | S3-compatible storage |
| Per-key limit | guard, Redis counter | Redis |

## Recipe 1: A CRUD resource

This is the base shape for a list, a read, a create, an update and a delete. It uses cursor pagination so
the cost does not grow with the page number, and every query is filtered by the tenant from the
authenticated user.

**Files**

```text
src/orders/
  orders.module.ts
  orders.controller.ts
  orders.service.ts
  dto/create-order.dto.ts
  dto/list-orders.query.ts
```

```ts title="src/orders/dto/create-order.dto.ts"
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  Max,
  Min,
  Positive,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateOrderItemDto {
  @IsInt()
  @Positive()
  productId!: number;

  @IsInt()
  @Min(1)
  @Max(20)
  quantity!: number;
}

export class CreateOrderDto {
  @IsInt()
  @Positive()
  customerId!: number;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}
```

```ts title="src/orders/dto/update-order.dto.ts"
import { PartialType } from '@nestjs/mapped-types';
import { CreateOrderDto } from './create-order.dto';

export class UpdateOrderDto extends PartialType(CreateOrderDto) {}
```

`PartialType` copies every validator and makes the fields optional, so an update does not require the whole
order. `@nestjs/mapped-types` is installed with `@nestjs/swagger`; if it is missing, install it directly.

```ts title="src/orders/dto/list-orders.query.ts"
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class ListOrdersQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Positive()
  cursor?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
```

```ts title="src/orders/orders.service.ts"
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersQuery } from './dto/list-orders.query';
import { UpdateOrderDto } from './dto/update-order.dto';

const orderFields = {
  id: true,
  status: true,
  totalCents: true,
  createdAt: true,
} as const;

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(tenantId: number, query: ListOrdersQuery) {
    const rows = await this.prisma.order.findMany({
      where: { tenantId },
      select: orderFields,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > query.limit;
    const items = hasMore ? rows.slice(0, query.limit) : rows;
    const last = items[items.length - 1];

    return {
      items,
      nextCursor: hasMore && last ? last.id : null,
    };
  }

  async findOne(tenantId: number, id: number) {
    const order = await this.prisma.order.findFirst({
      where: { id, tenantId },
      select: orderFields,
    });

    if (!order) {
      throw new NotFoundException('Order not found.');
    }

    return order;
  }

  async create(tenantId: number, dto: CreateOrderDto) {
    return this.prisma.order.create({
      data: {
        tenantId,
        customerId: dto.customerId,
        items: { create: dto.items },
      },
      select: orderFields,
    });
  }

  async update(tenantId: number, id: number, dto: UpdateOrderDto) {
    const result = await this.prisma.order.updateMany({
      where: { id, tenantId },
      data: { customerId: dto.customerId },
    });

    if (result.count === 0) {
      throw new NotFoundException('Order not found.');
    }

    return this.findOne(tenantId, id);
  }

  async remove(tenantId: number, id: number) {
    const result = await this.prisma.order.deleteMany({
      where: { id, tenantId },
    });

    if (result.count === 0) {
      throw new NotFoundException('Order not found.');
    }
  }
}
```

```ts title="src/orders/orders.controller.ts"
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersQuery } from './dto/list-orders.query';
import { UpdateOrderDto } from './dto/update-order.dto';
import { OrdersService } from './orders.service';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListOrdersQuery) {
    return this.orders.list(user.shopId, query);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.orders.findOne(user.shopId, id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOrderDto) {
    return this.orders.create(user.shopId, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateOrderDto,
  ) {
    return this.orders.update(user.shopId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.orders.remove(user.shopId, id);
  }
}
```

`@CurrentUser()` is the parameter decorator from [Decorators](../nestjs/decorators.md); it returns the
`request.user` object that the authentication guard attached. `AuthUser` is that object's type, `{ id,
shopId }`, which is exactly what the guard in Recipe 2 puts on the request.

`updateMany` and `deleteMany` include `tenantId` in the `where` clause, so a caller cannot change another
shop's order by guessing its id. A count of zero means "not found or not yours", and both cases return
`404`, which does not confirm that the row exists.

**Checklist**

| Check | Why |
|---|---|
| `take: limit + 1` | Detects a next page without a second query |
| `nextCursor` is `null` at the end | The client has a clear stop condition |
| `limit` is capped at 100 | A client cannot request the whole table |
| The tenant comes from the token | A query parameter can be forged |
| The response selects fields | No accidental column leak |
| The tenant is in every `where` | Read, update and delete cannot cross shops |

Run one request with `limit=2` and a cursor from the first page. Confirm the second page starts after the
last item and that the final page returns `nextCursor: null`.

## Recipe 2: Login and refresh

This recipe stores an opaque refresh token, hashed, and rotates it on every use. A stolen refresh token
works once, and the legitimate client's next refresh fails, which signals a compromise.

**Files**

```text
src/auth/
  auth.module.ts
  auth.controller.ts
  auth.service.ts
  token.service.ts
  jwt.guard.ts
prisma/schema.prisma   (Session model)
```

```prisma title="prisma/schema.prisma (excerpt)"
model Session {
  id           String   @id @default(cuid())
  userId       Int
  shopId       Int
  refreshHash  String
  expiresAt    DateTime
  revokedAt    DateTime?
  createdAt    DateTime @default(now())

  user         User     @relation(fields: [userId], references: [id])

  @@index([userId])
}
```

```ts title="src/auth/auth.service.ts"
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PasswordHasher } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service';
import { TokenService } from './token.service';

export const accessTokenTtlSeconds = 900;
export const refreshTokenTtlMs = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordHasher,
  ) {}

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });

    // A missing user still runs a dummy hash check, so response time does not
    // reveal whether the email exists.
    const valid = await this.passwords.verify(password, user?.passwordHash ?? undefined);

    if (!valid || !user) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    if (this.passwords.needsRehash(user.passwordHash)) {
      const upgraded = await this.passwords.hash(password);
      await this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: upgraded },
      });
    }

    return this.issue(user.id, user.shopId);
  }

  async refresh(rawToken: string) {
    const hash = this.tokens.hash(rawToken);

    // Look up revoked sessions too: a reused token is evidence of theft.
    const session = await this.prisma.session.findFirst({
      where: { refreshHash: hash },
    });

    if (!session || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token is invalid.');
    }

    if (session.revokedAt) {
      await this.revokeAll(session.userId);
      throw new UnauthorizedException('Refresh token has already been used.');
    }

    // Rotate atomically: only one concurrent request can win this update.
    const rotated = await this.prisma.session.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (rotated.count === 0) {
      await this.revokeAll(session.userId);
      throw new UnauthorizedException('Refresh token has already been used.');
    }

    return this.issue(session.userId, session.shopId);
  }

  async revoke(rawToken: string) {
    const hash = this.tokens.hash(rawToken);
    await this.prisma.session.updateMany({
      where: { refreshHash: hash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async revokeAll(userId: number) {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issue(userId: number, shopId: number) {
    const accessToken = await this.jwt.signAsync(
      { sub: userId, shopId },
      {
        algorithm: 'HS256',
        issuer: 'orders-api',
        audience: 'orders-web',
        expiresIn: accessTokenTtlSeconds,
      },
    );

    const refreshToken = this.tokens.create();

    await this.prisma.session.create({
      data: {
        userId,
        shopId,
        refreshHash: this.tokens.hash(refreshToken),
        expiresAt: new Date(Date.now() + refreshTokenTtlMs),
      },
    });

    return { accessToken, refreshToken, expiresIn: accessTokenTtlSeconds };
  }
}
```

`verify(password, hash)` is the argument order of `PasswordHasher`, and passing `undefined` for an unknown
account runs the dummy check described in [Passport Auth](../security/nestjs-authentication.md). The stored
hash never leaves this service.

```ts title="src/auth/token.service.ts"
import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';

@Injectable()
export class TokenService {
  create() {
    return randomBytes(32).toString('base64url');
  }

  hash(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }
}
```

A SHA-256 hash is enough here because the token is 256 random bits, not a user-chosen password. There is
nothing to guess, so a slow password hash would add cost without adding security.

```ts title="src/auth/jwt.guard.ts"
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<
      Request & { user?: { id: number; shopId: number } }
    >();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Missing bearer token.');
    }

    try {
      const payload = await this.jwt.verifyAsync<{ sub: number; shopId: number }>(token, {
        algorithms: ['HS256'],
        issuer: 'orders-api',
        audience: 'orders-web',
      });
      request.user = { id: payload.sub, shopId: payload.shopId };
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired token.');
    }
  }
}
```

Pinning `algorithms` is not optional. Without it, a token signed with `none` or with a different algorithm
can be accepted by a library that trusts the token's own header. The issuer and audience checks stop a token
issued for another service from working here.

```ts title="src/auth/auth.module.ts (excerpt)"
JwtModule.register({
  secret: process.env.JWT_SECRET,
  signOptions: {
    algorithm: 'HS256',
    issuer: 'orders-api',
    audience: 'orders-web',
  },
})
```

```ts title="src/auth/auth.controller.ts"
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email, dto.password);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Body() dto: RefreshDto) {
    await this.auth.revoke(dto.refreshToken);
  }
}
```

**Checklist**

| Check | Why |
|---|---|
| Refresh tokens are hashed at rest | A database leak does not grant sessions |
| Rotation is one conditional update | Two concurrent refreshes cannot both succeed |
| Reusing a revoked token revokes the family | A stolen token cannot keep a session alive |
| Access tokens are short-lived | A leaked token expires quickly |
| Login returns the same error for unknown email and bad password | No account enumeration |
| Login runs a dummy hash for an unknown email | Response time does not reveal the account |
| The JWT algorithm, issuer and audience are checked | A token from another service is rejected |
| Cookies are `httpOnly`, `Secure`, `SameSite` | If you store the refresh token in a cookie |
| `PasswordHasher` cost is recorded, not lowered | Hashing cost stays deliberate |

Test the replay case: refresh once, then send the old token again. The second call must return `401`, and
a third call with the newly issued token must also fail, because the family was revoked. Test two
simultaneous refreshes with the same token: exactly one may return `200`.

## Recipe 3: Cache-aside with invalidation

The application reads the cache first, loads from the database on a miss, and writes the value back. A
write deletes the cache key so the next read rebuilds it.

```ts title="src/catalog/product.cache.ts"
@Injectable()
export class ProductCache {
  constructor(private readonly redis: Redis) {}

  async get(id: number): Promise<ProductView | null> {
    const raw = await this.redis.get(`product:${id}`);
    return raw ? (JSON.parse(raw) as ProductView) : null;
  }

  async set(id: number, value: ProductView, ttlSeconds = 300) {
    await this.redis.set(`product:${id}`, JSON.stringify(value), 'EX', ttlSeconds);
  }

  async invalidate(id: number) {
    await this.redis.del(`product:${id}`);
  }
}
```

```ts title="src/catalog/catalog.service.ts"
@Injectable()
export class CatalogService {
  constructor(
    private readonly products: ProductsRepository,
    private readonly cache: ProductCache,
  ) {}

  async view(id: number): Promise<ProductView> {
    const cached = await this.cache.get(id);
    if (cached) return cached;

    const product = await this.products.findView(id);
    if (!product) throw new NotFoundException('Product not found.');

    await this.cache.set(id, product);
    return product;
  }

  async update(id: number, input: UpdateProductInput) {
    const product = await this.products.update(id, input);
    await this.cache.invalidate(id);
    return product;
  }
}
```

**Checklist**

| Check | Why |
|---|---|
| The TTL is bounded | A missed invalidation does not live forever |
| Writes delete, not update, the key | Avoids writing a stale computed shape |
| A missing value is not cached as `null` | Without a negative TTL, every miss hits the database |
| Keys include a version or prefix | A deploy can change the shape safely |
| Stampede protection exists for hot keys | Many misses can hit the database at once |

Do not cache per-user data under a shared key. Include the user or tenant in the key, or do not cache it at
all.

## Recipe 4: A background job

A queue moves slow work out of the request. BullMQ stores jobs in Redis, retries them and runs them in a
separate worker.

```bash
npm install @nestjs/bullmq bullmq
```

BullMQ is a job queue: a producer adds work, a worker takes it, and Redis remembers it across restarts. Use
it for work your own application must finish later. RabbitMQ is a message broker: a publisher sends an
event, and any number of consumers can bind a queue to it. Use it when other services must react to a
business event. [Background Jobs](../infrastructure/background-jobs.md) covers scheduling and the full
BullMQ worker model; [RabbitMQ](../messaging/rabbitmq.md) owns exchanges and routing.

```ts title="src/emails/emails.module.ts"
@Module({
  imports: [
    BullModule.registerQueue({ name: 'emails' }),
  ],
  providers: [EmailsProcessor],
  exports: [BullModule],
})
export class EmailsModule {}
```

```ts title="src/app.module.ts (excerpt)"
BullModule.forRoot({
  connection: {
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT ?? 6379),
  },
})
```

```ts title="src/emails/emails.processor.ts"
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { Mailer } from './mailer.service';

export type OrderConfirmedJob = {
  orderId: number;
  template: string;
};

@Processor('emails')
export class EmailsProcessor extends WorkerHost {
  private readonly logger = new Logger(EmailsProcessor.name);

  constructor(private readonly mailer: Mailer) {
    super();
  }

  async process(job: Job<OrderConfirmedJob>) {
    const { orderId, template } = job.data;
    await this.mailer.sendOrderReceipt(orderId, template);
    return { sentAt: new Date().toISOString() };
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<OrderConfirmedJob>, error: Error) {
    this.logger.error({
      event: 'email.failed',
      jobId: job.id,
      orderId: job.data.orderId,
      attempts: job.attemptsMade,
      error: error.message,
    });
  }
}
```

```ts title="src/orders/orders.service.ts (excerpt)"
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue('emails') private readonly emails: Queue,
  ) {}

  async confirm(orderId: number) {
    const order = await this.prisma.order.update({
      where: { id: orderId },
      data: { status: 'confirmed' },
    });

    await this.emails.add(
      'order-confirmed',
      { orderId: order.id, template: 'order-confirmed' },
      {
        jobId: `order-confirmed-${order.id}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 1_000 },
        removeOnComplete: 1_000,
        removeOnFail: 5_000,
      },
    );
  }
}
```

The producer and the processor now read the same two fields: `orderId` and `template`. The job name is
`order-confirmed` in both places, and the queue is `emails` in both places. A mismatch in any of the three is
silent: the producer succeeds, the worker never runs, and the email never arrives.

The job id uses a hyphen, not a colon. BullMQ uses colons inside its Redis keys and rejects a custom id that
contains one.

**Checklist**

| Check | Why |
|---|---|
| `jobId` is deterministic | A repeated enqueue does not send a second email |
| The job is idempotent | A retry after a timeout may repeat the work |
| Attempts and backoff are bounded | A permanent failure stops eventually |
| Failed jobs are kept | An operator can inspect and replay |
| The worker has its own process or concurrency limit | A CPU-heavy job does not block HTTP |

The `jobId` above is unique per order, so enqueueing the same confirmation twice is a no-op. If the job must
run again later, include a version or timestamp in the id. A job removed by `removeOnComplete` frees its id,
so the same order can be enqueued again after the first job is cleaned up.

## Recipe 5: Receive a webhook

A webhook arrives unsigned, unauthenticated and possibly twice. Verify the signature over the raw body,
reject old timestamps, and record the event id before doing work.

The example uses a generic provider with an `x-signature` and `x-timestamp` header. Every provider differs.
Stripe, for example, signs a timestamped payload and recommends its own `stripe.webhooks.constructEvent`
over a hand-written comparison, because the header format and the signed string are part of its contract.

```ts title="src/main.ts (excerpt)"
const app = await NestFactory.create(AppModule, { rawBody: true });
```

```ts title="src/webhooks/signature.guard.ts"
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';

@Injectable()
export class SignatureGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<RawBodyRequest<Request>>();
    const signature = request.header('x-signature');
    const timestamp = request.header('x-timestamp');
    const secret = this.config.getOrThrow<string>('WEBHOOK_SECRET');

    if (!signature || !timestamp || !request.rawBody) {
      throw new UnauthorizedException('Missing signature.');
    }

    const seconds = Number(timestamp);
    if (!Number.isFinite(seconds)) {
      throw new UnauthorizedException('Signature timestamp is malformed.');
    }

    const age = Math.abs(Date.now() - seconds * 1000);
    if (age > 5 * 60 * 1000) {
      throw new UnauthorizedException('Signature timestamp is too old.');
    }

    const expected = createHmac('sha256', secret)
      .update(`${timestamp}.${request.rawBody.toString('utf8')}`)
      .digest('hex');

    const received = Buffer.from(signature, 'hex');
    const computed = Buffer.from(expected, 'hex');

    if (
      received.length !== computed.length ||
      !timingSafeEqual(received, computed)
    ) {
      throw new UnauthorizedException('Invalid signature.');
    }

    return true;
  }
}
```

```ts title="src/webhooks/payments.controller.ts"
import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SignatureGuard } from './signature.guard';
import { WebhookService } from './webhook.service';

@Controller('webhooks/payments')
export class PaymentsWebhookController {
  constructor(private readonly webhooks: WebhookService) {}

  @Post()
  @UseGuards(SignatureGuard)
  @HttpCode(200)
  async handle(@Body() event: { id: string; type: string; data: unknown }) {
    await this.webhooks.handleOnce(event.id, event.type, event.data);
    return { received: true };
  }
}
```

```ts title="src/webhooks/webhook.service.ts"
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(private readonly prisma: PrismaService) {}

  async handleOnce(id: string, type: string, data: unknown) {
    try {
      await this.prisma.webhookEvent.create({
        data: { id, type, payload: data as Prisma.InputJsonValue },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return;
      }
      throw error;
    }

    await this.dispatch(type, data);
  }

  private async dispatch(type: string, data: unknown) {
    this.logger.log({ event: 'webhook.dispatched', type, data });
  }
}
```

`isUniqueViolation` from earlier drafts is replaced by the Prisma error code `P2002`, so the example does not
depend on a helper that was never defined.

**Checklist**

| Check | Why |
|---|---|
| Signature uses the raw body | Re-serialised JSON changes the bytes and the hash |
| Timestamp is checked | A captured request cannot be replayed later |
| `timingSafeEqual` is used | A plain comparison leaks timing information |
| The event id is stored | A redelivery is ignored |
| The endpoint returns `2xx` quickly | A slow handler causes provider retries |

The unique insert and the dispatch are not in one transaction here. If dispatch can fail, store the event,
then process it from a queue, and mark it processed. That is the outbox pattern from [Chapter 46](../architecture/advanced-architecture.md).

## Recipe 6: Presigned upload

The browser uploads directly to object storage. The API only signs a URL, so large files never pass through
Node.js.

```bash
npm install @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
```

```ts title="src/uploads/uploads.service.ts"
@Injectable()
export class UploadsService {
  private readonly client = new S3Client({
    region: process.env.S3_REGION,
    endpoint: process.env.S3_ENDPOINT,
  });

  async createUpload(input: { userId: number; contentType: string; size: number }) {
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(input.contentType)) {
      throw new BadRequestException('Unsupported content type.');
    }

    if (input.size > 10 * 1024 * 1024) {
      throw new BadRequestException('File is larger than 10 MB.');
    }

    const key = `users/${input.userId}/${randomUUID()}`;

    const command = new PutObjectCommand({
      Bucket: process.env.S3_BUCKET,
      Key: key,
      ContentType: input.contentType,
      ContentLength: input.size,
    });

    const url = await getSignedUrl(this.client, command, { expiresIn: 300 });

    return { url, key, expiresIn: 300 };
  }
}
```

```ts title="src/uploads/uploads.controller.ts"
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post()
  create(
    @Body() dto: CreateUploadDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.uploads.createUpload({ userId: user.id, ...dto });
  }
}
```

```text
Client                          API                         Storage
  |-- POST /uploads ------------>|                             |
  |<-- { url, key } -------------|                             |
  |-- PUT url (file bytes) ---------------------------------->|
  |<-- 200 ----------------------------------------------------|
  |-- POST /uploads/:key/complete ->| verify HEAD, save record |
```

**Checklist**

| Check | Why |
|---|---|
| The key is generated by the server | A client cannot choose another user's path |
| The content type is allowlisted | An HTML upload becomes stored XSS |
| The size is capped at signing and at the bucket | A signed URL can be reused with a larger body otherwise |
| Expiry is short | A leaked URL is not permanent |
| Completion verifies the object exists | A client can claim an upload that never happened |

A presigned `PUT` fixes the method and the key but not always the size. Enforce the limit in the bucket
policy as well, or use a `POST` policy with a size condition.

## Recipe 7: Per-key rate limit

A **rate limit** protects the API from one client consuming all capacity. A fixed window with a counter in
Redis is simple and good enough for most APIs.

```ts title="src/common/rate-limit.guard.ts"
@Injectable()
export class ApiKeyRateLimitGuard implements CanActivate {
  constructor(
    private readonly redis: Redis,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const apiKey = request.header('x-api-key');

    if (!apiKey) throw new UnauthorizedException('Missing API key.');

    const limit = this.config.get<number>('RATE_LIMIT', 100);
    const windowSeconds = 60;
    const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
    const key = `rate:${apiKey}:${bucket}`;

    const [[, count]] = (await this.redis
      .multi()
      .incr(key)
      .expire(key, windowSeconds + 1)
      .exec()) as [[Error | null, number], unknown];

    if (count > limit) {
      const retryAfter = windowSeconds - Math.floor((Date.now() / 1000) % windowSeconds);
      throw new HttpException(
        { message: 'Rate limit exceeded.', retryAfter },
        429,
      );
    }

    return true;
  }
}
```

```ts title="src/common/rate-limit.guard.ts (add the header)"
// In an exception filter, set the header on the response:
response.setHeader('Retry-After', String(retryAfter));
```

**Checklist**

| Check | Why |
|---|---|
| The counter is atomic | Two requests cannot both read the old value |
| The key expires | Counters do not accumulate forever |
| `Retry-After` is returned | Clients back off instead of retrying immediately |
| Limits differ by plan | A paid client gets the capacity it paid for |
| The proxy's address is trusted correctly | Otherwise every client looks the same |

A fixed window allows a burst at the boundary: 100 requests at the end of one window and 100 at the start of
the next. A sliding window or a token bucket smooths that if the burst matters.

## Test each recipe without the dependency

| Recipe | Fake |
|---|---|
| CRUD | A test database with migrations, or a repository fake |
| Login | `argon2` with low cost in tests, a fixed JWT secret |
| Cache | An in-memory `Map` implementing the same interface |
| Queue | Call the processor directly with a fake `Job` |
| Webhook | Sign a fixture body with the test secret |
| Upload | A local S3-compatible server, or a stubbed signer |
| Rate limit | A fake Redis with `incr` and `expire` |

```ts title="test/webhook.e2e-spec.ts (excerpt)"
const body = JSON.stringify({ id: 'evt_1', type: 'payment.captured' });
const timestamp = Math.floor(Date.now() / 1000);
const signature = createHmac('sha256', secret)
  .update(`${timestamp}.${body}`)
  .digest('hex');

await request(app.getHttpServer())
  .post('/webhooks/stripe')
  .set('x-timestamp', String(timestamp))
  .set('x-signature', signature)
  .set('content-type', 'application/json')
  .send(body)
  .expect(200);
```

Send the same request twice and confirm the second one is a no-op. That single assertion proves the
signature, the raw body and the deduplication together.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Offset pagination on a large table | Slow pages and duplicates | Cursor pagination |
| Returning the entity directly | Columns and relations leak | Select a response shape |
| Long-lived access tokens | A leaked token stays valid for hours | Short access, rotating refresh |
| Storing refresh tokens in plain text | A database leak grants sessions | Hash them |
| Caching without a TTL | A missed invalidation lives forever | Bounded TTL |
| Caching `null` without a short TTL | Every miss hits the database | Negative caching with a small TTL |
| A queue job without an id | Retries duplicate the side effect | Deterministic `jobId` |
| Verifying a webhook on parsed JSON | The bytes differ from the signature | Use the raw body |
| Trusting a client-supplied upload key | A user writes into another user's folder | Generate the key server-side |
| A rate limit without `Retry-After` | Clients hammer the endpoint | Return the wait time |

## Practice

!!! example "Exercise 53.1: Build the CRUD slice"

    Implement list and create for one resource. Seed 25 rows and page through them with `limit=10`.
    Confirm there are no duplicates and the last page returns `nextCursor: null`.

!!! example "Exercise 53.2: Rotate a refresh token"

    Log in, refresh once, then reuse the old refresh token. Confirm the second attempt returns `401` and
    the session is revoked.

!!! example "Exercise 53.3: Break the webhook signature"

    Change one character in the request body after signing it. Confirm the endpoint returns `401`. Then
    send the original request twice and confirm only one event row exists.

!!! example "Exercise 53.4: Limit a client"

    Send 101 requests with the same API key in one minute. Confirm the last one returns `429` with a
    `Retry-After` header, and that a different key still succeeds.

## Summary

- A recipe is a complete vertical slice: files, order of steps, code and checks.
- Cursor pagination keeps list cost stable; cap the page size and select only needed fields.
- Short access tokens plus hashed, rotating refresh tokens limit the damage of a leak.
- Cache-aside needs a bounded TTL and invalidation on every write.
- A background job needs a deterministic id, bounded retries and idempotent work.
- A webhook needs the raw body, an HMAC check, a timestamp check and event deduplication.
- A presigned upload keeps bytes off the API and needs a server-generated key and a size limit.
- A rate limit needs an atomic counter, an expiry and `Retry-After`.
- Every recipe can be tested without its live dependency.

## Related chapters

- Previous: [Advanced TypeScript](advanced-typescript.md)
- Validation: [Validation](../nestjs/validation.md)
- Authentication: [Authentication Basics](../security/authentication-fundamentals.md)
- Caching: [Redis Caching](../infrastructure/redis-caching.md)
- Queues: [RabbitMQ](../messaging/rabbitmq.md)
- File uploads: [File Uploads](../realtime/file-uploads.md)
- Reliability: [Reliability](reliability.md)
