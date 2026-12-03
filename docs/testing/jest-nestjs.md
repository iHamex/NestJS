# Jest Testing

The pricing helper has a test. The controller does not. The guard has never been tested, and the last
refactor removed `@UseGuards()` from one route without anyone noticing until a customer read another
customer's invoice.

NestJS applications need tests at every layer: a service with its dependencies replaced, a controller
with a fake service, a guard with a fake request, and the whole application over HTTP. This chapter shows
the testing utilities that make each one short, and the setup that keeps them honest.

## What you will learn

- How Jest finds, runs and reports tests
- How to run one file, one test or a watched suite
- How `Test.createTestingModule()` builds a module for a test
- How to replace a provider, guard, interceptor or pipe
- How to test a service, a controller, a guard and an interceptor
- How to start the real application in an E2E test with supertest
- How to share bootstrap settings between `main.ts` and tests
- How to use a real test database without polluting development data
- How to configure coverage and fail a build below a threshold
- How to run the suite in continuous integration
- Which mistakes make a NestJS test pass while the application is broken

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Jest** | The test runner used by CommonJS NestJS projects: it finds tests, runs them and reports results. |
| **Spec file** | A file ending in `.spec.ts` or `.e2e-spec.ts` that contains tests. |
| **Suite** | A group of tests inside one `describe()` block. |
| **Matcher** | The part after `expect`, such as `toBe`, `toEqual` or `rejects`. |
| **Testing module** | A NestJS module built only for a test, with the providers the test needs. |
| **Override** | Replacing a real provider with a fake inside a testing module. |
| **supertest** | A library that sends HTTP requests to an application without opening a network port. |
| **Bootstrap** | The startup code in `main.ts` that creates and configures the application. |
| **Fixture** | Reusable data for a test. |
| **Seed** | Filling a test database with known rows. |
| **Coverage threshold** | A minimum coverage value that fails the run when missed. |
| **CI** | Continuous integration: the pipeline that runs checks on every push. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Runner | Config, test discovery, watch mode, filtering |
| Structure | `describe`, `it`, hooks, timeouts |
| Unit | Service and controller tests with doubles |
| Nest utilities | `Test.createTestingModule`, `get`, `overrideProvider` |
| Cross-cutting | Guards, interceptors, pipes and filters |
| E2E | `NestFactory`, `app.init`, supertest, global pipes |
| Bootstrap | Shared configuration for tests and production |
| Database | Test schema, migrations, isolation, cleanup |
| Coverage | Collecting, thresholds and reports |
| CI | Install, migrate, test, artifacts |

## Run the suite

The generated project already has Jest configured and a passing example test.

```bash
npm test
```

```text
 PASS  src/app.controller.spec.ts
  AppController
    ✓ returns "Hello World!" (12 ms)

Test Suites: 1 passed, 1 total
Tests:       1 passed, 1 total
Time:        1.284 s
```

Jest finds files that match the configured pattern. A file named `app.controller.spec.ts` is a spec; a
file named `app.controller.test.ts` is not, unless the pattern includes it.

| Command | What it runs |
|---|---|
| `npm test` | Every unit spec, once |
| `npm run test:watch` | Every spec, rerunning on file changes |
| `npm test -- users.service` | Specs whose path matches `users.service` |
| `npm test -- -t "rejects an expired token"` | Tests whose name matches the pattern |
| `npm run test:cov` | Unit specs, with a coverage report |
| `npm run test:e2e` | End-to-end specs from the `test/` folder |

The `--` passes the remaining arguments to Jest, not to npm. Without it, npm tries to interpret `-t` as
its own flag.

### The configuration

```ts title="jest.config.ts"
import type { Config } from 'jest';

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': 'ts-jest',
  },
  collectCoverageFrom: ['**/*.(t|j)s'],
  coverageDirectory: '../coverage',
  testEnvironment: 'node',
};

export default config;
```

`rootDir: 'src'` limits unit tests to the source folder, so `node_modules` and `dist` are never scanned.
`testRegex` decides which files count. `ts-jest` compiles TypeScript during the run, which is slower than
plain JavaScript and keeps the test close to the source.

The E2E configuration lives in `test/jest-e2e.json` and points at `test/`:

```json title="test/jest-e2e.json"
{
  "moduleFileExtensions": ["js", "json", "ts"],
  "rootDir": ".",
  "testEnvironment": "node",
  "testRegex": ".e2e-spec.ts$",
  "transform": { "^.+\\.(t|j)s$": "ts-jest" }
}
```

Keep the two configurations separate. An E2E run should not pick up a unit spec that expects a mocked
database.

## Build a testing module

`Test.createTestingModule()` creates a NestJS module for one test. It takes the same metadata as
`@Module()` and compiles it without starting an HTTP server.

```ts title="src/users/users.service.spec.ts"
import { Test } from '@nestjs/testing';
import { UsersService } from './users.service';
import { UsersRepository } from './users.repository';

describe('UsersService', () => {
  let service: UsersService;
  const repository = {
    findOne: jest.fn(),
    create: jest.fn(),
  };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: UsersRepository, useValue: repository },
      ],
    }).compile();

    service = moduleRef.get(UsersService);
  });

  it('returns a user by id', async () => {
    repository.findOne.mockResolvedValue({ id: 1, name: 'Ada' });

    await expect(service.findOne(1)).resolves.toMatchObject({ id: 1 });
  });
});
```

`compile()` resolves the dependency graph and runs provider factories. `moduleRef.get(UsersService)`
returns the instance the module created, with `UsersRepository` replaced by the fake.

The `beforeEach` creates a fresh module for each test. That isolates mocks: a call count from one test
cannot leak into the next.

### `get` and strict lookup

`moduleRef.get()` returns a provider from the testing module. By default it searches the module and its
imports. If a provider is not visible, the call throws.

```ts title="src/users/users.service.spec.ts (excerpt)"
const config = moduleRef.get<ConfigService>(ConfigService);
const token = moduleRef.get<string>('APP_NAME');
const deep = moduleRef.get(SomeService, { strict: false });
```

`{ strict: false }` searches the whole application graph instead of the current module. It is useful in
tests that only need one service from a large imported module, and it hides a missing import. Prefer the
strict form when you can.

### Import a real module

Some tests need real wiring. Import the module and override only the slow part.

```ts title="src/orders/orders.service.spec.ts (excerpt)"
const moduleRef = await Test.createTestingModule({
  imports: [OrdersModule],
})
  .overrideProvider(PrismaService)
  .useValue(prismaMock)
  .compile();
```

Now the test uses the real `OrdersService`, the real token configuration and the real module exports.
Only the database is fake. This catches a missing provider in `OrdersModule`, which a hand-built provider
list would hide.

## Test a controller

A controller has little logic. Its test checks that it passes the right arguments and returns the right
shape.

```ts title="src/users/users.controller.ts"
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.users.findOne(id);
  }

  @Post()
  create(@Body() body: CreateUserDto) {
    return this.users.create(body);
  }
}
```

```ts title="src/users/users.controller.spec.ts"
import { Test } from '@nestjs/testing';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

describe('UsersController', () => {
  let controller: UsersController;
  const users = {
    findOne: jest.fn(),
    create: jest.fn(),
  };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [{ provide: UsersService, useValue: users }],
    }).compile();

    controller = moduleRef.get(UsersController);
  });

  it('passes the id to the service', async () => {
    users.findOne.mockResolvedValue({ id: 7, name: 'Ada' });

    await expect(controller.findOne(7)).resolves.toMatchObject({ id: 7 });
    expect(users.findOne).toHaveBeenCalledWith(7);
  });
});
```

Calling the method directly passes a number, so `ParseIntPipe` never runs. The pipe is part of the HTTP
layer and is tested in the E2E suite. If you want a unit test for it, test the pipe class on its own.

```ts title="src/common/parse-int.pipe.spec.ts (excerpt)"
it('rejects a non-numeric id', async () => {
  await expect(pipe.transform('abc', { type: 'param' }))
    .rejects.toBeInstanceOf(BadRequestException);
});
```

## Test a guard

A guard reads metadata and the request, then returns a boolean or throws. Test it with a small fake
`ExecutionContext`.

```ts title="src/auth/roles.guard.spec.ts"
import { Reflector } from '@nestjs/core';
import { ExecutionContext } from '@nestjs/common';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';

@Roles('admin')
class AdminController {
  @Roles('admin')
  handler() {}
}

function contextFor(role: string) {
  return {
    getHandler: () => AdminController.prototype.handler,
    getClass: () => AdminController,
    switchToHttp: () => ({
      getRequest: () => ({ user: { id: '1', role } }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('allows an admin', () => {
    expect(guard.canActivate(contextFor('admin'))).toBe(true);
  });

  it('denies a normal user', () => {
    expect(guard.canActivate(contextFor('user'))).toBe(false);
  });
});
```

`new Reflector()` is a real instance; the guard reads real metadata from the decorators on the test
controller. The fake context implements only the methods the guard calls, which keeps the test small.

The two cases are the access matrix in miniature. Add a route with no `@Roles` metadata and assert that
it is allowed, then add a route where the method overrides the class and assert which value wins.

## Test an interceptor

An interceptor returns an observable. Use `lastValueFrom` to await it.

```ts title="src/common/timeout.interceptor.spec.ts"
import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { TimeoutInterceptor } from './timeout.interceptor';

const context = {} as ExecutionContext;

it('passes a fast response through', async () => {
  const next: CallHandler = { handle: () => of('ok') };

  await expect(lastValueFrom(new TimeoutInterceptor(50).intercept(context, next)))
    .resolves.toBe('ok');
});

it('fails when the handler is too slow', async () => {
  const next: CallHandler = {
    handle: () => throwError(() => new Error('slow')),
  };

  await expect(lastValueFrom(new TimeoutInterceptor(50).intercept(context, next)))
    .rejects.toThrow('slow');
});
```

`of('ok')` creates an observable that emits one value and completes. `throwError` creates one that
errors. Both are synchronous, so the test does not wait for a real timer.

## Test the whole application

An E2E test starts the real application and sends HTTP requests. It is the only level that proves the
route, the guard, the pipe and the status code work together.

```ts title="test/users.e2e-spec.ts"
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';

describe('Users (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns 400 for a non-numeric id', async () => {
    await request(app.getHttpServer())
      .get('/users/abc')
      .expect(400);
  });

  it('returns a user', async () => {
    const response = await request(app.getHttpServer())
      .get('/users/1')
      .expect(200);

    expect(response.body).toMatchObject({ id: 1 });
  });
});
```

`createNestApplication()` builds the application from the testing module. `app.init()` runs the module
initialisation hooks but does not listen on a port. `app.getHttpServer()` gives supertest the underlying
HTTP server, so requests go through the real router without a network hop.

`afterAll` closes the application, which runs `onModuleDestroy` and closes database connections. Without
it, Jest prints "did not exit one second after" and the CI job may hang.

### Share the bootstrap configuration

`main.ts` usually applies a global validation pipe, a prefix and a filter. If the test does not apply the
same settings, it tests a different application.

```ts title="src/bootstrap.ts"
import { INestApplication, ValidationPipe } from '@nestjs/common';

export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  return app;
}
```

```ts title="src/main.ts"
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
```

```ts title="test/users.e2e-spec.ts (excerpt)"
app = moduleRef.createNestApplication();
configureApp(app);
await app.init();
```

One function, used in both places. A global prefix that exists in production and not in tests turns every
E2E URL into a false result.

### Replace a guard for the test

Most E2E tests care about one feature, not the login flow. Override the authentication guard with one
that attaches a known user.

```ts title="test/orders.e2e-spec.ts (excerpt)"
const moduleRef = await Test.createTestingModule({
  imports: [AppModule],
})
  .overrideGuard(JwtAuthGuard)
  .useValue({
    canActivate: (context: ExecutionContext) => {
      context.switchToHttp().getRequest().user = { id: '1', role: 'admin' };
      return true;
    },
  })
  .compile();
```

Keep at least one E2E test that uses the real guard and asserts `401` for a request without a token.
Overriding every guard makes the whole suite pass while the application is open to anyone.

## Use a real database

Mocking Prisma proves that your service calls Prisma. It does not prove that the query is valid. Use a
separate database for integration and E2E tests.

```bash title=".env.test"
DATABASE_URL="postgresql://book:book@localhost:5432/book_test?schema=public"
```

```bash
docker compose exec db createdb -U book book_test
DATABASE_URL="postgresql://book:book@localhost:5432/book_test?schema=public" \
  npx prisma migrate deploy
```

Run the suite against that URL:

```bash
DATABASE_URL="postgresql://book:book@localhost:5432/book_test?schema=public" \
  npm run test:e2e
```

| Strategy | Isolation | Speed | When to use |
|---|---|---|---|
| Truncate tables in `beforeEach` | Strong | Medium | Most integration suites |
| Wrap each test in a transaction and roll back | Strong | Fast | Services that accept a transaction client |
| A fresh schema per worker | Strong | Slow | Parallel suites with conflicting data |
| A shared database with fixed ids | Weak | Fast | Small suites, never in parallel |

The transaction strategy is the fastest, but it only works when every query uses the same transaction
client. Prisma's interactive transactions make that awkward, so truncation is the simpler default.

```ts title="test/db.ts"
export async function resetDatabase(prisma: PrismaService) {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "order_items", "orders", "users" RESTART IDENTITY CASCADE',
  );
}
```

`RESTART IDENTITY` resets sequences so ids are predictable. `CASCADE` handles foreign keys. The table
names are quoted because PostgreSQL folds unquoted names to lowercase.

Call it in `beforeEach` for E2E tests that write, and never point it at a database you care about. A
guard in the helper is worth the four lines:

```ts title="test/db.ts (excerpt)"
if (!process.env.DATABASE_URL?.includes('_test')) {
  throw new Error('Refusing to truncate a non-test database.');
}
```

### Run database tests serially

Two Jest workers writing to one test database produce random failures. Limit the workers for that
configuration:

```json title="test/jest-e2e.json (excerpt)"
{
  "maxWorkers": 1
}
```

Serial is slower and predictable. Parallel workers with separate schemas are faster and more setup. Start
serial.

## Coverage

Collect coverage and fail below a threshold:

```bash
npm run test:cov
```

```text
-------------------|---------|----------|---------|---------|
File               | % Stmts | % Branch | % Funcs | % Lines |
-------------------|---------|----------|---------|---------|
All files          |   84.12 |    71.40 |   88.00 |   84.12 |
 users.service.ts  |   96.00 |    85.71 |  100.00 |   96.00 |
 orders.service.ts |   78.00 |    62.50 |  100.00 |   78.00 |
-------------------|---------|----------|---------|---------|
```

```ts title="jest.config.ts (excerpt)"
const config: Config = {
  collectCoverageFrom: [
    '**/*.(t|j)s',
    '!**/*.module.ts',
    '!**/*.dto.ts',
    '!**/main.ts',
  ],
  coverageThreshold: {
    global: {
      statements: 80,
      branches: 70,
      functions: 80,
      lines: 80,
    },
  },
};
```

Exclude files that have no behaviour worth testing: modules, DTOs and the bootstrap file. Including them
lowers the percentage without adding confidence.

A threshold is a floor, not a goal. When a branch is genuinely unreachable, exclude that line with a
comment that says why, rather than writing a test that exercises nothing.

## Continuous integration

The pipeline should run the same commands a developer runs, on a clean machine.

```yaml title=".github/workflows/ci.yml (excerpt)"
name: ci
on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_USER: book
          POSTGRES_PASSWORD: book
          POSTGRES_DB: book_test
        ports: ['5432:5432']
        options: >-
          --health-cmd "pg_isready -U book"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npx prisma migrate deploy
        env:
          DATABASE_URL: postgresql://book:book@localhost:5432/book_test
      - run: npm run lint
      - run: npm test -- --ci --coverage
      - run: npm run test:e2e
        env:
          DATABASE_URL: postgresql://book:book@localhost:5432/book_test
```

`npm ci` installs exactly the lockfile versions. `--ci` stops Jest from writing new snapshots. The
Postgres service health check waits until the database accepts connections, the same idea as the Compose
`service_healthy` condition from [Chapter 33](../infrastructure/docker.md).

Upload the coverage folder as an artifact if the team reviews reports. Post a comment on the pull request
only when the number changes enough to matter; a comment on every push becomes noise.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Testing module differs from `main.ts` | E2E misses the global prefix or validation | Extract `configureApp` |
| Forgetting `app.close()` | Jest hangs and CI times out | Close in `afterAll` |
| Overriding every guard | The suite passes while routes are unprotected | Keep one real-auth test |
| E2E tests share a database | Random failures in parallel | Serial run or separate schemas |
| No test-database guard | A truncate runs on development data | Check the URL contains `_test` |
| Mocking the class under test | The test checks the mock, not the code | Use the real service |
| `moduleRef.get` with `strict: false` everywhere | Missing imports stay hidden | Prefer strict lookup |
| Asserting on stack traces | Tests break on a library upgrade | Assert type, status and message |
| 100 percent coverage as a target | Tests that execute but do not check | Cover important branches |
| Running E2E in watch mode | Every save starts an application | Use a separate script |

## Practice

!!! example "Exercise 41.1: Break the testing module"

    Remove `UsersService` from the `providers` array in its spec and run the test. Read the error. Then
    add it back and remove the `UsersRepository` provider instead. Explain the difference between a
    missing provider and a missing dependency.

!!! example "Exercise 41.2: Test a route without its guard"

    Add an E2E test for an admin route. Override the guard to attach an admin user and assert `200`. Then
    remove the override and assert `401`. Keep both tests in the file.

!!! example "Exercise 41.3: Find the leak between tests"

    Write two tests that share a `jest.fn()`. In the first, call it twice. In the second, assert that it
    was called once. Watch the second fail. Add `jest.clearAllMocks()` in `beforeEach` and run again.

!!! example "Exercise 41.4: Measure the slowest test"

    Run `npm test -- --verbose` and find the three slowest tests. Move one database call to an
    integration suite and replace it with a fake in the unit suite. Compare the total time.

## Summary

- Jest finds `.spec.ts` files, runs them and reports pass or fail with a diff.
- `Test.createTestingModule()` builds a module for a test; `compile()` resolves it.
- Replace slow dependencies with `useValue` or `overrideProvider`.
- Test controllers by calling methods; test pipes, guards and interceptors as classes.
- Use `supertest` with `app.getHttpServer()` for E2E tests, and always close the application.
- Share global pipes, prefixes and filters through one `configureApp` function.
- Keep at least one E2E test with the real authentication guard.
- Use a separate test database, migrate it before the run and reset it between tests.
- Coverage is a floor for important code, not a score to maximise.
- Run install, migrate, lint, unit tests and E2E tests in CI on a clean machine.

## Related chapters

- Previous: [Testing Basics](testing-fundamentals.md)
- Next: [Code Quality](code-quality.md)
- Providers and tokens: [Providers and DI](../nestjs/providers.md)
- Guards: [Guards](../nestjs/guards.md)
- Prisma testing: [Prisma](../databases/prisma.md)
- CI and deployment: [Deployment](../advanced/production-deployment.md)
