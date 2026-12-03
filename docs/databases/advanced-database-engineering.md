# Advanced Databases

Part V builds an application that reads and writes real data. This chapter is about what happens when
that application meets real traffic, real data volume and a deploy that cannot stop the service.

Most database problems at this stage are not syntax problems. They are decisions about access paths,
lock scope, transaction length and connection count. The fixes are usually small, but you can only
choose them after measuring. This chapter teaches the measurements, the common failure patterns and
the safe operating procedures behind them.

The examples use PostgreSQL 16 and the same reports schema. The ideas apply to Prisma and TypeORM,
which both send SQL to the same server.

## What you will learn

- How to investigate a slow endpoint instead of guessing
- How to read `EXPLAIN` and `EXPLAIN (ANALYZE, BUFFERS)` output
- What sequential, index, bitmap and index-only scans mean
- How nested loop, hash and merge joins behave
- Why row estimates go wrong, and what `ANALYZE` does
- How to use `pg_stat_statements` to find the expensive queries
- How composite, covering, partial, expression, GIN and BRIN indexes differ
- How to find unused, duplicate and bloated indexes
- How to detect and fix N+1 queries
- How keyset pagination avoids deep offsets
- Which isolation anomalies PostgreSQL prevents, and which it does not
- How to retry serialization failures and deadlocks safely
- How row locks, `NOWAIT` and `SKIP LOCKED` work
- How to build a job queue without double-processing
- How advisory locks solve application-level mutual exclusion
- How to change a large table without a long outage
- How to size a connection pool and when to add PgBouncer
- How vacuum, bloat, partitioning and archiving keep tables healthy
- What read replicas can and cannot promise
- How row-level security supports multi-tenant data
- Which signals to monitor before users report the outage

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Query plan** | The steps PostgreSQL intends to take to answer a query. |
| **Planner** | The part of PostgreSQL that chooses a plan from statistics and costs. |
| **Sequential scan** | Read every row of a table in storage order. |
| **Index scan** | Walk an index and fetch matching rows from the table. |
| **Bitmap scan** | Collect matching row locations in a bitmap, then fetch them in batches. |
| **Index-only scan** | Answer from the index without visiting the table, when the visibility map allows it. |
| **Selectivity** | How small a fraction of rows a condition keeps. |
| **N+1** | One query for a list plus one query per item. |
| **Keyset pagination** | Continue a list from the last seen key instead of counting an offset. |
| **Isolation level** | The rules for what concurrent transactions may see. |
| **Write skew** | Two transactions each read a shared condition and write different rows, breaking it. |
| **Deadlock** | Two transactions each hold a lock the other needs. |
| **Advisory lock** | A lock with an application-defined meaning, managed by PostgreSQL. |
| **Connection pool** | A reusable set of database connections. |
| **PgBouncer** | A separate process that multiplexes many clients onto fewer PostgreSQL connections. |
| **Autovacuum** | The background process that cleans dead row versions. |
| **Bloat** | Space occupied by dead rows or empty pages that is not returned to the operating system. |
| **Partition** | A physical table that stores one slice of a logically larger table. |
| **Replica** | A second PostgreSQL server that receives changes from the primary. |
| **Row-level security** | Policies that filter rows per user or tenant inside the database. |

Each term is explained again where the chapter uses it. The table is only a map.

## Feature map

This chapter is the performance and operations half of Part V. It does not repeat the SQL basics.

| Area | What this chapter covers | Where the basics live |
|---|---|---|
| Plans | `EXPLAIN`, scans, joins, estimates, buffers | [Chapter 20](database-fundamentals.md), first look at a plan |
| Statistics | `ANALYZE`, `pg_stat_statements`, slow queries | This chapter |
| Indexes | Composite, covering, partial, expression, GIN, BRIN, bloat | [Chapter 20](database-fundamentals.md), B-tree basics |
| Query patterns | N+1, keyset pagination, batching | Chapters 20 to 22 |
| Isolation | Anomalies, write skew, serialization retries | [Chapter 20](database-fundamentals.md), isolation table |
| Locking | Row locks, `SKIP LOCKED`, advisory locks, deadlocks | [Chapter 20](database-fundamentals.md), `FOR UPDATE` preview |
| Migrations | Concurrent indexes, backfills, `NOT VALID`, expand and contract | Chapters 20 to 22, migration basics |
| Pooling | Sizing, PgBouncer modes, ORM notes | This chapter |
| Maintenance | Vacuum, bloat, partitioning, archiving | This chapter |
| Replication | Read replicas, lag, read-your-writes | This chapter |
| Multi-tenancy | Row-level security | This chapter |
| Monitoring | Activity, locks, slow log, capacity | This chapter and [Chapter 50](../advanced/production-deployment.md) |

The rule for the whole chapter: measure, change one thing, measure again. A performance change that
was not measured is a guess with extra steps.

## A method for performance work

A slow endpoint has many possible causes. Jumping to "add an index" wastes time when the real problem
is 40 round trips to the database or a lock held during an HTTP call.

Use this order:

1. **Reproduce the slowness.** Find the endpoint, the input size and the data volume that make it
   slow. "It feels slow" is not a measurement.
2. **Measure end to end.** Use request timing, logs and tracing to find the slow span. Is it the
   database, the network, serialization or an external API?
3. **Count the queries.** One slow query and 200 fast queries need different fixes.
4. **Look at the plan of the expensive query.** Use `EXPLAIN (ANALYZE, BUFFERS)`.
5. **Change one thing.** Add the index, rewrite the join, reduce the columns or batch the calls.
6. **Measure again with the same data.** Keep the before and after numbers.
7. **Check the write cost.** A new index makes writes slower and takes disk. Confirm the trade is
   worth it.

Record the numbers in the pull request. "List endpoint dropped from 1.8 s to 90 ms at 50,000 reports,
query count from 41 to 3" is a useful review comment. "Improved performance" is not.

## Read query plans

A query plan is a tree. The bottom nodes read rows from tables, and the upper nodes combine, sort,
filter or aggregate them. PostgreSQL's planner chooses the tree with the lowest estimated cost.

### EXPLAIN versus EXPLAIN ANALYZE

```sql
EXPLAIN
SELECT id, title
FROM reports
WHERE user_id = 42
ORDER BY created_at DESC
LIMIT 20;
```

`EXPLAIN` shows the plan and the estimates without running the query. `EXPLAIN ANALYZE` runs the query
and adds real times and row counts:

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, title
FROM reports
WHERE user_id = 42
ORDER BY created_at DESC
LIMIT 20;
```

Two warnings:

- `EXPLAIN ANALYZE` really executes the statement. For `UPDATE` or `DELETE`, wrap it in a transaction
  and roll back.
- The measured time includes the machine's current cache state. A plan that is fast on a warm cache
  may be slow on a cold one. Compare plans under the same conditions.

`BUFFERS` adds shared-memory block reads and hits. It answers "did this query read a lot of pages?"
better than time alone.

### Scan nodes

| Node | What it does | When it is reasonable |
|---|---|---|
| `Seq Scan` | Reads the whole table. | The table is small, or the query needs most rows. |
| `Index Scan` | Walks an index, then fetches matching table rows. | The filter is selective and returns few rows. |
| `Bitmap Index Scan` | Builds a bitmap of matching row locations. | The filter matches a moderate number of rows, or combines several indexes. |
| `Bitmap Heap Scan` | Fetches table pages in physical order from the bitmap. | Reduces random I/O after a bitmap index scan. |
| `Index Only Scan` | Answers from the index without table access. | All requested columns are in the index and the visibility map is clean. |

A sequential scan is not automatically a bug. Reading 10,000 rows from a small table can be cheaper
than walking an index and then fetching 9,000 scattered table pages. A sequential scan on a large
table with a selective filter usually is a problem.

An index-only scan depends on the visibility map. PostgreSQL must know that the pages are all-visible,
which vacuum maintains. A table with heavy writes may need more vacuum before index-only scans become
common.

### Join nodes

| Node | How it works | Good for |
|---|---|---|
| `Nested Loop` | For each outer row, find matching inner rows. | Small outer sets and an indexed inner join. |
| `Hash Join` | Build a hash table from one side, probe it with the other. | Large unsorted inputs with equality joins. |
| `Merge Join` | Sort both inputs, then walk them together. | Large inputs already sorted or indexed. |

A nested loop with a large outer set and no index on the inner side is the classic slow join. The plan
shows `loops=` greater than 1 and a high total time on the inner node.

### Costs, rows and estimates

A plan line looks like this:

```
Index Scan using reports_author_created_idx on reports
  (cost=0.43..18.75 rows=20 width=48) (actual time=0.021..0.048 rows=18 loops=1)
```

- `cost` is an arbitrary unit, not milliseconds. The first number is startup cost; the second is the
  estimated total cost.
- `rows` is the planner's estimate for this node.
- `width` is the estimated average row size in bytes.
- `actual time` is real milliseconds for the first and last row.
- `rows` after `actual` is the real count.
- `loops` is how many times the node ran.

The most useful comparison is estimated rows against actual rows. When they differ by a lot, the
planner may have chosen the wrong join or scan because its statistics are stale.

```sql
ANALYZE reports;
```

`ANALYZE` samples the table and updates the statistics the planner uses. Autovacuum runs it
automatically, but a table that changed massively in a short time may need a manual run. `VACUUM
ANALYZE` both cleans dead rows and refreshes statistics.

### pg_stat_statements

`EXPLAIN` explains one query. `pg_stat_statements` aggregates every query the server ran, normalized
so literals do not create separate entries.

Enable it in `postgresql.conf`:

```conf
shared_preload_libraries = 'pg_stat_statements'
pg_stat_statements.max = 10000
pg_stat_statements.track = all
```

Then create the extension in each database:

```sql
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
```

Find the queries that consume the most total time:

```sql
SELECT
  calls,
  round(total_exec_time::numeric, 1) AS total_ms,
  round(mean_exec_time::numeric, 1) AS mean_ms,
  rows,
  left(query, 100) AS query
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 10;
```

`total_exec_time` finds the query that costs the server the most overall. `mean_exec_time` finds the
query that is slow per call. A fast query called a million times can beat a slow query called once.

The view is reset on restart unless stats are persisted. Treat it as a rolling window, not an audit
log. [Chapter 50](../advanced/production-deployment.md) covers exporting metrics to a monitoring system.

## Index strategy

[Chapter 20](database-fundamentals.md) introduced B-tree indexes and the cost of writes. This section covers the designs that
solve real query shapes.

### Composite order

An index on `(user_id, created_at)` supports:

- `WHERE user_id = 42`
- `WHERE user_id = 42 ORDER BY created_at DESC`
- `WHERE user_id = 42 AND created_at >= '2026-01-01'`

It does not efficiently support `WHERE created_at >= ...` alone, because the leading column is
missing. This is the leftmost prefix rule. Put the equality column first and the range or sort column
second.

For a query with two equality filters and one sort, the order is usually both equality columns, then
the sort column:

```sql
CREATE INDEX reports_status_author_created_idx
  ON reports (status, user_id, created_at DESC);
```

That index supports `WHERE status = 'published' AND user_id = 42 ORDER BY created_at DESC`. It does
not replace an index for queries that filter only by `user_id`; the leading column differs.

### Covering indexes

A covering index includes every column the query needs, so PostgreSQL can answer from the index:

```sql
CREATE INDEX reports_author_created_covering_idx
  ON reports (user_id, created_at DESC)
  INCLUDE (title);
```

The key columns are `user_id` and `created_at`; `title` is stored in the leaf pages but is not part of
the search order. An index-only scan can return `title` without visiting the table, if the visibility
map allows it. `INCLUDE` keeps the key smaller than putting `title` in the key.

Covering indexes are not free. Every included column makes the index larger and every write more
expensive. Use them for a measured, frequent query, not everywhere.

### Partial indexes

A partial index covers only rows that satisfy a predicate:

```sql
CREATE INDEX reports_published_idx
  ON reports (published_at DESC)
  WHERE status = 'published';
```

This index is smaller and cheaper to maintain than an index on every report, and it matches the
common query for published reports. The planner uses it only when the query's `WHERE` implies the
index predicate. If the application changes the meaning of `published`, the index must change too.

Partial unique indexes enforce conditional uniqueness:

```sql
CREATE UNIQUE INDEX users_active_email_idx
  ON users (lower(email))
  WHERE deleted_at IS NULL;
```

That allows a deleted user's email to be reused while keeping active emails unique.

### Expression indexes

An expression index indexes the result of an expression:

```sql
CREATE INDEX users_email_lower_idx ON users (lower(email));
```

It supports `WHERE lower(email) = lower($1)`. The query must use the same expression; an index on
`email` does not help `lower(email)`. Expression indexes are useful for case-insensitive lookups and
for computed fields that are queried often.

### GIN and BRIN

B-tree is the default and fits equality, ranges and sorting. Two other index types solve different
problems:

- **GIN** indexes many values inside one row, such as a `jsonb` document, an array or a full-text
  search vector. It is larger and slower to update, but it makes containment queries fast.
- **BRIN** stores small summaries for ranges of physical pages. It is tiny compared with a B-tree and
  works well for huge tables whose values correlate with insertion order, such as time-series events.

```sql
CREATE INDEX events_payload_gin_idx ON events USING gin (payload);
CREATE INDEX events_created_brin_idx ON events USING brin (created_at);
```

Do not choose an index type by habit. Match it to the operator the query uses. A GIN index does not
help `ORDER BY created_at`, and a BRIN index does not help a lookup by a random UUID.

### Unused and duplicate indexes

Every index slows inserts and updates and occupies disk. Find indexes that are never used:

```sql
SELECT
  schemaname,
  relname AS table_name,
  indexrelname AS index_name,
  idx_scan,
  pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_stat_user_indexes
WHERE idx_scan = 0
ORDER BY pg_relation_size(indexrelid) DESC;
```

`idx_scan = 0` is a hint, not proof. The statistics reset on restart, a monthly report may use an
index once a month, and a unique index may exist for correctness rather than speed. Check the query
patterns and the application before dropping anything.

Duplicate indexes have the same leading columns or the same definition. They cost double on writes
and give no extra read benefit. Compare definitions in `pg_indexes` and drop the redundant one in a
migration.

### Index bloat

Frequent updates create dead index entries. A B-tree can accumulate empty pages that are not returned
to the operating system. Symptoms are an index much larger than the data it covers and a growing
share of the cache used for it.

```sql
SELECT
  indexrelname,
  pg_size_pretty(pg_relation_size(indexrelid)) AS size,
  idx_scan
FROM pg_stat_user_indexes
ORDER BY pg_relation_size(indexrelid) DESC
LIMIT 10;
```

`REINDEX INDEX CONCURRENTLY index_name` rebuilds an index without blocking writes. It needs extra disk
and time, and it cannot run inside a transaction block. Use it for a measured bloat problem, not as a
routine.

## N+1 queries

An N+1 problem is one query for a list plus one query for each row. It is the most common performance
bug in ORM code because the code looks like a simple loop.

### Detect it

```ts
const reports = await this.prisma.report.findMany({ take: 20 });

for (const report of reports) {
  const author = await this.prisma.user.findUnique({
    where: { id: report.authorId },
  });
  console.log(author?.name);
}
```

That is 1 query for the reports and up to 20 for the authors. At 100 rows it becomes 101 queries.
Each query has network latency, parsing and planning cost, so the endpoint slows down even if every
query uses an index.

Detection methods:

- Count queries in the ORM log for one request.
- Look for a repeated query shape with a different parameter.
- Use tracing to see many short database spans inside one request.

### Fix with a join

Load the relation in the same query:

```ts
const reports = await this.prisma.report.findMany({
  take: 20,
  include: { author: { select: { id: true, name: true } } },
});
```

```ts
const reports = await this.reports.find({
  take: 20,
  relations: { author: true },
});
```

One query returns the reports and the authors. The database does the join, and the network round trips
drop from 21 to 1. The cost is a wider result set; select only the columns the response uses.

### Fix with batching

Sometimes the related rows cannot be joined cleanly, for example when they come from another service
or a different database. Batch the ids:

```ts
const authorIds = [...new Set(reports.map((report) => report.authorId))];

const authors = await this.prisma.user.findMany({
  where: { id: { in: authorIds } },
  select: { id: true, name: true },
});

const byId = new Map(authors.map((author) => [author.id, author]));

for (const report of reports) {
  console.log(byId.get(report.authorId)?.name);
}
```

Two queries instead of 21. A DataLoader library generalizes this pattern by collecting ids requested
in the same tick and issuing one query. It is useful in GraphQL resolvers, where each field resolves
independently.

### Pagination and N+1

An N+1 bug often hides behind pagination. A page size of 20 looks fine in development, then a client
requests 500 rows and the endpoint issues 501 queries. Cap the page size in the DTO, and count queries
with the maximum allowed page size, not the default.

### Prisma and TypeORM notes

Prisma may issue more than one SQL statement for a nested relation. That is not automatically N+1;
the statements are for the whole page, not per row. Check the query log and count statements per
request.

TypeORM loads relations with joins when you ask for them. The dangerous pattern is a loop that calls a
repository or awaits a lazy relation. TypeORM's lazy relations return promises, so a loop can hide the
query. Prefer explicit `relations` and batch ids when a join is not possible.

## Keyset pagination

Offset pagination gets slower as the offset grows, and it can skip or repeat rows when data changes
between requests. Keyset pagination continues from the last row:

```sql
SELECT id, title, created_at
FROM reports
WHERE status = 'published'
  AND (created_at, id) < ('2026-12-01 10:00:00+00', 42)
ORDER BY created_at DESC, id DESC
LIMIT 20;
```

The row comparison `(created_at, id) < (...)` matches the index order when the index is
`(status, created_at DESC, id DESC)`. PostgreSQL can seek straight to the position instead of walking
the skipped rows.

Requirements:

- The sort must be unique. Add `id` as a tie-breaker when sorting by a non-unique column.
- The cursor must encode both values and be validated. A client can send anything.
- The index must match the filter and sort order.
- The client cannot jump to page 50 directly; it moves forward from a cursor or asks for a new
  filtered list.

Offset pagination is still fine for small tables, admin screens and cases where the total page count
must be shown. Use keyset pagination for large, growing lists and infinite scroll.

```ts
const page = await prisma.report.findMany({
  where: {
    status: 'PUBLISHED',
    ...(cursor
      ? {
          OR: [
            { createdAt: { lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, id: { lt: cursor.id } },
          ],
        }
      : {}),
  },
  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  take: 20,
});
```

The `OR` expresses the same tuple comparison in the Prisma filter language. Verify the generated SQL;
a filter that looks correct can still prevent an index scan.

## Transactions and isolation in production

[Chapter 20](database-fundamentals.md) introduced ACID and the isolation levels. This section is about the anomalies you meet in
real code and how to recover from them.

### Anomalies

| Anomaly | What happens | Prevented by |
|---|---|---|
| Dirty read | A transaction reads another transaction's uncommitted change. | `READ COMMITTED` and above; PostgreSQL never allows it. |
| Non-repeatable read | A row changes between two reads in one transaction. | `REPEATABLE READ` and `SERIALIZABLE`. |
| Phantom read | New rows appear in a repeated range query. | `SERIALIZABLE`; PostgreSQL's `REPEATABLE READ` also avoids phantoms. |
| Lost update | Two transactions read the same value and overwrite each other. | Row locks, `REPEATABLE READ` with retry, or `SERIALIZABLE`. |
| Write skew | Two transactions read a shared condition and write different rows, breaking it. | `SERIALIZABLE` or explicit locking. |

Write skew is the one that surprises people. Suppose a rule says at least one doctor must be on call.
Two transactions each see two doctors on call, each sets a different doctor to off call, and both
commit. The rule is broken even though neither transaction saw the other's uncommitted change.
`REPEATABLE READ` does not prevent this; `SERIALIZABLE` does, by aborting one transaction.

### Retry loop

At `SERIALIZABLE`, PostgreSQL may abort a transaction with SQLSTATE `40001` to preserve the illusion
of serial execution. A deadlock produces `40P01`. Both are retryable if the work is idempotent.

```ts
function isSerializationFailure(error: unknown): boolean {
  const candidate = error as {
    code?: string;
    driverError?: { code?: string };
  };

  const code = candidate.driverError?.code ?? candidate.code;
  return code === '40001' || code === '40P01' || code === 'P2034';
}

async function withRetry<T>(run: () => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (!isSerializationFailure(error) || attempt === attempts) {
        throw error;
      }

      const delay = 25 * 2 ** (attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delay + Math.random() * 25));
    }
  }
}
```

The backoff is exponential with jitter, so many clients do not retry in lockstep. The limit prevents
an infinite loop under sustained contention. Log the retry count; a rising rate means the transaction
is too long or the contention is too high.

Retry the whole transaction, not one statement. A partially executed transaction has already rolled
back. Do not put an email, a webhook or a payment call inside the retried block.

### Keep transactions short

A transaction holds locks and a connection until it commits. The longer it runs, the more likely it
blocks another transaction, holds a vacuum back or exhausts the pool.

Rules:

- Do external calls before opening the transaction.
- Do not wait for user input inside a transaction.
- Do not process a large batch in one transaction; chunk it.
- Set `idle_in_transaction_session_timeout` so a forgotten transaction is terminated.
- Set `statement_timeout` so one runaway query cannot hold locks forever.

```sql
SET idle_in_transaction_session_timeout = '30s';
SET statement_timeout = '5s';
```

These can be set per role or per connection. A global value that is too low breaks legitimate reports;
start with a generous limit and tighten it with evidence.

## Locking

PostgreSQL uses MVCC so readers do not block writers. Locks matter when two writers touch the same
row, or when application code needs mutual exclusion.

### Row lock modes

| Mode | Blocks | Use it when |
|---|---|---|
| `FOR UPDATE` | Other `FOR UPDATE`, `FOR NO KEY UPDATE`, `FOR SHARE`, `FOR KEY SHARE`, updates and deletes. | You will update the row and must prevent concurrent changes. |
| `FOR NO KEY UPDATE` | Weaker than `FOR UPDATE`; does not block `FOR KEY SHARE`. | You update non-key columns. |
| `FOR SHARE` | Blocks writers but allows other share locks. | You need the row to stay unchanged while you read related data. |
| `FOR KEY SHARE` | Blocks key changes and deletes, not ordinary updates. | You need the referenced key to stay stable. |

`SELECT ... FOR UPDATE` locks the returned rows until the transaction ends. Other transactions that
try to update those rows wait. In `REPEATABLE READ` or `SERIALIZABLE`, a row changed since the
transaction started causes an error instead of silently returning stale data.

### NOWAIT and SKIP LOCKED

```sql
SELECT id FROM jobs
WHERE status = 'pending'
ORDER BY created_at
LIMIT 1
FOR UPDATE NOWAIT;
```

`NOWAIT` returns an error immediately instead of waiting. Use it when waiting is worse than failing,
such as a user-facing action that can retry.

```sql
SELECT id FROM jobs
WHERE status = 'pending'
ORDER BY created_at
LIMIT 10
FOR UPDATE SKIP LOCKED;
```

`SKIP LOCKED` skips rows another transaction has locked. Workers do not queue behind the same row;
each gets a different job. This is the standard PostgreSQL queue pattern.

### Job queue pattern

```sql
WITH claimed AS (
  SELECT id
  FROM jobs
  WHERE status = 'pending'
  ORDER BY created_at
  LIMIT 10
  FOR UPDATE SKIP LOCKED
)
UPDATE jobs
SET status = 'running', started_at = now()
WHERE id IN (SELECT id FROM claimed)
RETURNING id, payload;
```

The CTE locks the selected rows, and the `UPDATE` marks them running in the same transaction. Another
worker running the same statement skips those rows and claims the next ones. Commit quickly; the lock
is held until commit.

This pattern is not a full queue. You still need:

- A visibility timeout or heartbeat so a crashed worker's jobs return to `pending`.
- Retry counts and a dead-letter state.
- Idempotent job handlers, because a crash after the external side effect but before the commit can
  cause a retry.
- Monitoring for jobs stuck in `running`.

A dedicated queue such as BullMQ with Redis ([Chapter 30](../infrastructure/redis-caching.md)) handles these for you. The SQL pattern is
useful when the job must be claimed in the same transaction as the data it changes.

### Advisory locks

Advisory locks are application-defined locks that PostgreSQL manages. They are useful when the thing
you need to protect is not a row, such as a nightly export or a per-account migration.

```sql
SELECT pg_try_advisory_xact_lock(42);
```

The transaction-level lock is released automatically at commit or rollback. The session-level
`pg_try_advisory_lock(42)` stays until `pg_advisory_unlock(42)` or the session ends. Prefer the
transaction-level form for short work; a leaked session lock can block forever.

Advisory locks do not enforce data rules. They are a coordination tool. Use a unique constraint or a
row lock when correctness depends on the data itself.

### Deadlocks

A deadlock happens when transaction A holds lock 1 and waits for lock 2, while transaction B holds
lock 2 and waits for lock 1. PostgreSQL detects it after `deadlock_timeout` (one second by default)
and aborts one transaction with `40P01`.

Prevention:

- Acquire locks in a consistent order. If every transfer locks the lower account id first, two
  transfers cannot form a cycle.
- Keep transactions short.
- Use one statement to update multiple rows when possible; PostgreSQL locks rows in a predictable
  order for a single statement.
- Add a retry loop for the deadlocks you cannot prevent.

Do not try to eliminate every deadlock. They are a normal consequence of concurrent writes. Make them
rare, make them cheap to retry and alert on a rising rate.

### Monitor locks

```sql
SELECT
  pid,
  pg_blocking_pids(pid) AS blocked_by,
  wait_event_type,
  wait_event,
  now() - query_start AS duration,
  left(query, 120) AS query
FROM pg_stat_activity
WHERE cardinality(pg_blocking_pids(pid)) > 0;
```

This shows which sessions are blocked and by whom. `pg_locks` lists every lock, granted or waiting.
A long `idle in transaction` session holding a lock is a common cause; find it and fix the code that
leaves the transaction open.

## Zero-downtime migrations

A schema change on a large table can lock writes for minutes. The safe pattern depends on the change,
but the principles are the same: take the smallest lock, do heavy work in batches, and keep old and
new application versions compatible during the deploy.

### Add a column

```sql
ALTER TABLE reports ADD COLUMN summary text;
```

Adding a nullable column without a default is a metadata-only change in modern PostgreSQL. Adding a
column with a constant default is also fast in PostgreSQL 11 and later. Adding a volatile default or a
`NOT NULL` constraint that requires a scan is not.

For a required column on a large table:

1. Add it as nullable.
2. Backfill it in batches.
3. Add a `CHECK (summary IS NOT NULL) NOT VALID` constraint.
4. Validate the constraint.
5. Set `NOT NULL`, which can use the validated check.

### Backfill in batches

```sql
UPDATE reports
SET summary = left(body, 80)
WHERE id IN (
  SELECT id
  FROM reports
  WHERE summary IS NULL
  ORDER BY id
  LIMIT 1000
);
```

Run this in a loop from a script, with a short pause between batches. Each batch is a separate
transaction, so locks are short and the table stays available. Monitor replication lag and lock waits
between batches. A single `UPDATE` over millions of rows holds locks, writes a huge amount of WAL and
can block vacuum.

### Add a constraint without a long lock

```sql
ALTER TABLE reports
  ADD CONSTRAINT reports_summary_not_null
  CHECK (summary IS NOT NULL) NOT VALID;

ALTER TABLE reports VALIDATE CONSTRAINT reports_summary_not_null;
```

`NOT VALID` adds the constraint without scanning existing rows. New and changed rows are checked
immediately. `VALIDATE CONSTRAINT` scans the table with a weaker lock than `ALTER TABLE ... SET NOT
NULL`, so writes continue. Once validated, `SET NOT NULL` can use the check and avoid another full
scan.

### Create an index concurrently

```sql
CREATE INDEX CONCURRENTLY reports_author_created_idx
  ON reports (user_id, created_at DESC);
```

`CONCURRENTLY` builds the index without blocking inserts, updates or deletes. It takes longer and
cannot run inside a transaction block. If it fails, it leaves an invalid index that still consumes
write overhead:

```sql
\d reports
-- "reports_author_created_idx" btree (...) INVALID
```

Drop it and try again:

```sql
DROP INDEX CONCURRENTLY reports_author_created_idx;
```

In TypeORM, set `transaction = false` on that migration. In Prisma, create the migration with
`--create-only`, remove any surrounding transaction wrapper, and apply it. A migration runner that
wraps everything in one transaction will fail on `CONCURRENTLY`.

### Rename with expand and contract

A direct `ALTER TABLE ... RENAME COLUMN` breaks old application instances that still use the old name.
Use three deploys:

1. **Expand:** add the new column, keep writing both, and backfill old rows.
2. **Migrate:** deploy code that reads the new column. Keep writing both for one release.
3. **Contract:** stop writing the old column, then drop it in a later migration.

The same pattern applies to table renames and splitting a column. The database and the application are
deployed separately, so both versions must work during the overlap.

### Set lock timeouts

```sql
SET lock_timeout = '3s';
ALTER TABLE reports ADD COLUMN summary text;
```

If the table is locked by a long query, the `ALTER` fails quickly instead of queueing behind it and
blocking every later query. A failed migration is visible and retryable; a lock queue is an outage.
Set `lock_timeout` in the migration session, not globally, unless you have measured the effect.

## Connection pooling

Every PostgreSQL connection is a server process with its own memory. Opening one per request is
expensive and quickly exceeds `max_connections`, which defaults to 100.

### Why pools

A pool keeps a small number of connections open and lends them to requests. The application saves the
cost of the handshake and the server stays within its limit. The pool must be smaller than the number
of concurrent requests; requests wait for a free connection.

### Sizing math

A simple starting point:

```
available = max_connections - reserved_for_admin_and_migrations
per_replica = floor(available / number_of_application_replicas)
pool_size = min(per_replica, workload_concurrency)
```

Example: `max_connections = 100`, reserve 10, three replicas. That leaves 90, or 30 per replica. A pool
of 20 each leaves headroom for migrations and monitoring. A pool of 50 each would exceed the server
limit before all replicas are busy.

The pool is not the only consumer. Migrations, `psql`, monitoring and background workers also connect.
Leave room for them.

More connections do not mean more throughput. Beyond the number of CPU cores, additional connections
add context switching and memory pressure. A smaller pool with fast queries usually beats a large
pool with slow ones.

### PgBouncer modes

PgBouncer is a separate process that accepts many client connections and maps them onto fewer server
connections.

| Mode | A server connection is assigned for | Trade-off |
|---|---|---|
| Session | The whole client connection. | Compatible with all PostgreSQL features; least multiplexing. |
| Transaction | One transaction. | Much better multiplexing; breaks session-level features. |
| Statement | One statement; multi-statement transactions are disallowed. | Maximum multiplexing; only for autocommit workloads. |

Transaction pooling breaks `SET`, `LISTEN`, session-level advisory locks, `WITH HOLD` cursors and
temporary tables that must survive across transactions. Protocol-level prepared statements are
supported in recent PgBouncer versions when `max_prepared_statements` is greater than zero, but older
versions and some drivers need them disabled.

If an ORM uses prepared statements against a transaction pooler, check the official guidance for that
ORM and pooler version. Prisma, for example, documents a `pgbouncer=true` connection parameter that
disables prepared statements for this setup. TypeORM's `pg` driver and a transaction pooler need the
same kind of verification.

### Serverless

A serverless function may create a new process per request. Each process creates its own pool, and the
number of pools can explode. Use a pooler in front of PostgreSQL, keep the per-instance pool very
small, and close connections when the runtime allows it. Serverless is the case where PgBouncer or a
managed pooler is usually mandatory, not optional.

## Keeping tables healthy

PostgreSQL does not overwrite rows in place. An `UPDATE` writes a new row version and leaves the old
one for vacuum.

### Dead tuples and VACUUM

A dead tuple is an old row version that no transaction can see. `VACUUM` marks its space reusable.
Without vacuum, tables and indexes grow, scans read more pages and performance falls.

```sql
VACUUM (VERBOSE, ANALYZE) reports;
```

`VACUUM` does not usually return disk space to the operating system; it makes space reusable inside
the table. `VACUUM FULL` rewrites the table and returns space, but it takes an `ACCESS EXCLUSIVE` lock
and blocks reads and writes. Use it only for a measured problem during a maintenance window, or use a
tool such as `pg_repack` that works online.

### Autovacuum

Autovacuum runs in the background and cleans tables after enough rows change. It is enabled by
default. Long-running transactions and abandoned replication slots can prevent it from removing dead
rows, because those rows may still be visible to the old snapshot.

Watch:

```sql
SELECT
  relname,
  n_live_tup,
  n_dead_tup,
  last_autovacuum,
  last_autoanalyze
FROM pg_stat_user_tables
ORDER BY n_dead_tup DESC
LIMIT 10;
```

A large `n_dead_tup` with an old `last_autovacuum` is a warning. Find the long transaction or the
disabled autovacuum setting before increasing thresholds blindly.

Vacuum also freezes old row versions so PostgreSQL can reuse transaction IDs. Transaction IDs are
32-bit and eventually wrap around. If vacuum cannot keep up, PostgreSQL approaches the wraparound
limit and eventually refuses new writes to protect the data. Long transactions and abandoned
replication slots are the usual reasons vacuum falls behind. Monitor the age of the oldest
unfrozen transaction, not only table size.

### Bloat

Bloat is space that belongs to the table but is no longer useful. It comes from dead tuples, empty
pages and index fragmentation. Symptoms: table or index size grows much faster than row count, and
sequential scans read many empty pages.

Measure with `pgstattuple` for a detailed report, or compare `pg_relation_size` with the live row
count. Fix with vacuum, `REINDEX CONCURRENTLY` for indexes, or an online repack for tables. Do not run
`VACUUM FULL` on a busy production table without a plan.

### Partitioning

Partitioning splits a large table into smaller physical tables. Queries that filter on the partition
key can skip unrelated partitions, and old data can be dropped by detaching a partition instead of
deleting millions of rows.

```sql
CREATE TABLE events (
  id bigint GENERATED ALWAYS AS IDENTITY,
  tenant_id bigint NOT NULL,
  created_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

CREATE TABLE events_2026_12 PARTITION OF events
  FOR VALUES FROM ('2026-12-01') TO ('2027-01-01');
```

The partition key must be part of the primary key. A unique constraint on `id` alone cannot be
enforced across partitions unless `created_at` is included, because PostgreSQL cannot enforce
uniqueness across separate tables without it.

Partitioning is not a substitute for indexes. Each partition still needs the indexes its queries use.
Too many partitions increase planning time and catalog size. Use it when a table is large enough that
retention or partition pruning solves a real problem, not by default.

### Archiving

Deleting old rows one by one creates dead tuples, WAL and index churn. For time-based data, detach the
old partition, archive it, then drop it. For non-partitioned tables, move rows in batches to an archive
table, then delete in batches with a pause.

Keep the retention rule in the application or a scheduled job, and document it. "We will delete old
data someday" becomes a 400 GB table and a difficult conversation.

## Replication and read replicas

A read replica receives changes from the primary and serves read queries. It is useful for reporting,
analytics and read-heavy endpoints, and it provides a standby for failover.

### Asynchronous lag

Most replicas are asynchronous: the primary commits before the replica receives the change. The
replica can be milliseconds or minutes behind. A query on the replica may return data that is older
than what the user just wrote.

Measure lag in bytes or seconds, and alert when it grows. A replica under heavy reporting load can
fall far behind the primary.

### Read-your-writes

If a request writes to the primary and immediately reads from a replica, the read may miss the write.
Patterns that avoid this:

- Read the row from the primary for a short period after a write by that user.
- Route all reads for a session to the primary until the replica catches up.
- Return the written data in the response instead of re-reading it.
- Use synchronous replication for the writes that cannot tolerate lag, accepting the latency cost.

Do not send a write to a replica. Replicas are read-only in normal streaming replication.

### Failover

Failover promotes a replica when the primary fails. It is not automatic in plain PostgreSQL; a
managed service or a tool such as Patroni coordinates it. The application must reconnect to the new
primary, and the pool must discard connections to the old one. Test failover before you need it; a
failover path that has never run is a hypothesis.

## Multi-tenancy and row-level security

A multi-tenant application stores data for several customers in one database. The common designs are:

| Design | Isolation | Cost |
|---|---|---|
| Separate database per tenant | Strongest | Many databases to migrate and monitor. |
| Separate schema per tenant | Strong | Many schemas, migration fan-out. |
| Shared tables with `tenant_id` | Weakest by default | Requires discipline in every query. |

For shared tables, PostgreSQL row-level security can enforce the tenant filter inside the database:

```sql
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY reports_tenant ON reports
  USING (tenant_id = current_setting('app.tenant_id', true)::bigint);
```

The application sets the tenant inside the transaction that runs the queries:

```sql
BEGIN;
SET LOCAL app.tenant_id = '42';
SELECT id, title FROM reports;
COMMIT;
```

`SET LOCAL` resets at the end of the transaction and does not leak to the next request that borrows
the connection. That matters with connection pooling, where the same server connection serves many
requests.

The table owner bypasses row-level security unless you use `FORCE ROW LEVEL SECURITY`. The
application role should not be the owner. Test that a query without a tenant setting returns no rows,
and that a query with the wrong tenant returns no rows.

Row-level security is defence in depth, not a replacement for authorization in the service. It stops
a forgotten `WHERE tenant_id = ...` from leaking data; it does not decide which user may see which
report.

## Observability

You cannot fix what you cannot see. A production database needs a small set of signals.

### What to monitor

| Signal | Why it matters |
|---|---|
| Query latency by endpoint | Users feel the total, not the SQL alone. |
| Slow query count and total time | Finds the expensive statements. |
| Connections used versus `max_connections` | Prevents connection exhaustion. |
| Pool wait time | Shows requests waiting for a connection. |
| Lock waits and deadlocks | Shows contention and transaction design problems. |
| Replication lag | Shows stale reads and failover risk. |
| Table and index size growth | Capacity and bloat. |
| Dead tuples and autovacuum age | Warns before bloat and transaction ID wraparound. |
| Cache hit ratio | Shows whether the working set fits in memory. |
| Disk usage and IOPS | Prevents running out of space or throughput. |

### Slow query log

```conf
log_min_duration_statement = 500ms
log_lock_waits = on
deadlock_timeout = 1s
```

`log_min_duration_statement` logs statements slower than the threshold. Start high enough that normal
traffic is not logged, then lower it while investigating. `log_lock_waits` records sessions that waited
longer than `deadlock_timeout`.

Logs are samples, not a complete profile. Pair them with `pg_stat_statements` and application tracing.

### Activity and waits

```sql
SELECT
  state,
  wait_event_type,
  wait_event,
  count(*)
FROM pg_stat_activity
GROUP BY state, wait_event_type, wait_event
ORDER BY count(*) DESC;
```

A large number of sessions in `idle in transaction` is a code problem. A large number waiting on
`ClientRead` means the application is not sending the next statement. A large number waiting on
`Lock` means contention. Read the wait event before changing a configuration value.

## Capacity planning

Capacity is about growth, not today's average.

- Estimate rows per month and the bytes per row, including indexes and WAL.
- Compare the working set (the pages queries actually read) with RAM. If the hot set fits, reads come
  from memory; if not, disk latency dominates.
- Plan connections for peak replicas, not the current replica count.
- Leave disk headroom for vacuum, index builds and backups.
- Load-test with production-sized data. A query that is fast on 10,000 rows may choose a different
  plan at 10 million.
- Revisit the plan after a major growth step. Statistics and indexes designed for last year's data may
  not fit this year's.

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Adding an index without measuring | Writes slow down and the query may not improve. | Read the plan first, then index the real filter. |
| Running `EXPLAIN ANALYZE` on an `UPDATE` | The update really happens. | Wrap it in a transaction and roll back. |
| Trusting estimated rows | The planner chooses a bad join. | Run `ANALYZE`; compare estimates with actuals. |
| Indexing every column | Large indexes and slow writes. | Index the query shapes you run. |
| Duplicate indexes | Double write cost, no read benefit. | Audit `pg_stat_user_indexes` and `pg_indexes`. |
| Deep `OFFSET` pagination | Later pages get slower. | Use keyset pagination. |
| A loop that queries per row | N+1 latency. | Join or batch the related rows. |
| Retrying a transaction with side effects | Duplicate emails or charges. | Keep side effects outside the retry. |
| Long transactions during HTTP calls | Locks, vacuum delay, pool exhaustion. | Do external work first. |
| Inconsistent lock order | Deadlocks. | Lock rows in a stable order. |
| `CREATE INDEX CONCURRENTLY` inside a transaction | The statement fails. | Set the migration to run outside a transaction. |
| Adding `NOT NULL` to a large table in one step | Long lock and table scan. | Backfill, add `NOT VALID`, validate, then set. |
| `VACUUM FULL` on a busy table | Blocks reads and writes. | Use online repack or a maintenance window. |
| A pool per serverless instance | Connection exhaustion. | Use a pooler and small pools. |
| Transaction pooling with session features | `SET`, `LISTEN` or advisory locks break. | Use session pooling or remove the feature. |
| Reading immediately from a replica | Stale data after a write. | Read from the primary or wait for the LSN. |
| RLS without `FORCE` | The table owner bypasses policies. | Use a non-owner role and test. |
| No slow query log | Outages are discovered by users. | Log slow statements and export metrics. |

## Practice

!!! example "Exercise 23.1: Read a plan"

    Run `EXPLAIN (ANALYZE, BUFFERS)` on a query filtered by `user_id` with and without the
    `reports_author_created_idx` index. Record the scan node, the estimated rows, the actual rows and
    the buffers. Which number told you the most?

!!! example "Exercise 23.2: Find the expensive query"

    Enable `pg_stat_statements`, run a few hundred requests, and query the view by `total_exec_time`.
    Pick the top statement and explain why it is expensive. Is it called often, slow per call, or
    both?

!!! example "Exercise 23.3: Prove an N+1"

    Write a loop that loads 50 reports and their authors one by one. Count the SQL statements in the
    ORM log. Rewrite it with a join or a batched `IN` query and count again. Record both numbers.

!!! example "Exercise 23.4: Claim jobs safely"

    Create a `jobs` table with 100 pending rows. Run two workers that use
    `FOR UPDATE SKIP LOCKED` to claim 10 jobs each. Confirm that no job is claimed twice. Then remove
    `SKIP LOCKED` and observe what the second worker does.

!!! example "Exercise 23.5: Add an index without blocking writes"

    On a table with at least 100,000 rows, run `CREATE INDEX CONCURRENTLY` in one session while
    another session inserts rows. Confirm the inserts continue. Then try the same statement inside
    `BEGIN` and `COMMIT` and record the error.

!!! example "Exercise 23.6: Size a pool"

    Given `max_connections = 100`, 12 reserved connections and 4 application replicas, calculate a
    safe pool size per replica. Then add a PgBouncer transaction pool and explain which session
    features your application must stop using.

## Summary

- Measure before changing: reproduce, time, count queries, read the plan, change one thing, measure
  again.
- `EXPLAIN` estimates; `EXPLAIN ANALYZE` executes; `BUFFERS` shows page reads and cache hits.
- Sequential scans are fine for small or broad queries and suspicious for selective ones.
- Nested loops need an indexed inner side; hash and merge joins suit large inputs.
- Estimated rows far from actual rows usually means stale statistics; `ANALYZE` refreshes them.
- `pg_stat_statements` finds the queries that cost the server the most overall.
- Index equality columns first, then the range or sort column.
- Covering, partial and expression indexes solve specific query shapes; GIN and BRIN fit special data.
- Unused and duplicate indexes cost writes; audit them before adding more.
- N+1 is one query per row; fix it with a join or a batched `IN` query.
- Keyset pagination stays fast and stable; deep offsets do not.
- PostgreSQL prevents dirty reads at every level and phantoms at `SERIALIZABLE`.
- Write skew needs `SERIALIZABLE` or explicit locking.
- Retry `40001` and `40P01` with backoff, and only for idempotent work.
- Row locks protect read, modify, write flows; `SKIP LOCKED` builds safe job queues.
- Advisory locks coordinate application work that is not a single row.
- Deadlocks are normal under contention; prevent them with lock order and keep transactions short.
- Zero-downtime migrations use nullable columns, batched backfills, `NOT VALID` checks and
  `CONCURRENTLY` indexes.
- Size pools from `max_connections` minus reserved slots, divided by replicas.
- PgBouncer transaction pooling breaks session features; verify prepared statements.
- Vacuum keeps dead tuples reusable; bloat and long transactions need attention.
- Partition large time-based tables and archive by detaching partitions.
- Read replicas lag; do not assume read-your-writes.
- Row-level security adds defence in depth for shared tables, with a non-owner role and `SET LOCAL`.
- Monitor latency, connections, locks, lag, size, dead tuples and disk.

## Related chapters

- Previous: [TypeORM](typeorm.md)
- Database fundamentals: [Databases](database-fundamentals.md)
- Prisma: [Prisma](prisma.md)
- Error handling and filters: [Error Handling](../nestjs/error-handling.md)
- Caching with Redis: [Chapter 30](../infrastructure/redis-caching.md)
- Docker and local infrastructure: [Chapter 33](../infrastructure/docker.md)
- Testing: [Chapter 41](../testing/jest-nestjs.md)
- Performance engineering: [Chapter 47](../advanced/performance.md)
- Production, backups and TLS: [Chapter 50](../advanced/production-deployment.md)
