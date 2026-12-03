# Redis Caching

Some data is read far more often than it changes. A product catalogue may be requested thousands of
times a minute while an administrator edits it twice a day. Sending the same database query for every
request wastes time and database capacity. A **cache** keeps a copy of the result closer to the
application so later requests can reuse it.

**Redis** is an in-memory data store. It is commonly used as a shared cache, a rate-limit counter, a
pub/sub message bus and a short-lived coordination store. This chapter builds a cached product list,
adds Redis as the shared store, and explains the invalidation and failure rules that decide whether a
cache helps or causes stale data.

## What you will learn

- What a cache is, and which problems it does and does not solve
- Cache-aside reads, writes, misses and invalidation
- How `@nestjs/cache-manager` and `cache-manager` work in NestJS
- How to add Redis as a shared cache store
- How to design cache keys, TTLs and versions
- How to avoid stale data after an update
- How to handle a cache stampede and a cache outage
- How serialization changes the values you store
- How `CacheInterceptor` caches HTTP responses
- How Redis supports rate limits, pub/sub and locks
- How to test cache hits, misses and invalidation

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Cache** | A copy of data kept for faster later reads. |
| **Cache hit** | The requested value was found in the cache. |
| **Cache miss** | The value was absent, so the source was read. |
| **TTL** | Time to live: how long an entry may be used before it expires. |
| **Eviction** | Removing entries when memory is full or a policy requires it. |
| **Invalidation** | Removing or replacing an entry because the source changed. |
| **Cache-aside** | The application reads the cache, then the database on a miss. |
| **Stampede** | Many requests miss the same key and all query the source at once. |
| **Key** | The name that identifies one cached value. |
| **Pub/sub** | A message pattern where publishers send to channels and subscribers listen. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Basics | Hits, misses, TTLs and cache-aside |
| Setup | `CacheModule`, the `Cache` object and a Redis store |
| Keys | Namespacing, versions, tenancy and invalidation |
| Correctness | Stale data, write order and expiry choices |
| Load | Stampedes, hot keys and negative caching |
| Failure | Redis outages, timeouts and fallbacks |
| HTTP | `CacheInterceptor`, `@CacheKey()` and `@CacheTTL()` |
| Redis | Counters, pub/sub, locks and memory policy |
| Security | Tenant isolation, personal data and safe keys |
| Testing | Hit, miss, invalidation and outage cases |

## The problem: repeated work

Suppose a catalogue query takes 40 milliseconds and runs on every request. At 500 requests per second,
the database executes 500 identical queries every second. If the result changes twice a day, most of
that work is wasted.

```mermaid
flowchart LR
    A[Client] --> B[API]
    B --> C{Cache has the value?}
    C -->|Yes| D[Return cached value]
    C -->|No| E[Query the database]
    E --> F[Store the result with a TTL]
    F --> D
```

The diagram shows **cache-aside**. The application owns the logic: it checks the cache, loads from the
source on a miss, and writes the result back. The cache does not talk to the database by itself.

Caching trades freshness and memory for speed. It is a bad fit for data that must always be exact,
such as an account balance used to approve a payment, unless the cache is the source of truth and is
updated transactionally.

## Install the NestJS cache module

```bash
npm install @nestjs/cache-manager cache-manager
```

The module stores everything in memory by default. That is useful for a first test, but each server
instance gets its own cache, and a restart loses it. A shared cache needs a shared store, such as
Redis, which the next sections add.

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { CacheModule } from '@nestjs/cache-manager';
import { ProductsModule } from './products/products.module.js';

@Module({
  imports: [
    CacheModule.register({
      isGlobal: true,
      ttl: 60_000,
    }),
    ProductsModule,
  ],
})
export class AppModule {}
```

`ttl` is in **milliseconds**, so `60_000` is one minute. With no `ttl`, entries do not expire. That is
the same as passing `0`, and it is rarely what a cache wants. `isGlobal: true` lets other modules
inject the cache without importing `CacheModule` again.

## Read and write a cached value

```ts title="src/products/products.service.ts"
import { Inject, Injectable } from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import type { Product } from './product.js';

@Injectable()
export class ProductsService {
  constructor(
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    private readonly products: ProductsRepository,
  ) {}

  async findAll(): Promise<Product[]> {
    const key = 'products:all';
    const cached = await this.cache.get<Product[]>(key);

    if (cached !== undefined) {
      return cached;
    }

    const products = await this.products.findAll();
    await this.cache.set(key, products, 60_000);

    return products;
  }
}
```

`get()` returns `undefined` when the key is absent. `cache-manager` v6 returned `null` instead, so
treat both as a miss when upgrading:

```ts
if (cached !== undefined && cached !== null) {
  return cached;
}
```

`set(key, value, ttl)` stores the value for that many milliseconds. Passing `0` stores it without
expiry. `del(key)` removes one entry, and `clear()` removes everything in the store. `clear()` is a
dangerous operation on a shared production cache, because it removes entries other features rely on.

The in-memory store serializes values to JSON. A `Date` comes back as a string, and a class instance
comes back as a plain object without its methods. Store plain data, or serialize and parse it yourself
with an explicit format.

## Add Redis as the shared store

`cache-manager` uses Keyv underneath, so the store is replaceable. Install a Keyv Redis adapter and an
in-memory adapter for a local fallback:

```bash
npm install @keyv/redis cacheable
```

```ts title="src/app.module.ts (Redis store)"
import { Module } from '@nestjs/common';
import { CacheModule } from '@nestjs/cache-manager';
import { createKeyv } from '@keyv/redis';
import { Keyv } from 'keyv';
import { KeyvCacheableMemory } from 'cacheable';

@Module({
  imports: [
    CacheModule.registerAsync({
      isGlobal: true,
      useFactory: () => ({
        stores: [
          new Keyv({
            store: new KeyvCacheableMemory({ ttl: 60_000, lruSize: 5_000 }),
          }),
          createKeyv('redis://localhost:6379'),
        ],
      }),
    }),
  ],
})
export class AppModule {}
```

The NestJS documentation describes the `stores` array as one default store followed by fallback
stores. A value in one store is not automatically written to the other, so this is not a synchronized
two-level cache.

Two instances can also hold different in-memory values. If every instance must see the same value,
register Redis alone and accept one network round trip. Add a second store only after deciding what a
miss in one store and a hit in the other mean for your data.

In production, read the Redis URL from configuration, not from a literal string:

```ts title="src/app.module.ts (excerpt)"
CacheModule.registerAsync({
  isGlobal: true,
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    stores: [
      createKeyv(config.getOrThrow<string>('REDIS_URL')),
    ],
  }),
});
```

The connection string may contain a password, so it is a secret. Keep it out of logs and source
control, as [Chapter 28](configuration.md) explains.

## Design the cache key

A key must identify exactly the data it stores. Include every input that changes the result:

```text
products:all
products:category:books:page:2
products:tenant:t_42:all
```

A key that omits the tenant can return one customer's data to another. A key that omits the page
returns page one for every page request. A key that omits the locale returns English names to a
French user.

Add a **version** when the shape of the cached value changes:

```ts
const key = `v2:products:all`;
```

After a deployment that changes the product shape, old entries under `v1` are ignored. They expire on
their own, or you can delete them deliberately. Versioning avoids a deserialization error caused by
reading yesterday's structure with today's code.

## Invalidate after a write

A cache is only useful if it stops serving data that the source has changed. The simplest rule is to
delete the affected key after a successful write:

```ts title="src/products/products.service.ts (excerpt)"
async update(id: string, input: UpdateProductDto): Promise<Product> {
  const product = await this.products.update(id, input);

  await this.cache.del('products:all');
  await this.cache.del(`products:${id}`);

  return product;
}
```

Delete after the database transaction commits, not before. If the delete happens first and the write
fails, the next read reloads the old value, which is correct but wasteful. If the write happens and the
delete fails, the cache can serve the old value until the TTL expires. That is why a short TTL is a
safety net, not a replacement for invalidation.

Two updates can race:

| Time | Request A | Request B |
|---|---|---|
| 1 | Writes product 17 | |
| 2 | | Writes product 17 |
| 3 | Deletes `products:all` | |
| 4 | | Deletes `products:all` |
| 5 | Reads and caches the new value | |

The order above is safe. A delete that happens before another request reads and repopulates the key is
also safe. The hard case is a read that started before the write and stores its stale result after the
delete. A short TTL bounds the damage. For strict correctness, use a versioned key or a write-through
design, and test the race you actually depend on.

## Choose a TTL

The TTL is a business decision. It answers: how old may this data be when a user sees it?

| Data | Reasonable starting point | Why |
|---|---|---|
| Product catalogue | 1 to 5 minutes | Changes rarely, stale prices are still a risk |
| User profile | 30 to 60 seconds | Changes occasionally, personal data |
| Permission list | Seconds, or no cache | A revoked permission must take effect quickly |
| Exchange rate | Provider-dependent | The provider publishes an update interval |
| Rendered home page | Seconds | Cheap to rebuild, visible to everyone |
| One-time token | Do not cache | It must be consumed exactly once |

A TTL that is too long hides bugs and serves stale data. A TTL that is too short gives little benefit.
Measure the hit rate and the age of the data users actually receive, then adjust.

## Prevent a cache stampede

When a popular key expires, many requests can miss at the same moment and all query the database. This
is a **cache stampede**, sometimes called the thundering herd.

```mermaid
sequenceDiagram
    participant C1 as Request 1
    participant C2 as Request 2
    participant Cache
    participant DB as Database
    C1->>Cache: get products:all
    Cache-->>C1: miss
    C2->>Cache: get products:all
    Cache-->>C2: miss
    C1->>DB: SELECT products
    C2->>DB: SELECT products
    DB-->>C1: rows
    DB-->>C2: rows
```

A **single-flight** guard lets one request rebuild the value while others wait or receive a slightly
stale copy:

```ts title="src/products/products.service.ts (single-flight sketch)"
private rebuilding: Promise<Product[]> | null = null;

async findAll(): Promise<Product[]> {
  const cached = await this.cache.get<Product[]>('products:all');
  if (cached) return cached;

  this.rebuilding ??= this.loadAndCache().finally(() => {
    this.rebuilding = null;
  });

  return this.rebuilding;
}
```

This guard only coordinates one process. With several instances, use a short Redis lock with a random
token and an expiry, or let one background job refresh the key before it expires. Do not hold a lock
without an expiry: a crashed process would block every future rebuild.

## Cache the HTTP response

`CacheInterceptor` caches the response of a route automatically:

```ts title="src/products/products.controller.ts"
import { CacheInterceptor, CacheTTL } from '@nestjs/cache-manager';
import { Controller, Get, UseInterceptors } from '@nestjs/common';

@Controller('products')
@UseInterceptors(CacheInterceptor)
export class ProductsController {
  @Get()
  @CacheTTL(30_000)
  findAll() {
    return this.products.findAll();
  }
}
```

By default, only `GET` routes are cached, and the key comes from the request URL. An explicit
`@CacheKey()` on the handler bypasses that method check. A route that injects the native response
with `@Res()` cannot use this interceptor. In GraphQL, interceptors run per field
resolver, so this automatic response cache does not work correctly there.

Use `@CacheKey('products:all')` to set an explicit key. That decorator is required for WebSocket and
microservice handlers, because there is no request URL to derive a key from. Override `trackBy()` in a
subclass when the key must include a header or the current user:

```ts title="src/common/user-cache.interceptor.ts"
@Injectable()
export class UserCacheInterceptor extends CacheInterceptor {
  trackBy(context: ExecutionContext): string | undefined {
    const request = context.switchToHttp().getRequest();
    return `profile:${request.user.id}`;
  }
}
```

Never cache a route that depends on authorization without including the caller in the key or checking
permission before the cache. Otherwise one user's response can be served to another.

## Redis beyond caching

Redis is more than a key-value cache. Three common uses in a NestJS backend are counters, pub/sub and
locks.

### Rate-limit counters

`INCR` is atomic, so several instances can share one counter:

```ts title="src/common/rate-limit.service.ts (Redis commands)"
const key = `rate:signin:${ip}`;
const count = await redis.incr(key);

if (count === 1) {
  await redis.expire(key, 60);
}

if (count > 10) {
  throw new HttpException('Too many attempts', 429);
}
```

The first request sets a 60-second expiry. Later requests increment the same key. A fixed window is
simple but allows a burst at a window boundary; a sliding window or a token bucket smooths that out.
For a complete NestJS integration, `@nestjs/throttler` provides the guard and storage adapters; the
policy belongs to [Chapter 27](../security/application-security.md).

### Pub/sub

**Publish/subscribe** sends a message to a channel without waiting for a specific receiver:

```ts title="src/events/product-events.ts (sketch)"
await publisher.publish('products.changed', JSON.stringify({ id: product.id }));
```

```ts title="src/events/product-subscriber.ts (sketch)"
await subscriber.subscribe('products.changed');
subscriber.on('message', (channel, message) => {
  const { id } = JSON.parse(message);
  cache.del(`products:${id}`);
});
```

A subscriber connection in Redis cannot run ordinary commands while it is subscribed, so use a
separate connection. Pub/sub is fire-and-forget: a subscriber that is offline misses the message.
If a missed message would leave data permanently wrong, use a durable queue or the outbox pattern in
[Chapter 32](../book-map.md#part-vii-external-services-and-infrastructure).

### Locks

A short lock can coordinate work across instances. The snippets below use the `ioredis` client. If
the project does not already have a Redis client, install it with `npm install ioredis`.

```ts title="src/common/redis-lock.ts (sketch)"
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';

const redis = new Redis(process.env.REDIS_URL);
const token = randomUUID();
const locked = await redis.set(lockKey, token, 'PX', 10_000, 'NX');

if (!locked) {
  throw new ConflictException('Another worker is rebuilding this value');
}

try {
  await rebuild();
} finally {
  await redis.eval(
    'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) end',
    1,
    lockKey,
    token,
  );
}
```

`NX` means set only if the key does not exist, and `PX` sets a millisecond expiry. The random token
prevents one worker from deleting a lock that another worker acquired after the first lock expired.
The Lua script checks and deletes atomically. A lock is not a transaction and does not make a
multi-step operation atomic; use a database transaction for data that must change together.

## Memory, eviction and persistence

Redis keeps data in memory, which is fast but finite. Configure a **maxmemory** limit and an eviction
policy, and decide what happens when memory is full. `noeviction` returns errors on writes, while an
LRU-style policy removes older keys. A cache that silently evicts keys is normal; a queue or lock store
that evicts keys is not.

Persistence is a separate decision. Redis can write snapshots or an append-only log, but a cache does
not need durability if it can be rebuilt. A rate-limit counter or a job record may need it. Choose
based on what a lost key would break, not on a default.

A Redis outage should not take down every route. Set a short connect and command timeout, catch the
error at the cache boundary, and fall back to the database when the data is safe to reload. Do not
fall back to "allow" for a security check. [Chapter 27](../security/application-security.md) covers failing closed.

## Security and privacy

- Include the tenant and user scope in every key that holds private data.
- Do not cache a permission decision for one user under a key shared by others.
- Avoid storing passwords, tokens, full card numbers or unnecessary personal data in a cache.
- Set an expiry on personal data, and delete it when the account is deleted.
- Protect Redis with authentication, a private network and TLS where supported. It should not be
  reachable from the public internet.
- Give each service a separate database index or key prefix so two applications do not overwrite each
  other.
- Remember that anyone who can read the cache can read every cached value. Encryption at rest helps
  with a stolen disk, not with a compromised application.

## Testing

Test the cache boundary with a fake store, not a real Redis server, and test the real store separately
in an integration test.

```ts title="src/products/products.service.spec.ts"
it('returns the cached value without querying the repository', async () => {
  const cache = {
    get: vi.fn().mockResolvedValue([{ id: 'p1', name: 'Book' }]),
    set: vi.fn(),
    del: vi.fn(),
  };
  const repository = { findAll: vi.fn() };

  const service = new ProductsService(cache as never, repository as never);
  const result = await service.findAll();

  expect(result).toHaveLength(1);
  expect(repository.findAll).not.toHaveBeenCalled();
  expect(cache.set).not.toHaveBeenCalled();
});
```

Also cover:

1. A miss loads from the repository and stores the value.
2. A write deletes the affected keys after the transaction commits.
3. A Redis error does not return stale private data or an allow decision.
4. Two tenants with the same product ID receive different cached values.
5. A changed value shape under a new key version does not deserialize an old object.
6. The response cache does not serve one user's authorized response to another.

## Common mistakes

- **Caching without an expiry.** The entry stays until someone remembers to delete it.
- **Forgetting the tenant in a key.** One customer sees another customer's data.
- **Deleting the cache before a write commits.** A failed write leaves a misleading empty cache.
- **Using `clear()` in production.** It removes unrelated entries and causes a load spike.
- **Assuming a cache is shared.** In-memory caches differ per instance.
- **Caching a permission decision globally.** Revoked access remains allowed.
- **Ignoring serialization.** A `Date` or class instance does not come back unchanged.
- **Treating Redis as durable without configuring persistence.** Data disappears on restart.
- **Letting a cache outage fail every route.** Catch it, fall back, and fail closed for security checks.

## Practice

!!! example "Exercise 30.1: Measure the hit rate"

    Add a counter for hits and misses around the product list. Run the same request ten times and
    record the result. Then update a product and confirm that the next request misses.

!!! example "Exercise 30.2: Break a key"

    Remove the tenant from a cache key in a test project. Sign in as two tenants with the same record
    ID and observe the leak. Restore the tenant and add a regression test.

!!! example "Exercise 30.3: Survive a Redis outage"

    Stop Redis while the application runs. Confirm that reads fall back to the database and that a
    permission check still denies access instead of allowing it.

!!! example "Exercise 30.4: Compare TTLs"

    Cache the same catalogue with a 10-second and a 10-minute TTL. Update a product after each run and
    record how long the stale value survives. Explain which TTL you would choose and why.

## Summary

- A cache trades freshness and memory for speed.
- Cache-aside reads the cache, loads on a miss and stores the result with a TTL.
- `@nestjs/cache-manager` uses `cache-manager` and Keyv, and defaults to an in-memory store.
- Use a shared Redis store when several instances must see the same cache.
- Keys must include every input that changes the result, including tenant and locale.
- Invalidate after a successful write, and keep a TTL as a safety net.
- A stampede needs single-flight coordination, a short lock or a background refresh.
- `CacheInterceptor` caches GET responses, but authorization and native responses need care.
- Redis also provides counters, pub/sub and locks, each with different durability rules.
- Test hits, misses, invalidation, tenancy and outage behaviour.

## Related chapters

- Previous: [HTTP Clients](http-clients.md)
- Next: [RabbitMQ](../messaging/rabbitmq.md)
- [Interceptors](../nestjs/interceptors.md)
- [Advanced Databases](../databases/advanced-database-engineering.md)
- [Security](../security/application-security.md)
- [Configuration](configuration.md)
- [Performance](../advanced/performance.md)
