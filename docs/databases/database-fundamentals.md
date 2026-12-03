# Databases

An API keeps its data in memory only while the process runs. Restart the process and the data is
gone. A database is a separate program that stores data on disk, handles many clients at the same
time, and protects the rules you declare about that data.

This chapter teaches the relational model and SQL with PostgreSQL 16. It starts from a running
database, builds a small schema for users, reports and tags, then uses it to explain keys,
constraints, joins, indexes, transactions, migrations and access control. The next two chapters use
the same ideas through Prisma and TypeORM.

A note on scope: this chapter covers the database itself. It does not teach an ORM yet. The last
section explains how a NestJS application connects, and names the chapter that owns each integration.

## What you will learn

- Why a database is different from a JSON file on disk
- What a relational database, table, row, column and schema are
- How to run PostgreSQL 16 with Docker and connect with `psql`
- How to choose common column types, and why money is not a floating-point number
- How `NULL` behaves in comparisons, sorting and aggregates
- How primary keys, identity columns, foreign keys and check constraints work
- How one-to-one, one-to-many and many-to-many relationships are stored
- What normalization is, and when duplication is acceptable
- How to write `INSERT`, `SELECT`, `UPDATE`, `DELETE`, joins, aggregates and subqueries
- How indexes help reads and cost writes, and how to read `EXPLAIN`
- How transactions, isolation levels and row locks protect concurrent changes
- How migrations change a live schema without breaking clients
- How to limit database access and avoid SQL injection
- How pagination, connection pools and N+1 queries affect performance
- How database testing works, and where Prisma and TypeORM fit in NestJS

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Database** | A program that stores data and answers queries from clients. |
| **Relational database** | A database that stores data in tables with rows and columns, and relates tables with keys. |
| **Table** | One kind of thing, such as users or reports. |
| **Row** | One record in a table, such as one user. |
| **Column** | One field of a record, with a name and a type, such as `email`. |
| **Schema** | A namespace that groups tables, or the structure of the tables themselves. |
| **Primary key** | The column or columns that identify a row uniquely. |
| **Foreign key** | A column that points to a row in another table, and must match it. |
| **Constraint** | A rule the database enforces, such as unique email addresses. |
| **Index** | A lookup structure that makes some reads faster. |
| **Query** | A request for data or a change to data. |
| **SQL** | Structured Query Language, the language used to talk to a relational database. |
| **Transaction** | A group of statements that succeed or fail together. |
| **Commit** | Make a transaction's changes permanent. |
| **Rollback** | Undo a transaction's uncommitted changes. |
| **Migration** | A versioned script that changes the schema. |
| **ORM** | Object-Relational Mapper, a library that maps tables to classes and queries to methods. |
| **Connection pool** | A small set of reusable database connections shared by the application. |
| **N+1 query** | One query for a list plus one more query for each item in it. |

Each term is explained again where the chapter uses it in detail. The table is only a map.

## Feature map

A database chapter can drift into three directions: too much SQL syntax, too much administration,
or a single CRUD demo. This table states what belongs here and what belongs to a later chapter.

| Area | What this chapter covers | Where the deeper work lives |
|---|---|---|
| Storage model | Databases, schemas, tables, rows, columns | [Chapter 23](advanced-database-engineering.md), Advanced Database Engineering |
| Types and `NULL` | Common PostgreSQL types, null logic, defaults | [Chapter 21](prisma.md) and 22, mapping types in an ORM |
| Integrity | Primary keys, foreign keys, unique, check, not null | [Chapter 22](typeorm.md), entity relations |
| Relations | One-to-one, one-to-many, many-to-many, self-reference | [Chapter 21](prisma.md) and 22, ORM relation APIs |
| Querying | CRUD, joins, aggregates, subqueries, CTEs, window functions | [Chapter 23](advanced-database-engineering.md), query tuning |
| Indexes | B-tree, composite, partial, covering, `EXPLAIN` | [Chapter 23](advanced-database-engineering.md), plans, statistics and locks |
| Transactions | ACID, isolation levels, row locks | [Chapter 23](advanced-database-engineering.md), deadlocks, retries, `SKIP LOCKED` |
| Schema changes | Migration files, expand and contract | [Chapter 21](prisma.md), Prisma Migrate; [Chapter 22](typeorm.md), TypeORM migrations |
| Access and safety | Roles, grants, injection, network exposure | [Chapter 27](../security/application-security.md), Application Security; [Chapter 28](../infrastructure/configuration.md), configuration |
| Performance | Projection, pagination, N+1 preview, pooling | [Chapter 23](advanced-database-engineering.md) and [Chapter 47](../advanced/performance.md), Performance Engineering |
| Testing | Separate test database, rollback, fixtures | [Chapter 41](../testing/jest-nestjs.md), Jest and NestJS testing |
| NestJS integration | Driver plus provider, ORM as the higher level | [Chapter 21](prisma.md), Prisma; [Chapter 22](typeorm.md), TypeORM |

The rows are taught in the order a new backend engineer meets them: store data, protect it, query
it, make it fast, change it safely, then connect it to the application.

## Why not a JSON file

A small script can keep data in a JSON file:

```json
{
  "reports": [
    { "id": 1, "title": "Monthly report", "status": "draft" }
  ]
}
```

This works until two requests arrive at the same time. Both read the file, both change their own
copy, and the last write erases the other change. A crash in the middle of a write can leave a
truncated file that no longer parses. There is no rule that prevents a report from pointing at a
user who does not exist, and no way to ask for "the ten newest reports for user 42" without reading
every record into memory.

A database server solves these problems as its main job:

- It coordinates concurrent writers with locks and transactions.
- It writes changes durably, so a crash after a commit does not lose them.
- It enforces constraints such as unique emails and valid foreign keys.
- It executes queries with indexes instead of scanning everything.
- It lets many application instances share the same data.

The cost is a second process to run, configure, secure and back up. That cost is why a real backend
uses a database instead of a file.

## Run PostgreSQL locally

The book uses PostgreSQL 16. The fastest local setup is the official Docker image. Docker itself is
covered in [Chapter 33](../infrastructure/docker.md), so here is only the minimum needed to follow the SQL.

Create a file named `compose.yaml` in a practice folder:

```yaml title="compose.yaml"
services:
  db:
    image: postgres:16
    restart: unless-stopped
    environment:
      POSTGRES_USER: book
      POSTGRES_PASSWORD: book_dev_password
      POSTGRES_DB: book
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - book_pg_data:/var/lib/postgresql/data

volumes:
  book_pg_data:
```

Start it:

```bash
docker compose up -d
docker compose ps
```

The image reads these variables only when it creates the data directory for the first time:

- `POSTGRES_USER` creates that user as a superuser and creates a database with the same name.
- `POSTGRES_PASSWORD` is required. The container refuses to start without it.
- `POSTGRES_DB` optionally renames the default database.
- The volume keeps data after the container is removed. Without it, a new container starts empty.
- `127.0.0.1:5432:5432` publishes the port on localhost only, not on every network interface.

The official image documents that mounts must use `/var/lib/postgresql/data` for PostgreSQL 17 and
below. PostgreSQL 18 changes the path, so do not copy this volume path to an 18 image without
checking the image documentation.

Connect with `psql` inside the container:

```bash
docker compose exec db psql -U book -d book
```

You should see a prompt with the database name:

```text
book=#
```

If Docker is not available, install PostgreSQL 16 from the official packages for your operating
system, create a database, and run `psql` with the same connection details. The SQL in this chapter
does not depend on Docker.

### The psql commands you need

`psql` is the official command-line client. It has two kinds of commands: SQL statements that end
with a semicolon, and backslash commands that control the client.

| Command | What it does |
|---|---|
| `\l` | List databases. |
| `\c book` | Connect to the `book` database. |
| `\dt` | List tables in the current schema. |
| `\d reports` | Describe the columns, indexes and constraints of one table. |
| `\di` | List indexes. |
| `\dn` | List schemas. |
| `\x` | Toggle expanded output, useful for wide rows. |
| `\timing` | Show how long each statement takes. |
| `\q` | Quit. |

Run one to confirm the connection works:

```sql
SELECT current_database(), current_user, version();
```

The output names the database, the user and the server version. The third value is long; the
important part is that it starts with `PostgreSQL 16`.

## The shape of a relational database

A PostgreSQL server can host several databases. A database contains schemas, and a schema contains
tables. A table contains rows, and each row has columns.

```text
server
  database: book
    schema: public
      table: users
        row: 1, ada@example.com, Ada
        row: 2, grace@example.com, Grace
      table: reports
```

The `public` schema exists by default. Small applications usually keep their tables there. Larger
systems sometimes create one schema per module, which makes ownership and permissions easier to
reason about.

This chapter uses one schema and four tables:

| Table | Holds |
|---|---|
| `users` | People who can write reports. |
| `reports` | One report per row, written by one user. |
| `tags` | Reusable labels such as `finance` or `security`. |
| `report_tags` | Which tags belong to which reports. |

## Create the schema

Run the following script in `psql`. It creates all four tables with their keys and constraints.

```sql title="schema.sql"
CREATE TABLE users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'published' OR published_at IS NOT NULL)
);

CREATE TABLE tags (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE
);

CREATE TABLE report_tags (
  report_id bigint NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
  tag_id bigint NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (report_id, tag_id)
);
```

`psql` answers each statement with `CREATE TABLE`. Check the result:

```text
book=# \dt
          List of relations
 Schema |    Name     | Type  | Owner
--------+-------------+-------+-------
 public | report_tags | table | book
 public | reports     | table | book
 public | tags        | table | book
 public | users       | table | book
(4 rows)
```

The exact spacing and column widths differ by terminal. The four table names are what matters.

Before explaining the details, see one table in full:

```text
book=# \d reports
                                      Table "public.reports"
    Column    |           Type           | Collation | Nullable |           Default
--------------+--------------------------+-----------+----------+------------------------------
 id           | bigint                   |           | not null | generated always as identity
 user_id      | bigint                   |           | not null |
 title        | text                     |           | not null |
 body         | text                     |           | not null | ''::text
 status       | text                     |           | not null | 'draft'::text
 published_at | timestamp with time zone |           |          |
 created_at   | timestamp with time zone |           | not null | now()
Indexes:
    "reports_pkey" PRIMARY KEY, btree (id)
Foreign-key constraints:
    "reports_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
Check constraints:
    "reports_status_check" CHECK (status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text]))
    "reports_check" CHECK (status <> 'published'::text OR published_at IS NOT NULL)
```

The output lists the columns, the indexes and the constraints. `reports_pkey` is the index created
by the primary key. `reports_user_id_fkey` is the foreign key. The two check constraints hold the
rules written in the script. Reading this output is a practical skill: it tells you exactly what the
database enforces, without trusting the application code.

## Column types and NULL

A column type controls what values are accepted and how much space they use. The following types
cover most backend tables.

| Type | Stores | Use it for |
|---|---|---|
| `bigint` | Whole numbers up to about 9.2 quintillion | Identifiers, counters that can grow |
| `integer` | Whole numbers up to about 2.1 billion | Small counters, ages, quantities |
| `numeric(p, s)` | Exact decimal numbers | Money, prices, tax rates |
| `text` | Text of any length | Emails, titles, descriptions |
| `boolean` | `true`, `false` or `NULL` | Flags such as `is_active` |
| `timestamptz` | Date and time, stored in UTC | Created, updated and published times |
| `date` | A calendar date without a time | Birth dates, billing dates |
| `uuid` | A 128-bit identifier | Public ids, distributed systems |
| `jsonb` | Structured JSON, stored in a binary form | Flexible metadata, external payloads |

### Money is numeric, not floating point

`real` and `double precision` store approximations. PostgreSQL's documentation recommends `numeric`
for monetary amounts and other values where exactness is required. A price of `0.1` plus `0.2` can
print as `0.30000000000000004` with floating point. `numeric` keeps the decimal digits exact.

```sql
CREATE TABLE invoices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  total numeric(10, 2) NOT NULL CHECK (total >= 0)
);
```

`numeric(10, 2)` allows eight digits before the decimal point and two after it, so the largest value
is `99999999.99`. The check constraint rejects negative totals. Both rules are enforced even if a
bug in the application forgets them.

### Timestamps are stored in UTC

`timestamptz` is short for `timestamp with time zone`. PostgreSQL stores the value internally in UTC
and converts it to the session's time zone for display. This is why it is the right default for
events such as `created_at`: the same instant is recorded correctly regardless of the server's local
zone.

```sql
SET TIME ZONE 'America/New_York';
SELECT now();
```

The output shows an offset. Change the session zone and the same instant displays differently. The
stored value did not change.

Use `date` for values where a time of day is meaningless, such as a birthday. Do not use a timestamp
for a birthday, because time zones will eventually move it to the previous day.

### Text and length limits

PostgreSQL stores `text` and `varchar(n)` with the same performance. `varchar(120)` only adds a
length limit. Prefer `text` plus a check constraint when the limit is a business rule:

```sql
title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120)
```

The rule is then visible in `\d reports` and enforced for every client, not only for the API. The
application should still validate the same rule to return a friendly error before the request reaches
the database.

### NULL is not zero and not empty text

`NULL` means "unknown" or "no value". It is not `0`, and it is not `''`. This distinction matters
because comparisons with `NULL` produce `NULL`, not `true` or `false`:

```sql
SELECT NULL = NULL;
```

```text
 ?column?
----------
(1 row)
```

The result is an empty cell, which means `NULL`. To test for a missing value, use `IS NULL` or
`IS NOT NULL`:

```sql
SELECT id, published_at
FROM reports
WHERE published_at IS NULL;
```

This query returns draft reports, because their `published_at` is unknown. Writing
`WHERE published_at = NULL` returns no rows, because the comparison itself is unknown.

`NULL` also affects aggregates. `count(*)` counts rows, while `count(column)` counts only non-null
values:

```sql
SELECT count(*) AS rows, count(published_at) AS published FROM reports;
```

If three reports exist and one is published, the result is `3` and `1`. This difference is a common
source of wrong dashboard numbers.

Use `NOT NULL` when a value is required, and use `COALESCE` when a null should fall back to a
default at read time:

```sql
SELECT title, COALESCE(body, '') AS body FROM reports;
```

Prefer `NOT NULL DEFAULT ''` over nullable text when empty text is a valid value, because then the
column has one meaning instead of two.

## Keys and constraints

Constraints are rules enforced by the database for every client: the API, a migration script, a
reporting tool and a person typing SQL. The application validates data to produce good error
messages; the database validates it to protect the data.

### Primary keys

A primary key identifies one row. It must be unique and not null, and a table can have only one.

```sql
id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY
```

`GENERATED ALWAYS AS IDENTITY` creates an identity column. PostgreSQL attaches a sequence and fills
the column automatically on insert. The column is implicitly `NOT NULL`. `ALWAYS` rejects a
user-supplied value unless the `INSERT` uses `OVERRIDING SYSTEM VALUE`, which protects the sequence
from accidental collisions.

`BY DEFAULT` is the softer variant: it fills the value when none is supplied, but accepts an explicit
value. `serial` is the older equivalent and still common in existing databases. Prefer identity
columns in new schemas, because they are part of the SQL standard and avoid separate sequence
permission quirks.

A surrogate key such as `id` has no business meaning. A natural key such as `email` does. Keep the
surrogate key as the primary key and put a unique constraint on the natural key. Emails change; a
primary key used by other tables should not.

```sql
email text NOT NULL UNIQUE
```

`UNIQUE` creates a unique index. Two users cannot share an email, and the database rejects the second
insert even if two API instances race.

### Foreign keys

A foreign key makes one table's column refer to a row in another table:

```sql
user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE
```

The database now rejects a report whose `user_id` does not exist. This is referential integrity: the
reference always points at a real row.

The `ON DELETE` action decides what happens when the referenced row is deleted:

| Action | What happens | Use it when |
|---|---|---|
| `NO ACTION` | Reject the delete if referencing rows exist. This is the default. | You want an explicit cleanup step. |
| `RESTRICT` | Reject the delete immediately. | The child must never disappear silently. |
| `CASCADE` | Delete the referencing rows too. | The child cannot exist without the parent. |
| `SET NULL` | Set the referencing column to `NULL`. | The relation is optional. |
| `SET DEFAULT` | Set it to the column default. | The default points at a real row, such as an "unknown" record. |

`NO ACTION` and `RESTRICT` look similar. `NO ACTION` checks at the end of the statement or
transaction and can be deferred; `RESTRICT` checks immediately. For a beginner, both mean "do not
delete a parent that still has children" until you deliberately defer the constraint.

Choose actions by meaning, not convenience. Report rows belong to their author, so `ON DELETE
CASCADE` is reasonable: deleting a user removes that user's reports. Deleting a tag should not delete
reports, so `report_tags` cascades but `reports` does not. A product referenced by past orders should
usually use `RESTRICT`, because deleting it would erase history.

### Check constraints

A check constraint is a boolean expression that must be true for every row:

```sql
status text NOT NULL DEFAULT 'draft'
  CHECK (status IN ('draft', 'published', 'archived'))
```

This rejects any other status, including an empty string or a typo such as `publised`. The database
does not need an enum type for a small fixed set, and changing a check constraint is a normal
migration.

A check constraint passes when the expression is true **or null**. Since `NULL > 0` is `NULL`, a
check does not make a column required. Add `NOT NULL` separately when the value is mandatory.

Checks cannot reference other tables. For cross-table rules, use a foreign key, a unique constraint
or a transaction that reads and writes consistently.

The second check in `reports` is a cross-column rule:

```sql
CHECK (status <> 'published' OR published_at IS NOT NULL)
```

A report may be a draft without a publish time, but it cannot be published without one. This is the
kind of rule that application bugs forget after a refactor, and the database keeps enforcing it.

## Relationships

Tables relate through keys. The three common shapes are one-to-one, one-to-many and many-to-many.

### One-to-many

One user writes many reports. Each report has exactly one author. The foreign key lives on the many
side, in `reports.user_id`.

```text
users 1 -------- N reports
```

This is the most common relationship in application data: an order has items, a team has members, a
report has comments. The foreign key is on the child table, and the parent does not store a list of
child ids. Storing an array of ids in the parent would be hard to constrain and hard to query.

### One-to-one

One user has one profile. A separate table is useful when the profile is large, optional or has
different access rules. The foreign key still lives on one side, with a unique constraint so two
profiles cannot point at the same user:

```sql
CREATE TABLE profiles (
  user_id bigint PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  bio text NOT NULL DEFAULT '',
  website text
);
```

Using `user_id` as both the primary key and the foreign key enforces one profile per user. The profile
does not need its own identity column unless other tables refer to the profile by id.

### Many-to-many

One report has many tags, and one tag belongs to many reports. A relational database stores this with
a join table:

```sql
CREATE TABLE report_tags (
  report_id bigint NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
  tag_id bigint NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (report_id, tag_id)
);
```

The composite primary key makes each pair unique, so the same tag cannot be added twice to one
report. Each column is also a foreign key. This table has no identity column because the pair is the
identity.

The same pattern appears as `order_items`, `post_likes`, `user_roles` and `project_members`. When a
join table needs extra data, such as `added_at` or `added_by`, add columns to it. It is then a real
entity, not only a link.

### Self-reference

A table can reference itself. A report may have a parent report when it is a revision or a reply:

```sql
parent_id bigint REFERENCES reports (id) ON DELETE SET NULL
```

`parent_id` is nullable, because a top-level report has no parent. This is a one-to-many relationship
inside one table. Recursive queries with `WITH RECURSIVE` can walk such a tree, which [Chapter 23](advanced-database-engineering.md)
covers with query plans and deeper SQL.

### The schema as a diagram

```mermaid
erDiagram
    USERS ||--o{ REPORTS : writes
    REPORTS ||--o{ REPORT_TAGS : has
    TAGS ||--o{ REPORT_TAGS : labels

    USERS {
        bigint id PK
        text email UK
        text display_name
        timestamptz created_at
    }
    REPORTS {
        bigint id PK
        bigint user_id FK
        text title
        text status
        timestamptz published_at
    }
    TAGS {
        bigint id PK
        text name UK
    }
    REPORT_TAGS {
        bigint report_id PK, FK
        bigint tag_id PK, FK
    }
```

Read the diagram from left to right. `||--o{` means one user to zero or more reports. The double line
marks the required side. `PK` marks a primary key, `FK` a foreign key and `UK` a unique key. The
optional profile table from the one-to-one section is not part of the four-table practice schema.

The diagram is a summary. The real source of truth is the schema and its constraints, which is why
migrations are reviewed like code.

## Normalization

Normalization is the process of removing duplicated data and storing each fact once. The first three
normal forms answer three questions.

**First normal form (1NF):** every column holds one value, not a list. A `tags` column containing
`"finance,security"` is not 1NF. Splitting it into `report_tags` fixes the problem.

**Second normal form (2NF):** every non-key column depends on the whole primary key. In
`report_tags (report_id, tag_id, report_title)`, the title depends only on `report_id`, not on the
pair. Move it to `reports`.

**Third normal form (3NF):** no non-key column depends on another non-key column. In
`reports (id, user_id, user_email)`, the email depends on `user_id`, not on the report. Move it to
`users` and join when needed.

Why it matters:

- A user's email is stored once. Changing it cannot leave two reports with different values.
- A tag rename touches one row.
- Constraints stay simple, because each fact lives in the table that owns it.

Normalization is not a religion. Reporting and analytics often store a denormalized copy to avoid
expensive joins, and APIs sometimes cache a display name on a row. The rule is to duplicate
deliberately, document which copy is authoritative, and have a plan for updating the copy. Accidental
duplication is the problem; measured denormalization is a design decision.

## SQL: writing and reading data

SQL statements fall into two groups for this chapter: statements that change data and statements
that read it. Start by inserting rows.

```sql
INSERT INTO users (email, display_name)
VALUES
  ('ada@example.com', 'Ada Lovelace'),
  ('grace@example.com', 'Grace Hopper')
RETURNING id, email;
```

`INSERT` lists the columns, then the values. Columns with defaults, such as `id` and `created_at`, are
omitted. `RETURNING` makes PostgreSQL return the generated values, which saves a second query and
shows the assigned ids.

The output is:

```text
 id |       email
----+-------------------
  1 | ada@example.com
  2 | grace@example.com
(2 rows)
```

Now add reports. Instead of guessing the user id, select it:

```sql
INSERT INTO reports (user_id, title, body, status, published_at)
SELECT id, 'Monthly report', 'Revenue and retention.', 'published', now()
FROM users
WHERE email = 'ada@example.com'
RETURNING id, title, status;
```

`INSERT ... SELECT` inserts whatever the query returns. It is useful for seed data and for copying
rows during a migration. In application code, the user id is already known, so a plain `VALUES` list
with a parameter is more common.

Add tags and connect them:

```sql
INSERT INTO tags (name) VALUES ('finance'), ('security')
RETURNING id, name;

INSERT INTO report_tags (report_id, tag_id)
SELECT r.id, t.id
FROM reports r
CROSS JOIN tags t
WHERE r.title = 'Monthly report'
RETURNING report_id, tag_id;
```

`CROSS JOIN` pairs every selected report with every selected tag. Here each side returns one row, so
the result is one link.

### SELECT

`SELECT` chooses columns, `FROM` chooses tables, `WHERE` filters rows, `ORDER BY` sorts and `LIMIT`
cuts the result:

```sql
SELECT id, title, status, created_at
FROM reports
WHERE status = 'published'
ORDER BY created_at DESC
LIMIT 20;
```

SQL is declarative: you describe the result, not the loop. The planner decides whether to scan the
table or use an index.

`ORDER BY` is not guaranteed unless you write it. Without `ORDER BY`, the database may return rows in
any order, and that order can change after an update or a new index.

### UPDATE and DELETE

`UPDATE` changes rows that match a condition:

```sql
UPDATE reports
SET status = 'archived'
WHERE id = 1
RETURNING id, status;
```

The `WHERE` clause is not optional in practice. `UPDATE reports SET status = 'archived'` changes
every row. Before a manual update, run the same condition as a `SELECT` and check the row count.

`DELETE` removes rows:

```sql
DELETE FROM reports
WHERE id = 1;
```

A delete either succeeds or violates a foreign key. With `ON DELETE CASCADE` on `report_tags`,
deleting a report removes its tag links automatically.

Many applications prefer a soft delete for user-visible records: add `deleted_at timestamptz` and
filter it in queries. The row stays for auditing, and a restore is possible. Soft deletes make unique
constraints harder, because a deleted email still occupies the unique index unless the index is
partial. Decide the policy per table instead of applying it everywhere.

### Joins

A join combines rows from two tables using a condition. The most common join follows a foreign key:

```sql
SELECT r.id, r.title, u.display_name AS author
FROM reports r
JOIN users u ON u.id = r.user_id
ORDER BY r.created_at DESC;
```

`JOIN` means `INNER JOIN`: only reports with a matching user appear. Since `user_id` is `NOT NULL`
and enforced by a foreign key, every report has an author, so an inner join loses nothing here.

A `LEFT JOIN` keeps rows from the left table even when no match exists:

```sql
SELECT u.display_name, r.id AS report_id, r.title
FROM users u
LEFT JOIN reports r ON r.user_id = u.id
ORDER BY u.display_name, r.id;
```

Users without reports appear once, with `NULL` in the report columns. This is how you list "all users
and their reports" without dropping users who have none.

Join conditions belong in `ON`. A filter on the right table belongs in `ON` for a left join if you
want to keep unmatched left rows; putting it in `WHERE` removes them, because `NULL` fails the
condition. This is one of the most common SQL mistakes.

### Aggregates and GROUP BY

Aggregates collapse many rows into one value:

```sql
SELECT count(*) AS total_reports,
       count(published_at) AS published_reports
FROM reports;
```

`count(*)` counts rows. `count(published_at)` counts non-null publish times. `avg`, `sum`, `min` and
`max` work the same way: they ignore `NULL`, except `count(*)`.

`GROUP BY` produces one row per group:

```sql
SELECT u.display_name, count(r.id) AS report_count
FROM users u
LEFT JOIN reports r ON r.user_id = u.id
GROUP BY u.id, u.display_name
ORDER BY report_count DESC, u.display_name;
```

Every column in `SELECT` must be aggregated or listed in `GROUP BY`. Grouping by `u.id` is enough in
PostgreSQL when `u.id` is the primary key, because the other columns of that row are functionally
dependent on it. Grouping by both id and name is explicit and portable.

`HAVING` filters groups after aggregation, while `WHERE` filters rows before it:

```sql
SELECT u.display_name, count(r.id) AS report_count
FROM users u
JOIN reports r ON r.user_id = u.id
GROUP BY u.id, u.display_name
HAVING count(r.id) >= 2
ORDER BY report_count DESC;
```

Use `WHERE` for conditions on individual rows. Use `HAVING` for conditions on the aggregate, such as
"at least two reports".

### Subqueries and EXISTS

A subquery is a query inside another query. `EXISTS` checks whether any row matches:

```sql
SELECT u.id, u.email
FROM users u
WHERE EXISTS (
  SELECT 1
  FROM reports r
  WHERE r.user_id = u.id
);
```

This lists users who have at least one report. `SELECT 1` is a convention: `EXISTS` only cares
whether a row exists, not which columns it returns.

`IN` is useful for a small list of values:

```sql
SELECT id, title
FROM reports
WHERE user_id IN (
  SELECT id FROM users WHERE display_name LIKE 'A%'
);
```

`EXISTS` usually behaves better than `IN` when the subquery is large or contains `NULL`, because
`NOT IN` with a `NULL` in the list returns no rows. That `NULL` rule surprises many developers.

### Common table expressions

A common table expression (CTE) names a query so the main query can read it:

```sql
WITH published AS (
  SELECT id, user_id, title, published_at
  FROM reports
  WHERE status = 'published'
)
SELECT user_id, count(*) AS published_count
FROM published
GROUP BY user_id
ORDER BY published_count DESC;
```

`WITH` is not a temporary table. It is a named query that PostgreSQL can inline or materialize
depending on the version and the plan. Use it to make a long query readable, not because you assume
it is faster.

### Window functions

A window function computes a value across related rows without collapsing them:

```sql
SELECT id,
       user_id,
       title,
       row_number() OVER (
         PARTITION BY user_id
         ORDER BY created_at DESC
       ) AS position
FROM reports;
```

`PARTITION BY user_id` restarts the numbering for each user. `ORDER BY created_at DESC` decides which
report is number one. Unlike `GROUP BY`, every original row stays in the result. Window functions
are useful for "latest report per user", rankings and running totals. [Chapter 23](advanced-database-engineering.md) covers the query
plans behind them.

## Indexes

An index is a separate structure that lets the database find rows without reading the whole table.
The PostgreSQL documentation compares it to the index at the back of a book: you look up a term and
jump to the page instead of reading every page.

PostgreSQL creates indexes automatically for primary keys and unique constraints. Add others for the
queries you actually run.

```sql
CREATE INDEX reports_user_created_idx
ON reports (user_id, created_at DESC);
```

This index helps queries that filter by `user_id` and sort by `created_at`:

```sql
SELECT id, title, created_at
FROM reports
WHERE user_id = 1
ORDER BY created_at DESC
LIMIT 20;
```

### Column order in a composite index

A composite index is ordered like a phone book: last name first, then first name. It helps searches
that start with the first column. `(user_id, created_at)` helps `WHERE user_id = 1`, and also
`WHERE user_id = 1 ORDER BY created_at`. It does not help a query that filters only on `created_at`.

When you design a composite index, put the equality column first and the range or sort column second.
Then check the plan instead of assuming.

### Unique, partial and covering indexes

A unique index enforces a rule and speeds lookups:

```sql
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));
```

This makes emails unique regardless of case. The practice schema already has a case-sensitive
`UNIQUE` constraint on `email`, so it allows both `Ada@example.com` and `ada@example.com`. When
you need case-insensitive uniqueness, replace that constraint with this expression index in a
migration. Keep both only if both rules are genuinely intended, because each one costs an index and
rejects a different set of rows. The application should also normalize emails before saving them.

A partial index covers only the rows that match a condition:

```sql
CREATE INDEX reports_published_idx
ON reports (published_at DESC)
WHERE status = 'published';
```

It is smaller than a full index because drafts and archives are excluded. It helps only queries that
include the same condition. This is a good fit for "latest published reports", which is a frequent
query on a small subset of a large table.

A covering index adds extra columns with `INCLUDE`:

```sql
CREATE INDEX reports_user_created_covering_idx
ON reports (user_id, created_at DESC)
INCLUDE (title, status);
```

The index stores the extra columns, so a query that needs only those columns can be answered from
the index. This costs space. Add it after measuring, not before.

### The cost of an index

Every index speeds some reads and slows every write, because the database must update the index when
a row changes. Indexes also consume disk and memory. An index that no query uses is pure cost.

Indexes are worth adding when:

- The table is large and the query returns a small part of it.
- The column appears in `WHERE`, `JOIN` or `ORDER BY`.
- The query is frequent or slow enough to matter.

Indexes are usually not worth adding when:

- The table is tiny, because a sequential scan is cheap.
- The query returns most rows anyway.
- The column has very few distinct values, such as a boolean flag.

### Read a query plan

`EXPLAIN` shows how PostgreSQL plans a statement. `EXPLAIN ANALYZE` also runs it and reports actual
times and row counts.

```sql
EXPLAIN ANALYZE
SELECT id, title
FROM reports
WHERE user_id = 1
ORDER BY created_at DESC
LIMIT 20;
```

Sample output on a table with enough rows:

```text
Limit  (cost=0.29..12.42 rows=20 width=40) (actual time=0.031..0.061 rows=20 loops=1)
  ->  Index Scan using reports_user_created_idx on reports
        (cost=0.29..618.71 rows=1000 width=40) (actual time=0.028..0.055 rows=20 loops=1)
        Index Cond: (user_id = 1)
Planning Time: 0.120 ms
Execution Time: 0.084 ms
```

The numbers differ on every machine and after every `ANALYZE`. Read the shape:

- `Seq Scan` reads the table from start to finish. Normal for small tables or wide result sets.
- `Index Scan` uses an index, then fetches matching rows.
- `Index Cond` is the condition satisfied by the index.
- `rows` is an estimate. `actual ... rows` is the real count.
- A large gap between estimate and actual suggests stale statistics. Run `ANALYZE`.

`EXPLAIN ANALYZE` executes the statement. Never run it on an `UPDATE` or `DELETE` in production
without a transaction that you can roll back, because the change really happens.

The planner may ignore an index when the table is small, when most rows match, when the statistics are
stale, or when the query applies a function to the indexed column:

```sql
WHERE lower(email) = 'ada@example.com'
```

This cannot use a plain index on `email`. It can use the expression index on `lower(email)` shown
earlier. The lesson is to index the expression the query actually uses.

## Transactions

A transaction groups statements so they succeed or fail together. The classic example is a transfer:
subtract from one account and add to another. If the second statement fails, the first must not stay.

```sql
BEGIN;

UPDATE accounts SET balance = balance - 100 WHERE id = 1;
UPDATE accounts SET balance = balance + 100 WHERE id = 2;

COMMIT;
```

`BEGIN` starts the transaction. `COMMIT` makes both changes permanent. If the second `UPDATE` fails,
`ROLLBACK` undoes both:

```sql
BEGIN;

UPDATE accounts SET balance = balance - 100 WHERE id = 1;

ROLLBACK;
```

After the rollback, the balance is unchanged. Without a transaction, the first update would already
be committed.

A transaction has four properties, known as ACID:

| Property | Plain meaning |
|---|---|
| **Atomicity** | All statements in the transaction happen, or none do. |
| **Consistency** | Constraints hold before and after the transaction. |
| **Isolation** | Concurrent transactions do not see each other's half-finished work. |
| **Durability** | A committed change survives a crash. |

### Isolation levels

Isolation decides how much one transaction can see of another. PostgreSQL supports the standard
levels, but implements three distinct behaviours: `READ UNCOMMITTED` behaves like `READ COMMITTED`,
and `READ COMMITTED` is the default.

| Level | Dirty read | Nonrepeatable read | Phantom read | Serialization anomaly |
|---|---|---|---|---|
| `READ UNCOMMITTED` | Not possible in PostgreSQL | Possible | Possible | Possible |
| `READ COMMITTED` (default) | Not possible | Possible | Possible | Possible |
| `REPEATABLE READ` | Not possible | Not possible | Not possible in PostgreSQL | Possible |
| `SERIALIZABLE` | Not possible | Not possible | Not possible | Not possible |

The table answers one question: which surprises are still possible at each level. A dirty read sees
uncommitted data. A nonrepeatable read sees a row change between two reads in the same transaction.
A phantom read sees new rows appear. A serialization anomaly means the committed result could not
have happened if the transactions ran one at a time.

Set the level for one transaction:

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;

SELECT count(*) FROM reports WHERE status = 'published';

COMMIT;
```

At `REPEATABLE READ`, both reads in the transaction see the same snapshot. At `SERIALIZABLE`, the
database also detects combinations that would break a serial order and aborts one transaction with
`could not serialize access due to read/write dependencies among transactions`. The application must
retry that transaction. [Chapter 23](advanced-database-engineering.md) covers retry loops and the details behind each level.

Most API transactions run at the default `READ COMMITTED`. Use a stronger level when a business rule
depends on several rows staying consistent, and be ready to retry.

### Lost updates and row locks

Two requests can read the same row and both write a value based on the old one. The last write wins,
and one update disappears. A row lock makes the second transaction wait:

```sql
BEGIN;

SELECT id, status
FROM reports
WHERE id = 1
FOR UPDATE;

UPDATE reports SET status = 'archived' WHERE id = 1;

COMMIT;
```

`FOR UPDATE` locks the selected rows until the transaction ends. A second transaction that runs the
same `SELECT ... FOR UPDATE` waits, then reads the committed value. This is the basis of safe
"read, decide, write" flows, such as decrementing stock or claiming a job.

Keep the locked section short. A transaction that holds a lock while calling an external API can
block every other request that needs the same row. [Chapter 23](advanced-database-engineering.md) covers `SKIP LOCKED`, advisory locks
and deadlock handling.

### Transactions in application code

The database transaction must cover every statement that belongs together, on the same connection.
A pool gives different connections to different requests, so a transaction cannot span two pooled
connections by accident. ORMs provide helpers such as `prisma.$transaction()` and TypeORM's
`QueryRunner` or `transaction()` method. [Chapter 21](prisma.md) and [Chapter 22](typeorm.md) show them.

Do not open a transaction and then perform a slow network call inside it. Do not hide a commit in a
helper that callers do not expect. Make the boundary visible at the service method that owns the
business operation.

## Migrations

A migration is a versioned SQL script that changes the schema. It exists so every environment, from
a laptop to production, can reach the same structure in the same order.

A plain SQL migration has an up step and a down step:

```sql title="migrations/0002_add_report_slug.sql"
-- up
ALTER TABLE reports ADD COLUMN slug text;

UPDATE reports
SET slug = lower(regexp_replace(title, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || id;

ALTER TABLE reports ALTER COLUMN slug SET NOT NULL;
CREATE UNIQUE INDEX reports_slug_key ON reports (slug);

-- down
DROP INDEX reports_slug_key;
ALTER TABLE reports DROP COLUMN slug;
```

The up step adds a nullable column, fills it, then makes it required. The order matters: adding a
`NOT NULL` column without a default to a table that already has rows fails, because existing rows
would have no value.

The down step reverses the change. Some teams keep down steps, some do not. A down step that loses
data, such as dropping a column, is not a real backup. Test restores separately.

### Change a live schema in steps

Adding a column is easy. Renaming or removing one is dangerous, because old and new application
versions run at the same time during a deploy. Use expand and contract:

1. **Expand:** add the new column, keep the old one, and deploy code that writes both.
2. **Backfill:** copy existing values in batches.
3. **Switch reads:** deploy code that reads the new column.
4. **Contract:** stop writing the old column, then drop it in a later migration.

This avoids a deploy window where old code writes a column that no longer exists. It also keeps
rollbacks possible.

### Who runs migrations

Migrations run as the schema owner, not as the application user. The application user should not be
able to drop tables. A separate migration step in the deployment pipeline applies them before the new
application version starts.

Never let an ORM create or alter tables automatically in production. Prisma's `migrate dev` and
TypeORM's `synchronize: true` are development tools. [Chapter 21](prisma.md) and [Chapter 22](typeorm.md) cover their migration
workflows.

## Access control and safety

A database is a network service with powerful features. Treat it like one.

### Use a separate application role

Create the schema as an owner role, then create a role for the application with only the permissions
it needs:

```sql
CREATE ROLE book_app LOGIN PASSWORD 'replace_with_a_long_random_value';

GRANT CONNECT ON DATABASE book TO book_app;
GRANT USAGE ON SCHEMA public TO book_app;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON ALL TABLES IN SCHEMA public TO book_app;
GRANT USAGE, SELECT
  ON ALL SEQUENCES IN SCHEMA public TO book_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO book_app;
```

`CONNECT` allows a connection to the database. `USAGE` on the schema allows looking up objects in
it. The table grants allow data changes but not `DROP TABLE` or `ALTER TABLE`. Sequence grants are
needed for identity columns, because inserting a row calls the sequence.

`ALTER DEFAULT PRIVILEGES` applies the same grants to tables created later by the same owner. Without
it, a new table would be readable only by its owner, and the application would fail after a
migration.

Do not connect the application as the `postgres` superuser. A bug or an injection then has the power
to read every database and change the server configuration.

### Avoid SQL injection with parameters

SQL injection happens when user input is concatenated into a query and becomes SQL syntax:

```ts title="src/reports/reports.repository.ts (fragment)"
// Never do this.
const sql = `SELECT id, title FROM reports WHERE title = '${title}'`;
await client.query(sql);
```

If `title` is `' OR true --`, the query returns every report. If it contains a `DROP` statement, the
damage can be worse.

Parameters keep values separate from syntax:

```ts title="src/reports/reports.repository.ts (fragment)"
const sql = 'SELECT id, title FROM reports WHERE title = $1';
const result = await client.query(sql, [title]);
```

The placeholder `$1` is a value, never parsed as SQL. Use parameters for every value, including ids,
dates and limits. You cannot parameterize a table name or a column name; choose those from a fixed
allowlist in code, never from a request string.

An ORM with a query builder uses parameters for you. Raw SQL escape hatches do not, so the same rule
applies there.

### Do not expose the database port

The compose file publishes `127.0.0.1:5432:5432`, not `5432:5432`. A public database port invites
brute-force attempts and exploitation of unpatched servers. In production:

- Keep the database on a private network.
- Allow connections only from the application hosts.
- Require TLS if traffic crosses an untrusted network.
- Keep the server patched.
- Store credentials in a secret manager or environment configuration, never in Git. [Chapter 28](../infrastructure/configuration.md) covers
  configuration, and [Chapter 27](../security/application-security.md) covers application security.

### Back up and test the restore

`pg_dump` writes a logical backup:

```bash
pg_dump --format=custom --file=book.dump book
```

Restore it into a separate database to prove the backup is usable:

```bash
createdb book_restore
pg_restore --dbname=book_restore book.dump
```

A backup that has never been restored is a hope, not a backup. [Chapter 50](../advanced/production-deployment.md) covers backup schedules,
retention and disaster recovery.

## Performance basics

Performance work starts with measurement. These habits prevent the most common problems.

### Select only the columns you need

`SELECT *` reads and transfers every column, including large text or JSON. Name the columns:

```sql
SELECT id, title, status FROM reports WHERE id = 1;
```

This is faster, uses less memory and keeps the API contract stable when a column is added.

### Paginate with a key, not a large offset

Offset pagination is simple:

```sql
SELECT id, title
FROM reports
ORDER BY created_at DESC, id DESC
LIMIT 20 OFFSET 2000;
```

The database still walks the first 2000 rows before returning the page. Deep offsets get slower as
the table grows, and rows can shift between pages when new data arrives.

Keyset pagination continues from the last row of the previous page:

```sql
SELECT id, title, created_at
FROM reports
WHERE (created_at, id) < ('2026-12-01T10:00:00Z', 42)
ORDER BY created_at DESC, id DESC
LIMIT 20;
```

The row comparison uses the same order as the index and starts exactly after the last seen row. It
stays fast at any depth. The cost is that clients cannot jump to page 50; they move forward. Chapter
13 covers the API design for both styles.

### Watch for N+1 queries

An N+1 pattern loads a list with one query, then loads a relation for each item:

```text
SELECT * FROM reports LIMIT 20;              -- 1 query
SELECT * FROM users WHERE id = 1;            -- 20 more queries
SELECT * FROM users WHERE id = 2;
...
```

Twenty-one round trips take far longer than one join. The fix is to join or batch:

```sql
SELECT r.id, r.title, u.display_name
FROM reports r
JOIN users u ON u.id = r.user_id
ORDER BY r.created_at DESC
LIMIT 20;
```

ORMs can hide N+1 behind lazy relations. [Chapter 21](prisma.md) and [Chapter 22](typeorm.md) show eager loading and relation
queries; [Chapter 23](advanced-database-engineering.md) teaches how to detect the pattern in logs and query plans.

### Use a connection pool

Opening a database connection costs a network handshake and authentication. A pool keeps a small set
of open connections and lends one to each request. The pool size must respect the server's
`max_connections`:

```text
total connections = application instances * pool size per instance
```

Ten instances with a pool of twenty need two hundred connections. If the server allows one hundred,
some requests wait or fail. Keep the pool modest and measure. A pooler such as PgBouncer can sit
between the application and PostgreSQL, which [Chapter 23](advanced-database-engineering.md) and [Chapter 50](../advanced/production-deployment.md) cover.

## Testing database code

Database tests need a real database. Mocking SQL proves that a mock was called, not that the query is
correct, that constraints hold or that a transaction rolls back.

Use a separate test database, created from the same migrations as development:

```bash
createdb book_test
psql -d book_test -f schema.sql
```

Run the migrations, not a hand-edited copy of the schema, so a missing migration fails the test
suite. Seed only the data each test needs.

A common pattern wraps each test in a transaction and rolls it back:

```ts title="test/database.ts (fragment)"
beforeEach(async () => {
  await client.query('BEGIN');
});

afterEach(async () => {
  await client.query('ROLLBACK');
});
```

This is fast and isolates tests. It fails when the code under test opens its own transaction or uses
a different connection, because the outer rollback cannot undo work committed elsewhere. In that
case, truncate the tables between tests or give each test its own schema or database.

Test the rules that matter:

- A duplicate email is rejected.
- A report with a missing user is rejected.
- Publishing without `published_at` is rejected.
- Deleting a user cascades to reports only if that is the intended policy.
- A failed transaction leaves no partial rows.

[Testing Basics](../testing/testing-fundamentals.md) covers Testcontainers, which starts a disposable PostgreSQL
container for the test run, and [Jest Testing](../testing/jest-nestjs.md) covers Jest integration and fixtures.

## How this connects to NestJS

NestJS does not include a database driver. The official documentation describes Nest as
database-agnostic: you can use any SQL or NoSQL database, and at the most basic level you load the
Node.js driver and expose the client through a provider. Most applications use an ORM or query
builder above that driver.

That gives three layers:

| Layer | What it does | Where it is taught |
|---|---|---|
| Driver | Speaks the database protocol, such as `pg` for PostgreSQL | This chapter, conceptually |
| Query builder or ORM | Maps tables to types and builds queries | [Chapter 21](prisma.md), Prisma; [Chapter 22](typeorm.md), TypeORM |
| NestJS provider | Shares the client or repository through dependency injection | [Chapter 21](prisma.md) and [Chapter 22](typeorm.md) |

A minimal driver connection looks like this:

```bash
npm install pg
npm install --save-dev @types/pg
```

```ts title="src/database/database.module.ts (fragment)"
import { Module } from '@nestjs/common';
import { Pool } from 'pg';

@Module({
  providers: [
    {
      provide: 'DATABASE_POOL',
      useFactory: () =>
        new Pool({ connectionString: process.env.DATABASE_URL }),
    },
  ],
  exports: ['DATABASE_POOL'],
})
export class DatabaseModule {}
```

`Pool` keeps reusable connections. The provider exposes it under a token, and other providers inject
that token. The fragment assumes `DATABASE_URL` is validated at startup, which [Chapter 28](../infrastructure/configuration.md) covers.

This is enough to understand what an ORM replaces. In practice, use the integration chapters:

- **Prisma** generates a typed client from a schema file and owns migrations.
- **TypeORM** maps decorated classes to tables and offers repositories and a query builder.

Both still send SQL to the same PostgreSQL server, and both are bound by the constraints, indexes and
transaction rules in this chapter. A migration problem, a slow query or a constraint violation looks
the same through either tool.

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Storing data only in application memory | A restart loses everything. | Use a database and back it up. |
| Using `double precision` for money | Rounding errors appear in totals and invoices. | Use `numeric(p, s)`. |
| Comparing with `= NULL` | The query returns no rows. | Use `IS NULL` or `IS NOT NULL`. |
| Assuming `count(column)` counts every row | Nullable columns give smaller numbers. | Use `count(*)` to count rows. |
| Storing a list of ids in one text column | Joins, constraints and indexes become impossible. | Use a join table. |
| Omitting `WHERE` in a manual `UPDATE` | Every row changes. | Select the rows first, then update in a transaction. |
| Relying on row order without `ORDER BY` | Pages and tests become unstable. | Add an explicit order. |
| Adding an index for every column | Writes slow down and disk grows. | Index the queries you run. |
| Running `EXPLAIN ANALYZE` on a delete | The delete really happens. | Wrap it in a transaction and roll back. |
| Holding a transaction open during an HTTP call | Locks block other requests. | Keep transactions short. |
| Changing production schema by hand | Environments drift and rollbacks fail. | Use versioned migrations. |
| Connecting as the superuser | A bug can drop or read anything. | Create a least-privilege application role. |
| Building SQL with string concatenation | SQL injection. | Use parameters. |
| Publishing port `5432` to the world | Automated attacks find the database. | Bind to localhost or a private network. |
| Running ORM schema sync in production | Tables change without review. | Run reviewed migrations. |
| Adding a deep `OFFSET` to every list endpoint | Pages get slower as the table grows. | Use keyset pagination. |
| Ignoring N+1 queries in a list endpoint | Dozens of round trips per request. | Join or batch the related rows. |

## Practice

!!! example "Exercise 20.1: Build and inspect the schema"

    Run `schema.sql` in a fresh database. Use `\d reports` and `\d report_tags` to list the keys,
    checks and indexes. Explain why `report_tags` has no identity column.

!!! example "Exercise 20.2: Break a constraint on purpose"

    Try to insert a report with `status = 'publised'`, then one with `status = 'published'` and no
    `published_at`, then a report for a `user_id` that does not exist. Record the exact error for
    each. Which layer caught the mistake?

!!! example "Exercise 20.3: Join and aggregate"

    List every user with the number of published reports. Include users who have none. Then change
    the query to return only users with at least two published reports. Which clause changed?

!!! example "Exercise 20.4: Prove an index is used"

    Insert at least 10,000 reports, run `ANALYZE reports`, and compare `EXPLAIN ANALYZE` for a query
    filtered by `user_id` with the same query after `DROP INDEX reports_user_created_idx`. Recreate
    the index and compare again. Keep the query plan output in your notes.

!!! example "Exercise 20.5: Roll back a transaction"

    Start a transaction, update a report, read it back, then roll back. Read it again. Explain why
    the second read sees the old value. Then repeat with `COMMIT` and explain the difference.

!!! example "Exercise 20.6: Write a migration"

    Add a nullable `summary` column to `reports`, backfill it from the first 80 characters of `body`,
    then make it `NOT NULL`. Write the down step. Explain why the column must be added as nullable
    first.

## Summary

- A database stores data durably, coordinates concurrent writers and enforces rules.
- PostgreSQL organizes data in databases, schemas, tables, rows and columns.
- Choose exact types: `numeric` for money, `timestamptz` for events, `text` with checks for strings.
- `NULL` is unknown. Compare with `IS NULL`, and remember that aggregates ignore it.
- Primary keys identify rows, foreign keys protect references and checks protect business rules.
- One-to-many puts the key on the many side; many-to-many uses a join table.
- Normalize to store each fact once, then denormalize deliberately when measurement justifies it.
- SQL reads with `SELECT`, changes with `INSERT`, `UPDATE` and `DELETE`, and combines with joins.
- Indexes speed reads and cost writes. Design them for real queries and verify with `EXPLAIN`.
- Transactions make changes atomic; isolation levels decide what concurrent transactions can see.
- Row locks such as `SELECT ... FOR UPDATE` prevent lost updates.
- Migrations change the schema in reviewed steps; expand and contract keeps deploys safe.
- Use a least-privilege role, parameterized queries and a private network.
- Paginate with keys, batch related rows and size the connection pool.
- Test against a real database, using the same migrations as production.
- NestJS is database-agnostic; Prisma and TypeORM sit above the driver.

## Related chapters

- Previous: [Swagger and OpenAPI](../nestjs/swagger.md)
- Next: [Prisma](prisma.md)
- Request lifecycle and providers: [Request Lifecycle](../nestjs/lifecycle.md)
- Dependency injection: [Providers and DI](../nestjs/providers.md)
- Pagination and API design: [Requests and Responses](../nestjs/requests-responses.md)
- DTO validation: [Validation](../nestjs/validation.md)
- Docker: [Chapter 33](../infrastructure/docker.md)
- Advanced queries, locks and pooling: [Advanced Databases](advanced-database-engineering.md)
- Testing: [Chapter 41](../testing/jest-nestjs.md)
- Configuration and secrets: [Chapter 28](../infrastructure/configuration.md)
- Production, backups and TLS: [Chapter 50](../advanced/production-deployment.md)
