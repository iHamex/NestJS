# Testing Basics

A release goes out on Friday. On Monday a customer reports that applying a discount code now returns
`500`. The change that caused it touched a single line in a pricing helper, and nobody noticed because
the only check before deploy was opening the home page.

A test is a small program that checks another program. It runs in seconds, it runs on every change, and
it fails before a customer does. This chapter explains the kinds of tests, what each one is good at, and
how to write one that will still be useful in a year.

## What you will learn

- What a test actually asserts, and what it does not
- The difference between unit, integration and end-to-end tests
- Why the test pyramid exists, and when to bend it
- The five kinds of test double, and when each one is honest
- How to structure a test with arrange, act and assert
- How to test errors, async code, time and randomness
- What coverage measures, and what it does not
- How to keep tests fast, independent and repeatable
- How to choose test data that catches real bugs
- How to recognise a test that will become flaky

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Test** | Code that runs other code and checks the result. |
| **Assertion** | A statement that must be true, such as `expect(total).toBe(90)`. |
| **Unit test** | A test of one small piece in isolation, usually one function or class. |
| **Integration test** | A test of several real pieces together, such as a service and a database. |
| **End-to-end (E2E) test** | A test that drives the running application through its public interface. |
| **Test double** | A stand-in for a real dependency. |
| **Stub** | A double that returns a fixed value. |
| **Spy** | A double that records how it was called. |
| **Mock** | A double with expectations about the calls it should receive. |
| **Fake** | A working but simplified implementation, such as an in-memory repository. |
| **Fixture** | Reusable test data. |
| **Factory** | A function that builds test data with sensible defaults. |
| **Coverage** | The share of lines, branches or functions that tests executed. |
| **Flaky test** | A test that passes and fails without a code change. |
| **Deterministic** | The same input always produces the same result. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Levels | Unit, integration, E2E and their trade-offs |
| Doubles | Dummy, stub, spy, mock and fake |
| Structure | Arrange, act, assert; one behaviour per test |
| Inputs | Boundaries, invalid values, empty collections |
| Errors | Expected exceptions and error messages |
| Async | Promises, rejected promises, timers |
| Data | Factories, fixtures and isolated databases |
| Quality | Coverage, mutation thinking, flaky tests |
| Scope | What to test, what not to test, and why |

## What a test is

A test has three parts: it prepares a situation, it runs the code, and it checks the result.

```ts title="src/pricing/discount.spec.ts"
import { applyDiscount } from './discount';

it('takes ten percent off a hundred', () => {
  const total = applyDiscount(100, 10);

  expect(total).toBe(90);
});
```

`applyDiscount(100, 10)` is the code under test. `expect(total).toBe(90)` is the assertion. If the
function returns `89.99`, the assertion fails and the test runner reports the expected and actual values.

A test that only calls a function and checks nothing is not a test. It proves the function did not
crash, which is useful, but it does not prove the function is correct.

### The assertion is the specification

The name of the test should describe the rule, not the implementation. `takes ten percent off a hundred`
is a rule. `calls Math.round` is an implementation detail that a refactor can break without changing
behaviour.

```ts title="src/pricing/discount.spec.ts (excerpt)"
it('rounds to whole cents', () => {
  expect(applyDiscount(19.99, 15)).toBe(16.99);
});

it('never returns a negative total', () => {
  expect(applyDiscount(10, 150)).toBe(0);
});
```

Each test states one rule. When it fails, the name tells you which rule broke before you open the code.

## The three levels

The same feature can be tested at three levels. Each level catches different bugs and costs different
amounts of time.

```mermaid
flowchart TD
    A[End-to-end: HTTP request to real app and database] --> B[Integration: service with real database]
    B --> C[Unit: function with fake dependencies]
    C --> D[Fast, many, narrow]
    A --> E[Slow, few, realistic]
```

| Level | What is real | Speed | Catches |
|---|---|---|---|
| Unit | One function or class; dependencies are doubles | Milliseconds | Logic errors, edge cases |
| Integration | Several real modules, often a real database | Tens to hundreds of ms | Wiring, SQL, serialisation |
| E2E | The whole application over HTTP | Seconds | Routing, guards, status codes, contracts |

A unit test for `applyDiscount` catches a wrong percentage. An integration test catches a repository
method that builds invalid SQL. An E2E test catches a controller that forgot `@UseGuards()`.

None of them replaces the others. A unit test cannot prove that a route is protected, and an E2E test
cannot practically cover every discount edge case.

### Why the pyramid is a shape, not a rule

The **test pyramid** says: many unit tests, fewer integration tests, very few E2E tests. The reason is
cost. A unit test runs in a millisecond; an E2E test that starts a database and an HTTP server may take
seconds.

Some teams invert part of the pyramid for a CRUD API. When most of the code is a thin layer over a
database, integration tests give more confidence per second than mocked unit tests. The useful rule is
not the shape. It is: test each behaviour at the lowest level that can still catch the bug.

| Bug | Lowest level that catches it |
|---|---|
| Wrong tax formula | Unit |
| Prisma query uses the wrong column | Integration |
| `PATCH` route returns `200` instead of `204` | E2E |
| Guard missing on one route | E2E or a route metadata test |
| Retry logic loops forever | Unit with fake timers |

### What not to test

Do not write a test for code you did not write and cannot change: the framework's router, the database
driver, the standard library. Do not test private methods directly; test the public behaviour that uses
them.

Do not assert on log lines or exact error stack traces. They change for reasons that have nothing to do
with correctness. Assert on the error type, the status code and the message the client sees.

## Test doubles

Most units depend on something slow or external: a database, an HTTP client, the clock, a mail service.
A **test double** stands in for that dependency.

| Kind | What it does | Example |
|---|---|---|
| Dummy | Fills a parameter and is never used | `null as unknown as Mailer` |
| Stub | Returns a fixed value | `{ findOne: () => user }` |
| Spy | Records calls, real or replaced behaviour | `jest.spyOn(mailer, 'send')` |
| Mock | Expects specific calls | `expect(mailer.send).toHaveBeenCalledWith(...)` |
| Fake | A small working implementation | An in-memory user repository |

### A stub removes the network

```ts title="src/users/users.service.spec.ts"
const users = {
  findOne: jest.fn().mockResolvedValue({
    id: 1,
    email: 'ada@example.com',
  }),
};

const service = new UsersService(users as never);

it('returns the user from the repository', async () => {
  await expect(service.findOne(1)).resolves.toMatchObject({ id: 1 });
  expect(users.findOne).toHaveBeenCalledWith({ where: { id: 1 } });
});
```

`mockResolvedValue` makes the stub return a promise. `toHaveBeenCalledWith` checks the exact argument.
The test runs without a database and without NestJS.

The cast `as never` is a shortcut because the stub does not implement every repository method. In a
larger test, type the double as a `Pick<UsersRepository, 'findOne'>` so the compiler checks the methods
you actually use.

### A fake is often better than a mock

A **fake** implements the same interface with simple behaviour. It is more code than a stub, and it makes
tests that survive refactors.

```ts title="test/fakes/in-memory-users.repository.ts"
export class InMemoryUsersRepository {
  private readonly rows = new Map<number, User>();

  async findOne(id: number) {
    return this.rows.get(id) ?? null;
  }

  async create(input: { email: string; name: string }) {
    const user = { id: this.rows.size + 1, ...input };
    this.rows.set(user.id, user);
    return user;
  }
}
```

```ts title="src/users/users.service.spec.ts (excerpt)"
const users = new InMemoryUsersRepository();
const service = new UsersService(users);

it('creates a user and finds it again', async () => {
  const created = await service.create({ email: 'ada@example.com', name: 'Ada' });

  await expect(service.findOne(created.id)).resolves.toMatchObject({
    email: 'ada@example.com',
  });
});
```

The fake tests a flow, not a call. If the service starts using `findByEmail` instead of `findOne`, the
fake needs that method and the test fails at compile time instead of passing with a stale mock.

### Spy on a real object

`jest.spyOn` wraps a real method and records calls. It is useful when the real behaviour is cheap and you
only need to observe it.

```ts title="src/orders/orders.service.spec.ts (excerpt)"
const logger = new Logger();
const spy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

await service.cancel(42);

expect(spy).toHaveBeenCalledWith('Order 42 was already cancelled');
```

`mockImplementation` stops the spy from printing during the test. Without it, the test output fills with
log lines that nobody reads.

Restore spies after each test with `jest.restoreAllMocks()` in `afterEach`. A spy that survives into
another test changes behaviour in a place that is hard to find.

## Structure a test

The **arrange, act, assert** pattern separates setup from the thing being tested.

```ts title="src/orders/orders.service.spec.ts"
it('rejects a cancel when the order has shipped', async () => {
  // Arrange
  const orders = new InMemoryOrdersRepository();
  const order = await orders.create({ status: 'shipped', customerId: 1 });
  const service = new OrdersService(orders);

  // Act
  const action = service.cancel(order.id);

  // Assert
  await expect(action).rejects.toThrow('A shipped order cannot be cancelled.');
});
```

The blank lines are not decoration. They make the test readable at a glance and show which line performs
the behaviour.

Keep one behaviour per test. A test that creates an order, cancels it, refunds it and checks the email
fails on the first problem and hides the rest.

```ts title="src/orders/orders.service.spec.ts (excerpt)"
it('marks a cancelled order', async () => {
  const order = await orders.create({ status: 'pending', customerId: 1 });

  await service.cancel(order.id);

  expect(await orders.findOne(order.id)).toMatchObject({ status: 'cancelled' });
});

it('refuses to cancel a shipped order', async () => {
  const order = await orders.create({ status: 'shipped', customerId: 1 });

  await expect(service.cancel(order.id)).rejects.toThrow();
});
```

Two tests, two rules. The first failure names the rule that broke.

### Name tests as sentences

A good name completes the sentence "it ...". `it('refuses to cancel a shipped order')` reads as a
requirement. `it('test cancel 2')` reads as a ticket number nobody can interpret later.

| Weak name | Better name |
|---|---|
| `test create` | `creates a user with a hashed password` |
| `works` | `returns an empty page when no orders match` |
| `error` | `rejects an expired token with 401` |
| `cancel` | `refuses to cancel an order that has shipped` |

## Test the edges

A function usually works for the obvious input. Bugs live at the boundaries.

```ts title="src/pricing/discount.spec.ts (excerpt)"
describe('applyDiscount', () => {
  it.each([
    [100, 0, 100],
    [100, 100, 0],
    [0, 50, 0],
    [19.99, 15, 16.99],
  ])('applies %i percent to %i', (total, percent, expected) => {
    expect(applyDiscount(total, percent)).toBe(expected);
  });
});
```

`it.each` runs the same body once per row and names the case with the values. It is compact and the
failure message names the exact input.

The rows cover: no discount, full discount, a zero total and a rounding case. Add the invalid values
next:

```ts title="src/pricing/discount.spec.ts (excerpt)"
it('rejects a negative percentage', () => {
  expect(() => applyDiscount(100, -10)).toThrow('Percentage must be between 0 and 100.');
});

it('rejects a percentage above 100', () => {
  expect(() => applyDiscount(100, 101)).toThrow(RangeError);
});
```

The checklist for edges is short:

- Zero, one, and the maximum allowed value
- Empty string, empty array, empty object
- Negative numbers where they make no sense
- Duplicate values in a unique field
- A value one above and one below a limit

## Test errors

An error path is behaviour. It deserves the same attention as the success path, and often more, because
it is the path nobody exercises by hand.

```ts title="src/users/users.service.spec.ts (excerpt)"
it('maps a duplicate email to 409', async () => {
  users.create.mockRejectedValue(
    new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '6.0.0',
    }),
  );

  await expect(service.create({ email: 'ada@example.com', name: 'Ada' }))
    .rejects.toBeInstanceOf(ConflictException);
});
```

`rejects` asserts that the promise failed. `toBeInstanceOf` checks the exception class, which is what the
HTTP layer uses to choose a status code. Do not assert on the full stack trace.

For a synchronous function, wrap the call:

```ts title="src/pricing/discount.spec.ts (excerpt)"
expect(() => applyDiscount(100, -1)).toThrow(RangeError);
```

`expect(applyDiscount(100, -1))` without the wrapper calls the function before `expect` runs, so the
throw escapes the assertion and the test fails for the wrong reason.

## Test async code

Return or await the promise. A test that forgets to return it finishes before the assertion runs and
passes no matter what.

```ts title="src/orders/orders.service.spec.ts (excerpt)"
it('returns the saved order', async () => {
  await expect(service.create(input)).resolves.toMatchObject({ id: 7 });
});
```

```ts title="src/orders/orders.service.spec.ts (excerpt, wrong)"
it('returns the saved order', () => {
  expect(service.create(input)).resolves.toMatchObject({ id: 7 });
});
```

The second version looks similar and is wrong. Jest sees a test that returned nothing and reports a pass
before the promise settles, or a warning about an unhandled assertion.

### Time and randomness

A function that calls `new Date()` or `Math.random()` is not deterministic. Replace the source.

```ts title="src/tokens/token.service.spec.ts (excerpt)"
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-01T10:00:00Z'));
});

afterEach(() => {
  jest.useRealTimers();
});

it('expires a token after fifteen minutes', () => {
  const token = service.create();

  jest.advanceTimersByTime(15 * 60 * 1000);

  expect(service.isValid(token)).toBe(false);
});
```

`useFakeTimers` replaces the clock. `setSystemTime` fixes the current time. `advanceTimersByTime` moves it
forward without waiting. Restore real timers afterwards, or later tests inherit a frozen clock.

For randomness, inject a generator:

```ts title="src/orders/order-number.ts"
export type RandomSource = () => number;

export function orderNumber(random: RandomSource = Math.random) {
  return `ORD-${Math.floor(random() * 1_000_000).toString().padStart(6, '0')}`;
}
```

```ts title="src/orders/order-number.spec.ts"
it('formats the number with six digits', () => {
  expect(orderNumber(() => 0.000042)).toBe('ORD-000042');
});
```

The default keeps production behaviour. The parameter makes the test exact.

## Coverage

**Coverage** reports which lines, branches, functions and statements the tests executed.

```bash
npm test -- --coverage
```

```text
File              | % Stmts | % Branch | % Funcs | % Lines |
------------------|---------|----------|---------|---------|
discount.ts       |   96.00 |    87.50 |  100.00 |   96.00 |
orders.service.ts |   88.10 |    72.22 |  100.00 |   88.10 |
```

| Column | What it counts |
|---|---|
| Statements | Executed statements |
| Branch | Both sides of every `if`, `switch` and ternary |
| Functions | Called functions |
| Lines | Executed lines |

Coverage measures execution, not correctness. A test that calls a function and asserts nothing raises
coverage and proves nothing. A line covered by an assertion that checks the wrong value is covered and
still wrong.

Use coverage to find untested areas, not as a target. A team that demands 100 percent usually gets tests
that call getters and assert `toBeDefined()`.

```json title="package.json (excerpt)"
{
  "jest": {
    "coverageThreshold": {
      "global": {
        "branches": 70,
        "functions": 80,
        "lines": 80,
        "statements": 80
      }
    }
  }
}
```

A threshold is useful as a ratchet: it stops coverage from falling. Set it slightly below today's number,
then raise it when a feature adds tests, never lower it to make a build pass.

### Mutation thinking

A stronger question than "is this line covered?" is "if I broke this line, would a test fail?". Change
`>=` to `>`, remove a `return`, invert a condition, and run the suite. If everything still passes, the
test is watching the line without checking it.

You do not need a mutation testing tool to start. Do it by hand on the most important function in a
module and fix the tests that miss the change.

## Fast, independent, repeatable

Three properties separate a useful suite from one people skip.

**Fast.** A unit test suite should finish in seconds. Slow tests stop being run before a commit. Move
database and network work to integration tests and keep the unit tests in memory.

**Independent.** A test must not depend on another test's leftovers. Create the data it needs inside the
test or in `beforeEach`. Do not rely on a row that "the earlier test creates".

**Repeatable.** The same code produces the same result on every machine and at every hour. That means no
real clock, no random ids without a seed, no dependency on test execution order and no shared database
that another developer is using.

```ts title="test/setup.ts"
beforeEach(() => {
  jest.clearAllMocks();
});

afterAll(async () => {
  await dataSource.destroy();
});
```

`clearAllMocks` resets call counts between tests. `destroy` closes the connection so the test process can
exit instead of hanging.

### A flaky test is a bug

A **flaky test** passes sometimes and fails sometimes without a code change. The usual causes are:

| Cause | Symptom | Fix |
|---|---|---|
| Real clock | Fails near midnight or on a slow machine | Fake timers |
| Fixed `sleep` | Passes locally, fails in CI | Wait for a condition |
| Shared state | Fails only when run with the full suite | Isolate the data |
| Unordered results | Fails when the database returns rows in another order | Sort explicitly |
| Port conflict | `EADDRINUSE` in parallel runs | Random port or a test container |
| Unawaited promise | Assertion runs too early | Await the promise |

Never retry a flaky test to make the pipeline green. Find the shared state or the clock. A retry hides the
bug and teaches the team to ignore red builds.

## Test data

Hard-coded values scattered through tests become unmaintainable. Use a **factory** with defaults and
override only what the test cares about.

```ts title="test/factories/user.factory.ts"
let sequence = 0;

export function makeUser(overrides: Partial<User> = {}): User {
  sequence += 1;

  return {
    id: sequence,
    email: `user${sequence}@example.com`,
    name: `User ${sequence}`,
    role: 'user',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}
```

```ts title="src/users/users.service.spec.ts (excerpt)"
const admin = makeUser({ role: 'admin' });
const expired = makeUser({ createdAt: new Date('2020-01-01T00:00:00Z') });
```

The factory gives every test a valid object. The override states what matters for this test. A unique
email avoids collisions when a test inserts several users into a real database.

Keep fixtures small. A 400-line JSON fixture is hard to read and hides which field the test depends on.
Build the one object the test needs.

## Test against a real dependency

A **Testcontainer** is a disposable Docker container started by the test suite itself. The suite creates a
fresh PostgreSQL, runs migrations, and removes the container at the end. It gives you a real database
without a shared staging server and without ordering bugs between test runs.

```bash
npm install --save-dev @testcontainers/postgresql
```

```ts title="test/postgres.container.ts"
import { PostgreSqlContainer } from '@testcontainers/postgresql';

export async function startPostgres() {
  const container = await new PostgreSqlContainer('postgres:16-alpine')
    .withDatabase('test')
    .withUsername('test')
    .withPassword('test')
    .start();

  return {
    url: container.getConnectionUri(),
    stop: () => container.stop(),
  };
}
```

```ts title="test/setup-db.ts (excerpt)"
import { startPostgres } from './postgres.container';

let database: Awaited<ReturnType<typeof startPostgres>>;

beforeAll(async () => {
  database = await startPostgres();
  process.env.DATABASE_URL = database.url;
});

afterAll(async () => {
  await database.stop();
});
```

A container takes seconds to start, so use one per test file, not one per test. Docker must be running in
CI. When Docker is not available, Docker Compose with a fixed service is the simpler fallback: start it
before the suite and truncate the tables between tests. Both approaches are better than mocking the
database, because a mock cannot catch a broken migration or a constraint you forgot.

## Test the contract between services

A **contract test** checks that two programs still agree on the shape of a message, without starting both
of them. The consumer writes down what it needs, and the provider's test checks that it still provides it.

```ts title="test/contracts/order-placed.contract.spec.ts"
import { orderPlacedSchema } from '../../src/events/order-placed.schema';

it('still satisfies the billing consumer contract', () => {
  const event = {
    id: 'evt_1',
    name: 'order.placed',
    payload: { orderId: 42, totalCents: 1999, customerId: 7 },
  };

  expect(orderPlacedSchema.safeParse(event).success).toBe(true);
});
```

```ts title="src/events/order-placed.schema.ts (excerpt)
import { z } from 'zod';

export const orderPlacedSchema = z.object({
  id: z.string(),
  name: z.literal('order.placed'),
  payload: z.object({
    orderId: z.number().int().positive(),
    totalCents: z.number().int().nonnegative(),
    customerId: z.number().int().positive(),
  }),
});
```

The schema is the contract in executable form. Renaming `totalCents` fails the consumer's test before
deployment, not in production at 2 a.m. A contract test does not prove the provider behaves correctly; it
proves the two sides still speak the same language.

## Choose what to test first

Not every function deserves a test on day one. Start where a mistake is expensive and hard to see.

| Area | Why it earns tests |
|---|---|
| Money and pricing | A rounding error costs real money |
| Permissions | A missing check leaks data |
| Authentication | A bug locks everyone out or lets everyone in |
| State transitions | `pending` to `cancelled` has rules |
| External input parsing | Users send everything |
| Retry and timeout logic | Failures appear only under load |
| Migrations | A wrong migration is hard to undo |

Skip tests for a trivial getter, a DTO with no logic, or code generated by a tool. Test the behaviour
around them.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| No assertion | The test always passes | Assert the result |
| Testing implementation details | A refactor breaks tests without changing behaviour | Assert observable results |
| One huge test | The first failure hides the rest | One behaviour per test |
| Forgetting `await` | The assertion runs too early | Return or await the promise |
| Shared mutable state | Tests pass alone and fail together | Create data per test |
| Real clock and random ids | Flaky failures | Fake timers, injected random |
| 100 percent coverage as a goal | Tests that execute but do not check | Cover important branches |
| Retrying a flaky test | The bug stays in production | Fix the cause |
| Snapshot of a whole response | Every change looks like a failure | Assert the fields that matter |
| Testing the framework | Slow suite, no new information | Test your code |

## Practice

!!! example "Exercise 40.1: Break the assertion"

    Write a test for a `formatPrice(cents)` function. Confirm it passes. Then change the function to
    return a string with the wrong currency symbol and confirm the test fails with a readable message.

!!! example "Exercise 40.2: Find the missing edge"

    Write `isValidPassword` with a minimum length of 8. Write tests for 7, 8 and 9 characters. Then add
    a rule that requires a number and watch which of your tests fail. Add the missing cases.

!!! example "Exercise 40.3: Replace a mock with a fake"

    Take a service test that mocks three repository methods. Replace the mock with an in-memory fake and
    rewrite the assertions to check the stored data instead of the calls. Note which assertions became
    simpler and which became harder.

!!! example "Exercise 40.4: Catch a flaky test"

    Write a test that waits 100 ms with `setTimeout` before asserting. Run it twenty times in a loop and
    record the failures. Replace the wait with fake timers and run it again.

## Summary

- A test prepares a situation, runs code and asserts a result.
- Unit tests are fast and narrow; integration tests check real wiring; E2E tests check the public
  interface.
- Choose the lowest level that can still catch the bug you fear.
- Stubs return values, spies record calls, mocks expect calls, fakes implement behaviour.
- Arrange, act, assert, with one behaviour per test and a name that states the rule.
- Test the edges, the error paths and the async paths explicitly.
- Replace the clock and randomness to keep tests deterministic.
- Coverage shows what ran, not what is correct. Use it to find gaps, not as a target.
- Tests must be fast, independent and repeatable. A flaky test is a bug.
- Factories with overrides keep test data readable.

## Related chapters

- Previous: [AI Backends](../ai/ai-backends.md)
- Next: [Jest Testing](jest-nestjs.md)
- Error mapping: [Error Handling](../nestjs/error-handling.md)
- Guards and permissions: [Guards](../nestjs/guards.md)
- Database testing: [Prisma](../databases/prisma.md)
- Reliability under failure: [Reliability](../advanced/reliability.md)
