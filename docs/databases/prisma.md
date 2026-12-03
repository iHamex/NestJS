# Prisma

Every hand-written query was a string, every result was a plain row, and the
TypeScript compiler knew nothing about either. A column rename in the database became a runtime
error in a service that still used the old name.

Prisma is an object-relational mapper, or ORM. It reads a schema file, generates a typed client, and
lets a NestJS service call methods such as `prisma.report.findMany()` instead of writing SQL strings.
The compiler checks the field names and the shape of the result. Prisma also owns migrations, so the
schema file, the migration history and the generated client stay in step.

This chapter uses the same users, reports, tags and report_tags tables from [Chapter 20](database-fundamentals.md). You will see
the same rules enforced through a different tool. The SQL ideas do not disappear; Prisma writes SQL
for you, and you still need to understand indexes, transactions and constraints to use it well.

The book targets Prisma 6. Prisma 7 and later changed the client setup, the generated client location
and the transaction API. If you install a newer major version, read the official upgrade guide before
following the code here, and keep the concepts.

## What you will learn

- What problem an ORM solves, and what it does not solve
- The three parts of Prisma: schema, client and migrations
- How to install Prisma in a NestJS project and connect it to PostgreSQL 16
- How to describe models, field types, attributes and table names in `schema.prisma`
- How to model one-to-many, one-to-one and many-to-many relations
- How referential actions decide what happens when a parent row is deleted
- How `migrate dev` and `migrate deploy` differ, and why production never uses `migrate dev`
- How to create, read, filter, update and delete rows through Prisma Client
- How `select` and `include` control the shape and the size of a result
- How to paginate with `skip` and `take`, and with a cursor
- How nested writes, sequential transactions and interactive transactions work
- How to run raw SQL safely, and when to avoid it
- How to recognise and map common Prisma errors
- How to expose Prisma through a NestJS provider and module
- How to seed a development database
- How to keep secrets out of responses and keep queries fast
- How to test a service that depends on Prisma

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **ORM** | A library that maps database tables to classes or types and queries to method calls. |
| **Prisma schema** | The file that declares the database connection, the models and the generator. |
| **Model** | A Prisma description of one table, such as `User` or `Report`. |
| **Field** | One column on a model, with a type and optional attributes. |
| **Attribute** | A marker such as `@id`, `@unique` or `@default` that adds a rule to a field or model. |
| **Prisma Client** | The generated, typed library your application imports to query the database. |
| **Prisma Migrate** | The tool that turns schema changes into SQL migration files and applies them. |
| **Migration** | A versioned SQL file that changes the database schema. |
| **Shadow database** | A temporary database Prisma uses to detect drift while generating a migration. |
| **Drift** | A difference between the migration history and the real database schema. |
| **Introspection** | Reading an existing database and writing a Prisma schema from it. |
| **Relation** | A link between two models, backed by a foreign key or a join table. |
| **Referential action** | What the database does to child rows when a parent row is deleted or updated. |
| **Nested write** | A create or update that also writes related rows in the same statement. |
| **Interactive transaction** | A transaction where your own code decides which queries run. |
| **Raw query** | SQL written by hand and sent through Prisma. |
| **Seed** | A script that fills a development database with known data. |
| **Singleton** | One shared instance of a provider, which is the NestJS default. |

Each term is explained again where the chapter uses it. The table is only a map.

## Feature map

Prisma touches the database, the application and the deploy pipeline. This table states what belongs
in this chapter and what belongs to a later one.

| Area | What this chapter covers | Where the deeper work lives |
|---|---|---|
| Installation | CLI, client, `prisma init`, `DATABASE_URL` | [Chapter 28](../infrastructure/configuration.md), configuration and secrets |
| Schema | Models, fields, native types, attributes, table mapping | [Chapter 20](database-fundamentals.md), column types and constraints |
| Relations | One-to-many, one-to-one, many-to-many, referential actions | [Chapter 20](database-fundamentals.md), keys and join tables |
| Migrations | `migrate dev`, `migrate deploy`, reset, drift, custom SQL | [Chapter 23](advanced-database-engineering.md), zero-downtime changes |
| Queries | CRUD, filters, selection, pagination, aggregates | [Chapter 23](advanced-database-engineering.md), query plans and N+1 |
| Transactions | Nested writes, batch, interactive, isolation, retries | [Chapter 23](advanced-database-engineering.md), deadlocks and locking |
| Raw SQL | `$queryRaw`, `$executeRaw`, unsafe variants | [Chapter 23](advanced-database-engineering.md), advanced SQL |
| Errors | Unique, missing record, foreign key, write conflict | [Chapter 14](../nestjs/error-handling.md), exception filters |
| NestJS | `PrismaService`, module, injection, shutdown | [Chapter 10](../nestjs/providers.md), providers |
| Testing | Mocking the client, test database, migrations | [Chapter 41](../testing/jest-nestjs.md), Jest and NestJS testing |
| Seeding | Repeatable development data | [Chapter 41](../testing/jest-nestjs.md), test fixtures |
| Operations | Logging, pool size, serverless caveats | [Chapter 23](advanced-database-engineering.md), pooling; [Chapter 50](../advanced/production-deployment.md), production |

The chapter follows the order of a real project: install, describe, migrate, query, transact, connect
to NestJS, then harden.

## What Prisma is

Prisma is not a database. It is a toolkit that sits between your TypeScript code and PostgreSQL. It
has three parts, and confusing them causes most beginner problems.

| Part | What it is | When you touch it |
|---|---|---|
| Prisma schema | A declarative file, usually `prisma/schema.prisma` | When a table or relation changes |
| Prisma Client | Generated TypeScript code with one property per model | Every time a service reads or writes |
| Prisma Migrate | A CLI that diffs the schema against migrations and writes SQL | When you change the schema |

The flow is always the same:

1. You edit `schema.prisma`.
2. You run `prisma migrate dev`, which writes a SQL migration and applies it.
3. Prisma regenerates the client so the types match the new tables.
4. Your service calls the client.
5. In production, `prisma migrate deploy` applies the same migration files.

The schema is the source of truth for the application. The database is the source of truth for the
data. Migrations are the bridge, and they are reviewed like code.

### What an ORM does not do

An ORM does not remove the need to understand the database:

- It does not choose good indexes for you.
- It does not make a bad query fast.
- It does not make a transaction short.
- It does not decide your isolation level for you.
- It does not replace a backup plan.

Prisma makes the common path typed and safe. The rules from [Chapter 20](database-fundamentals.md) still decide whether the
application behaves well under load.

## Install and initialize

These commands assume a NestJS project from Chapter 6, Node.js 24 and a PostgreSQL 16 server from
[Chapter 20](database-fundamentals.md). Use a separate practice database so you do not overwrite the SQL schema:

```bash
createdb book_prisma
```

If you use the Docker container from [Chapter 20](database-fundamentals.md), run the command inside it:

```bash
docker compose exec db createdb -U book book_prisma
```

### Add the dependencies

```bash
npm install @prisma/client
npm install --save-dev prisma
```

`prisma` is the command line tool. `@prisma/client` is the runtime library your application imports.
The generated client lives inside `node_modules` by default, which is why `@prisma/client` must be a
runtime dependency and `prisma` can stay a development dependency.

### Create the schema

```bash
npx prisma init --datasource-provider postgresql
```

This creates two things:

- `prisma/schema.prisma`, with a `datasource` and a `generator` block.
- A `.env` file with a placeholder `DATABASE_URL`.

Set the URL to the new database:

```bash title=".env"
DATABASE_URL="postgresql://book:book@localhost:5432/book_prisma?schema=public"
```

The format is `postgresql://USER:PASSWORD@HOST:PORT/DATABASE?schema=SCHEMA`. The `schema` parameter
selects the PostgreSQL schema, which is `public` by default. It is not the Prisma schema file.

!!! warning "Keep `.env` out of version control"

    `.env` contains a password. Confirm that `.gitignore` lists it before the first commit. Commit a
    `.env.example` with placeholder values instead. [Chapter 28](../infrastructure/configuration.md) covers configuration properly.

### Check the generated files

```
prisma/
  schema.prisma
.env
```

Add `prisma/migrations/` to version control once migrations exist. Migration files are part of the
application history, not disposable build output.

## The schema file

A new schema looks like this:

```prisma title="prisma/schema.prisma"
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
```

The `generator` block says which client to generate. The `datasource` block says which database to
talk to and where the URL comes from. `env("DATABASE_URL")` reads the variable at runtime; the
password never appears in the file.

### Models and field types

A model becomes a table. A field becomes a column. Prisma has a small set of scalar types, and each
one maps to one or more PostgreSQL types:

| Prisma type | PostgreSQL type by default | Use it for |
|---|---|---|
| `String` | `text` | Names, emails, bodies, short codes |
| `Int` | `integer` | Counts and small identifiers |
| `BigInt` | `bigint` | Values beyond 32-bit range; returned as JavaScript `BigInt` |
| `Float` | `double precision` | Measurements where rounding is acceptable |
| `Decimal` | `numeric` | Money and exact decimal values |
| `Boolean` | `boolean` | True or false flags |
| `DateTime` | `timestamp(3)` | Dates and times |
| `Json` | `jsonb` | Flexible documents |
| `Bytes` | `bytea` | Binary data |
| `Enum` | A PostgreSQL enum type | A fixed set of values |

You can override the native type with an attribute such as `@db.VarChar(200)` or
`@db.Timestamptz(3)`. Use this when the database must match an existing schema or a length rule.

!!! warning "`DateTime` is not automatically time zone aware"

    The default `DateTime` maps to `timestamp(3)`, which stores a wall-clock time without a zone.
    [Chapter 20](database-fundamentals.md) recommended `timestamptz` for events. Use `@db.Timestamptz(3)` on fields such as
    `createdAt` and `publishedAt` so PostgreSQL stores UTC and converts on read.

### The practice schema

Replace the contents of `schema.prisma` with this version. It mirrors [Chapter 20](database-fundamentals.md), with one deliberate
change: `status` is a Prisma enum instead of `text` plus a check constraint.

```prisma title="prisma/schema.prisma"
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum ReportStatus {
  DRAFT
  PUBLISHED
  ARCHIVED

  @@map("report_status")
}

model User {
  id        Int      @id @default(autoincrement())
  email     String   @unique
  name      String   @db.VarChar(120)
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz(3)
  reports   Report[]

  @@map("users")
}

model Report {
  id          Int          @id @default(autoincrement())
  title       String       @db.VarChar(200)
  body        String
  status      ReportStatus @default(DRAFT)
  publishedAt DateTime?    @map("published_at") @db.Timestamptz(3)
  createdAt   DateTime     @default(now()) @map("created_at") @db.Timestamptz(3)
  authorId    Int          @map("user_id")
  author      User         @relation(fields: [authorId], references: [id], onDelete: Restrict)
  tags        TagsOnReport[]

  @@index([authorId, createdAt])
  @@map("reports")
}

model Tag {
  id      Int            @id @default(autoincrement())
  name    String         @unique @db.VarChar(50)
  reports TagsOnReport[]

  @@map("tags")
}

model TagsOnReport {
  reportId Int    @map("report_id")
  tagId    Int    @map("tag_id")
  report   Report @relation(fields: [reportId], references: [id], onDelete: Cascade)
  tag      Tag    @relation(fields: [tagId], references: [id], onDelete: Cascade)

  @@id([reportId, tagId])
  @@map("report_tags")
}
```

Read it slowly. Each line is a decision:

- `@id` marks the primary key. `@default(autoincrement())` lets PostgreSQL generate it.
- `@unique` creates a unique constraint, so two users cannot share an email.
- `@default(now())` sets the value when a row is inserted without one.
- `@updatedAt` would update a timestamp on every write. This schema does not use it, because reports
  need a separate published date.
- `?` marks a nullable field. `publishedAt DateTime?` becomes a nullable column.
- `@map("created_at")` renames the column in the database without renaming the TypeScript property.
- `@@map("users")` renames the table. Model names stay singular and PascalCase; tables stay plural
  and snake_case, matching [Chapter 20](database-fundamentals.md).
- `@@index([authorId, createdAt])` creates a composite index in the same column order as the list
  query the application will run.
- `@@id([reportId, tagId])` makes the pair the primary key of the join table, so a report cannot be
  tagged twice with the same tag.

!!! note "Enum versus check constraint"

    [Chapter 20](database-fundamentals.md) used `status text NOT NULL CHECK (status IN (...))`. The Prisma version declares an
    enum, which creates a PostgreSQL enum type named `report_status`. Both reject unknown values.
    Pick one style for a project. Do not let half the schema use text checks and half use enums.

### Validate and format

```bash
npx prisma validate
npx prisma format
```

`validate` checks the schema file without touching the database. `format` aligns the fields and sorts
the attributes. Run both before every migration. A schema error caught here is cheaper than a failed
deploy.

## Relations

A relation connects two models. Prisma needs both sides for most relations: the side that stores the
foreign key, and the side that lists the children.

### One-to-many

`User` has `reports Report[]`. `Report` has `author User` and `authorId Int`. Prisma calls the list
side the back relation and the scalar side the foreign key holder.

```prisma
model User {
  id      Int      @id @default(autoincrement())
  reports Report[]
}

model Report {
  id       Int    @id @default(autoincrement())
  authorId Int    @map("user_id")
  author   User   @relation(fields: [authorId], references: [id])
}
```

`fields` names the column on this model. `references` names the column on the other model. The
database still enforces the foreign key; Prisma only describes it.

### One-to-one

A one-to-one relation needs a unique foreign key, so each parent can have at most one child:

```prisma
model User {
  id      Int      @id @default(autoincrement())
  profile Profile?
}

model Profile {
  id     Int    @id @default(autoincrement())
  bio    String @db.Text
  userId Int    @unique @map("user_id")
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
}
```

`@unique` on `userId` is what makes it one-to-one. Without it, the relation is one-to-many. The `?`
on `profile` allows a user with no profile.

### Many-to-many with an explicit join model

The practice schema uses an explicit join model, `TagsOnReport`. That is the right choice when the
join table may later need its own columns, such as `added_at` or `added_by`. The relation is really
two one-to-many relations, and the join table sits between them.

A nested write can create the report and connect a tag in one call:

```ts
const report = await prisma.report.create({
  data: {
    title: 'Monthly report',
    body: 'Revenue grew in every region.',
    authorId: 1,
    tags: {
      create: [
        { tag: { connectOrCreate: { where: { name: 'finance' }, create: { name: 'finance' } } } },
      ],
    },
  },
  include: { tags: { include: { tag: true } } },
});
```

The nested `create` writes the join row, not the `Tag` itself. `connectOrCreate` finds the tag by its
unique name or creates it. Prisma runs the whole nested write in one transaction.

### Many-to-many without a join model

If the join table needs no extra columns, Prisma can manage it:

```prisma
model Report {
  id   Int   @id @default(autoincrement())
  tags Tag[]
}

model Tag {
  id      Int      @id @default(autoincrement())
  name    String   @unique
  reports Report[]
}
```

Prisma creates a hidden table named `_ReportToTag` with two columns, `A` and `B`, and a unique index
on the pair. You never query that table directly. [Chapter 20](database-fundamentals.md) taught the explicit join table because
it is easier to inspect and extend. Use the implicit form when the relation is simple and you do not
need to query the join rows.

### Referential actions

The `onDelete` and `onUpdate` options decide what PostgreSQL does when the referenced row changes:

| Action | Meaning |
|---|---|
| `Restrict` | Reject the delete or update if child rows exist. |
| `NoAction` | Similar to `Restrict`, but the check may be deferred. |
| `Cascade` | Delete or update the child rows too. |
| `SetNull` | Set the child foreign key to `NULL`; the column must be nullable. |
| `SetDefault` | Set the child foreign key to its default value. |

The practice schema uses `Restrict` for reports and `Cascade` for the join table. That matches the
business rule: a user with reports cannot be deleted by accident, but deleting a report should remove
its tag links.

!!! warning "Cascade is a data deletion tool"

    A cascade on a large parent table can delete thousands of rows in one statement and hold locks
    while it runs. Use it where the child rows have no meaning without the parent, such as join
    rows. Do not use it to avoid thinking about deletion order.

## Migrations

A migration is a SQL file with a timestamp and a name. Prisma compares the schema file with the
migration history, generates the SQL, and records the result in the `_prisma_migrations` table.

### The first migration

```bash
npx prisma migrate dev --name init
```

`migrate dev` does five things:

1. Creates or uses a shadow database.
2. Replays the migration history there to detect drift.
3. Generates a new migration from the schema difference.
4. Applies pending migrations to your development database.
5. Regenerates Prisma Client.

The result is a folder such as `prisma/migrations/20261201120000_init/migration.sql`. Open it. You
should see `CREATE TYPE "report_status"`, `CREATE TABLE "users"`, the foreign keys and the indexes.
Read every generated migration before committing it. Prisma is good at SQL, not at your intent.

### What the migration folder contains

```
prisma/
  migrations/
    20261201120000_init/
      migration.sql
    migration_lock.toml
  schema.prisma
```

`migration_lock.toml` records the database provider so Prisma does not accidentally apply a
PostgreSQL migration to another database type. Commit it.

### Development and production commands

| Command | Environment | What it does |
|---|---|---|
| `prisma migrate dev` | Development only | Generates, applies and regenerates the client. |
| `prisma migrate deploy` | Production and CI | Applies pending migrations without generating or resetting. |
| `prisma migrate reset` | Development only | Drops the schema, reapplies every migration and runs the seed. |
| `prisma migrate status` | Any | Reports applied and pending migrations. |
| `prisma db push` | Prototyping only | Pushes the schema without a migration file. |

`migrate dev` is forbidden in production because it may reset the database to resolve drift. It also
needs a shadow database, which production credentials should not be allowed to create.

`migrate deploy` is deliberately conservative: it applies pending files, warns about migrations that
were modified after being applied, and does not detect drift. That is why the deploy pipeline must
run it before the new application version starts, and why nobody edits an applied migration.

### A typical deploy sequence

```bash
npx prisma migrate deploy
npm run build
node dist/main.js
```

In Docker or Kubernetes, run the migration as a separate step or an init container, not from every
application replica. Ten replicas starting at once would race for the same migration lock. Prisma
uses an advisory lock for ten seconds, but the safe pattern is one migration job.

### Reset a development database

```bash
npx prisma migrate reset
```

This drops the schema, reruns every migration and runs the seed script. It is useful when a
development database has drifted, and catastrophic in production. The command prompts for
confirmation; do not automate it against a shared database.

### Drift and the shadow database

Drift means the real database no longer matches the migration history. Common causes are a manual
`ALTER TABLE`, a migration edited after it ran, or a `db push` experiment. `migrate dev` detects drift
by replaying history in the shadow database and asks to reset.

The shadow database is a temporary database that Prisma creates and drops. The database user in
`DATABASE_URL` therefore needs permission to create databases in development. If it does not, set
`shadowDatabaseUrl` in the `datasource` block to a separate database the user can reset.

### Customize a migration

Some changes cannot be expressed in the Prisma schema, such as a partial index, a trigger or a data
backfill. Use `--create-only`:

```bash
npx prisma migrate dev --create-only --name add_published_index
```

Prisma writes the SQL but does not apply it. Edit the file, then apply it:

```bash
npx prisma migrate dev
```

A custom migration is still a normal migration. It must be reviewed, committed and applied by
`migrate deploy` in production.

### Add Prisma to an existing database

If the tables already exist, do not generate an initial migration that tries to create them. The
official workflow is baselining:

1. Run `npx prisma db pull` to write models from the existing database.
2. Create the initial migration folder and write the SQL for the current schema into it:

    ```bash
    mkdir -p prisma/migrations/0_init
    npx prisma migrate diff --from-empty \
      --to-schema-datamodel prisma/schema.prisma \
      --script > prisma/migrations/0_init/migration.sql
    ```

3. Mark that migration as already applied with
   `npx prisma migrate resolve --applied 0_init`.

From then on, new migrations apply normally. Baselining tells Prisma "this history is already in the
database" without dropping data.

## Prisma Client

The client is generated from the schema. Each model becomes a property: `prisma.user`, `prisma.report`,
`prisma.tag`, `prisma.tagsOnReport`. Each property has methods such as `create`, `findMany`,
`findUnique`, `update`, `delete`, `count`, `aggregate` and `groupBy`.

### Create

```ts
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const user = await prisma.user.create({
  data: {
    email: 'ada@example.com',
    name: 'Ada Lovelace',
  },
});

console.log(user.id);
```

`data` contains only the writable fields. `id`, `createdAt` and other generated values are filled by
the database and returned on the created object.

To insert many rows:

```ts
const result = await prisma.tag.createMany({
  data: [{ name: 'finance' }, { name: 'travel' }, { name: 'finance' }],
  skipDuplicates: true,
});

console.log(result.count);
```

`skipDuplicates` relies on a unique constraint. Without it, the duplicate `finance` row aborts the
whole statement.

### Read

```ts
const user = await prisma.user.findUnique({
  where: { email: 'ada@example.com' },
});

const report = await prisma.report.findUnique({
  where: { id: 42 },
  include: { author: true, tags: { include: { tag: true } } },
});
```

`findUnique` accepts only unique fields: the primary key or a field marked `@unique`. For any other
filter, use `findFirst`:

```ts
const latestDraft = await prisma.report.findFirst({
  where: { status: 'DRAFT' },
  orderBy: { createdAt: 'desc' },
});
```

Both return `null` when nothing matches. `findUniqueOrThrow` and `findFirstOrThrow` throw instead,
which is convenient when a missing row is an error.

### Filter

```ts
const reports = await prisma.report.findMany({
  where: {
    status: 'PUBLISHED',
    title: { contains: 'monthly', mode: 'insensitive' },
    publishedAt: { not: null, gte: new Date('2026-01-01') },
    author: { email: { endsWith: '@example.com' } },
    tags: { some: { tag: { name: 'finance' } } },
  },
  orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
});
```

The filter language is made of plain objects:

| Operator | Meaning |
|---|---|
| `equals`, `not` | Exact match or its negation. |
| `in`, `notIn` | Match any value in a list. |
| `lt`, `lte`, `gt`, `gte` | Numeric or date comparison. |
| `contains`, `startsWith`, `endsWith` | Text search. |
| `mode: 'insensitive'` | Case-insensitive text search on PostgreSQL. |
| `some`, `every`, `none` | Conditions on a to-many relation. |
| `is`, `isNot` | Conditions on a to-one relation. |
| `AND`, `OR`, `NOT` | Combine conditions. |

Combine conditions at the top level with `AND` implicitly. Use the explicit `OR` array when either
condition may match:

```ts
const matches = await prisma.report.findMany({
  where: {
    OR: [
      { title: { contains: 'urgent' } },
      { status: 'DRAFT', createdAt: { lt: new Date('2026-06-01') } },
    ],
  },
});
```

### Select and include

By default Prisma returns every scalar field of the model. That is convenient in a script and
dangerous in an API response, because a `User` row may contain a password hash.

`select` chooses fields:

```ts
const publicUser = await prisma.user.findUnique({
  where: { id: 1 },
  select: { id: true, name: true, createdAt: true },
});
```

`include` adds relations while keeping all scalar fields:

```ts
const report = await prisma.report.findUnique({
  where: { id: 42 },
  include: {
    author: { select: { id: true, name: true } },
    tags: { select: { tag: { select: { name: true } } } },
  },
});
```

You cannot use `select` and `include` at the same level in one query. Use `select` with nested
`select` when you need both a subset of fields and relations.

!!! tip "Select the fields the response needs"

    A list endpoint that returns every column of every row wastes bandwidth and memory. Select the
    fields the client uses. This is the [Chapter 20](database-fundamentals.md) rule about projection, expressed through Prisma.

### Update and delete

```ts
const updated = await prisma.report.update({
  where: { id: 42 },
  data: {
    status: 'PUBLISHED',
    publishedAt: new Date(),
  },
});

const removed = await prisma.report.delete({
  where: { id: 42 },
});
```

`update` and `delete` throw `P2025` when the row does not exist. Use `updateMany` and `deleteMany`
when zero matches is acceptable:

```ts
const archived = await prisma.report.updateMany({
  where: { status: 'DRAFT', createdAt: { lt: new Date('2025-01-01') } },
  data: { status: 'ARCHIVED' },
});

console.log(archived.count);
```

### Upsert

`upsert` updates a row if it exists and creates it otherwise:

```ts
const tag = await prisma.tag.upsert({
  where: { name: 'finance' },
  update: {},
  create: { name: 'finance' },
});
```

The `where` must use a unique field. An empty `update` makes it behave like "find or create".

### Aggregates and grouping

```ts
const totals = await prisma.report.aggregate({
  where: { status: 'PUBLISHED' },
  _count: { _all: true },
  _max: { publishedAt: true },
});

const byStatus = await prisma.report.groupBy({
  by: ['status'],
  _count: { _all: true },
  orderBy: { status: 'asc' },
});
```

`_count`, `_sum`, `_avg`, `_min` and `_max` are computed by the database. Grouping returns one object
per distinct value, not entities.

### Pagination

Offset pagination is simple:

```ts
const page = await prisma.report.findMany({
  where: { status: 'PUBLISHED' },
  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  skip: 40,
  take: 20,
});
```

[Chapter 20](database-fundamentals.md) explained why a deep offset gets slower: PostgreSQL still walks the skipped rows. For a
large table, use a cursor:

```ts
const page = await prisma.report.findMany({
  where: { status: 'PUBLISHED' },
  orderBy: { id: 'asc' },
  take: 20,
  skip: 1,
  cursor: { id: lastSeenId },
});
```

`cursor` marks the starting row, and `skip: 1` excludes that row from the page. The cursor field must
be unique and the order must be stable. When sorting by `createdAt`, include `id` as a tie-breaker and
use a compound cursor, or use the primary key when the order does not matter.

## Transactions

A transaction groups writes so they commit or roll back together. Prisma offers three forms, and the
choice depends on whether one write needs the result of another.

### Nested writes

A nested write creates or updates related rows in one statement:

```ts
const report = await prisma.report.create({
  data: {
    title: 'Launch notes',
    body: 'The release is live.',
    author: { connect: { email: 'ada@example.com' } },
    tags: {
      create: [{ tag: { connect: { name: 'product' } } }],
    },
  },
  include: { tags: true },
});
```

Prisma wraps the report, the join rows and any nested creates in a transaction. If the tag connection
fails, the report is not inserted.

### Sequential transactions

Pass an array of independent queries:

```ts
const [deletedReports, deletedUser] = await prisma.$transaction([
  prisma.report.deleteMany({ where: { authorId: 7 } }),
  prisma.user.delete({ where: { id: 7 } }),
]);
```

The queries run in order and commit together. This form cannot use the result of one query in the
next one, because all queries are built before the transaction starts. If the second write needs the
first insert's generated id, use an interactive transaction.

### Interactive transactions

Pass a callback and use its `tx` argument for every query:

```ts
const result = await prisma.$transaction(async (tx) => {
  const user = await tx.user.create({
    data: { email: 'grace@example.com', name: 'Grace Hopper' },
  });

  const report = await tx.report.create({
    data: {
      title: 'First report',
      body: 'Created inside a transaction.',
      authorId: user.id,
    },
  });

  return { userId: user.id, reportId: report.id };
});
```

The callback commits when it returns and rolls back when it throws. Every query must use `tx`. A query
on `prisma` inside the callback runs on a different connection, outside the transaction, and will not
roll back.

Never send an email or queue a job inside the callback. The database can roll back; the email cannot.
Return the data you need and perform side effects after the transaction commits.

### Isolation and conflicts

```ts
import { Prisma } from '@prisma/client';

await prisma.$transaction(
  async (tx) => {
    // read, decide, write
  },
  {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    maxWait: 5000,
    timeout: 10000,
  },
);
```

`maxWait` is the time spent waiting for a connection or transaction slot. `timeout` is the maximum
runtime of the callback. Both are in milliseconds; the defaults are 2 seconds and 5 seconds.

At `Serializable`, PostgreSQL may abort a transaction to preserve the illusion of serial execution.
Prisma reports this as error `P2034`, a write conflict or deadlock. The transaction did not commit.
Retry it:

```ts
async function withRetry<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const isConflict =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';

      if (!isConflict || attempt === attempts) {
        throw error;
      }

      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

await withRetry(() =>
  prisma.$transaction(
    async (tx) => {
      await tx.report.update({
        where: { id: 42 },
        data: { status: 'PUBLISHED', publishedAt: new Date() },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  ),
);
```

Retries must be safe to repeat. A transaction that sends an email twice is not idempotent. Keep side
effects outside the retried block.

### Keep transactions short

A transaction holds locks and a database connection. Do not call a slow HTTP service, wait for user
input or process a large file inside one. Prepare the data first, then open the transaction for the
writes that must be atomic. [Chapter 23](advanced-database-engineering.md) covers lock contention and deadlocks in depth.

## Raw SQL

Prisma can send SQL you write yourself. Use raw SQL for a query the client cannot express, a
database-specific feature, or a carefully measured performance case. Most application queries should
stay in the typed client.

### `$queryRaw` reads rows

```ts
type AuthorRow = { id: number; title: string; created_at: Date };

const rows = await prisma.$queryRaw<AuthorRow[]>`
  SELECT id, title, created_at
  FROM reports
  WHERE user_id = ${userId}
  ORDER BY created_at DESC
  LIMIT 5
`;
```

The tagged template is parameterized. `${userId}` becomes `$1`, not text pasted into the SQL, so SQL
injection is not possible through that value. The database sees the mapped column names (`user_id`,
`created_at`), not the Prisma field names.

### `$executeRaw` changes rows

```ts
const affected = await prisma.$executeRaw`
  UPDATE reports
  SET status = 'ARCHIVED'
  WHERE status = 'DRAFT' AND created_at < ${cutoff}
`;

console.log(affected);
```

`$executeRaw` returns the number of affected rows.

### Unsafe variants

`$queryRawUnsafe` and `$executeRawUnsafe` accept a string. They exist for dynamic SQL, such as a table
name chosen at runtime. They do not parameterize automatically:

```ts
const sortColumn = allowedColumns.has(input) ? input : 'created_at';

const rows = await prisma.$queryRawUnsafe(
  `SELECT id, title FROM reports ORDER BY ${sortColumn} DESC LIMIT 20`,
);
```

Only interpolate values that passed an allowlist. Never pass a request parameter into the string. For
values, keep using the tagged template.

!!! warning "Raw SQL bypasses the generated types"

    The generic on `$queryRaw<AuthorRow[]>` is a promise you make to the compiler. Prisma cannot check
    that the query returns those columns. Keep raw queries small, test them, and prefer the typed
    client where it can express the same query.

## Errors

Prisma throws typed errors. The ones a service meets most often are:

| Code | Meaning | Typical HTTP response |
|---|---|---|
| `P2002` | Unique constraint failed. | `409 Conflict` |
| `P2003` | Foreign key constraint failed. | `409 Conflict` |
| `P2025` | The record needed for an operation was not found. | `404 Not Found` |
| `P2034` | Write conflict or deadlock; retry the transaction. | `503 Service Unavailable` or retry |
| `P1001` | The database server cannot be reached. | `503 Service Unavailable` |

Check the code, not the message text. Messages change between versions and database providers.

```ts
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  findOne(id: number) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async create(email: string, name: string) {
    try {
      return await this.prisma.user.create({ data: { email, name } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('That email address is already registered.');
      }

      throw error;
    }
  }

  async remove(id: number) {
    try {
      await this.prisma.user.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('User not found.');
      }

      throw error;
    }
  }
}
```

A `P2003` on delete usually means the user still has reports and the relation uses `Restrict`. That
is a conflict, not a server bug. Return a clear message and let the client decide what to do.

[Chapter 14](../nestjs/error-handling.md) explains exception filters and how to turn these exceptions into a consistent response
body. Do not catch every error and return `500`; the client cannot fix a conflict it cannot see.

## NestJS integration

Prisma Client is an ordinary class. NestJS can create one instance, share it through a module and
inject it into services. The official recipe does exactly this.

### The service

```ts title="src/prisma/prisma.service.ts"
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
```

`extends PrismaClient` gives the service every model method. `onModuleInit` connects during bootstrap,
so a bad URL fails at startup instead of on the first request. `onModuleDestroy` closes the pool.

### The module

```ts title="src/prisma/prisma.module.ts"
import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
```

`@Global()` means every module can inject `PrismaService` without importing `PrismaModule` again.
That is convenient for a database every feature needs, and it hides a dependency. If you prefer
explicit imports, remove `@Global()` and import `PrismaModule` in each feature module.

Register it once in the root module:

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { ReportsModule } from './reports/reports.module';

@Module({
  imports: [PrismaModule, ReportsModule],
})
export class AppModule {}
```

### Use it in a service

```ts title="src/reports/reports.service.ts"
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  findPublished() {
    return this.prisma.report.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: { publishedAt: 'desc' },
      select: {
        id: true,
        title: true,
        publishedAt: true,
        author: { select: { name: true } },
      },
    });
  }
}
```

The service returns plain objects, not entities with lazy relations. There is nothing to serialize
away and no hidden query when a controller touches a field. That is one of Prisma's main differences
from a traditional ORM.

### Shutdown hooks

Nest calls `onModuleDestroy` when the application closes through `app.close()`. To close on `SIGTERM`
and `SIGINT`, enable shutdown hooks:

```ts title="src/main.ts"
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
```

Without this, a container restart may close the process without draining the Prisma connection pool.
The database notices eventually, but a clean shutdown is cheaper and easier to debug.

### Configuration and secrets

`PrismaClient` reads `DATABASE_URL` from the environment when it is constructed. NestJS does not load
`.env` by itself. Either start Node with `--env-file=.env` during local development, or use
`@nestjs/config` as [Chapter 28](../infrastructure/configuration.md) explains. Do not hardcode the URL in `PrismaService`.

### Testing

A unit test should not open a database connection. Replace `PrismaService` with a mock:

```ts title="src/users/users.service.spec.ts"
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const prismaMock = {
    user: {
      findUnique: jest.fn(),
    },
  };

  let service: UsersService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = moduleRef.get(UsersService);
  });

  it('returns a user by id', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 1,
      email: 'ada@example.com',
      name: 'Ada',
    });

    await expect(service.findOne(1)).resolves.toMatchObject({ id: 1 });
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { id: 1 } });
  });
});
```

The mock replaces the provider, so `onModuleInit` never runs and no connection opens. Clear the mocks
between tests to avoid leaking calls.

For integration tests, use a real PostgreSQL database with the same migrations. Mocking SQL proves
that your service calls Prisma; it does not prove that the query is valid. [Chapter 41](../testing/jest-nestjs.md) covers both
levels of testing.

## Seeding

A seed script fills a development database with known rows. It must be safe to run repeatedly, so use
`upsert` rather than `create` for fixed records.

Add the seed command to `package.json`:

```json title="package.json"
{
  "prisma": {
    "seed": "ts-node prisma/seed.ts"
  }
}
```

A NestJS project created with the Nest CLI already has `ts-node` as a development dependency. If
yours does not, install it or run the seed through your compiled JavaScript.

```ts title="prisma/seed.ts"
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const user = await prisma.user.upsert({
    where: { email: 'ada@example.com' },
    update: {},
    create: { email: 'ada@example.com', name: 'Ada Lovelace' },
  });

  const finance = await prisma.tag.upsert({
    where: { name: 'finance' },
    update: {},
    create: { name: 'finance' },
  });

  await prisma.report.upsert({
    where: { id: 1 },
    update: {},
    create: {
      title: 'Seed report',
      body: 'Created by prisma/seed.ts.',
      status: 'PUBLISHED',
      publishedAt: new Date(),
      authorId: user.id,
      tags: { create: [{ tag: { connect: { id: finance.id } } }] },
    },
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
```

Run it with:

```bash
npx prisma db seed
```

`migrate reset` runs the seed automatically. Keep seed data obviously fake. Never seed production,
and never put real customer records in a repository.

## Security and performance

Prisma prevents SQL injection when you use the typed client or tagged raw templates. It does not
protect you from every mistake.

### Return only public fields

Prisma returns every scalar field unless you select a subset. A `User` model that later gains
`passwordHash` would leak it through every endpoint that returns a full user. Make `select` the
default in response-building code. A dedicated response DTO is even safer, because a new database
column cannot accidentally appear in an API response.

### Watch the query count

A list of 20 reports with `include: { author: true, tags: { include: { tag: true } } }` can become
several SQL statements. Prisma may issue separate queries for the parent rows and the relations.
That is not automatically bad, but it becomes an N+1 problem when a loop calls the client once per
row.

Measure with query logging:

```ts
const prisma = new PrismaClient({
  log: [{ emit: 'event', level: 'query' }],
});

prisma.$on('query', (event) => {
  console.log(event.query, event.params, `${event.duration}ms`);
});
```

Run the endpoint once and count the statements. If a page produces dozens of queries, load the
relations in the same query where possible, or batch the lookups. [Chapter 23](advanced-database-engineering.md) shows the patterns.

### Size the connection pool

The PostgreSQL connection string accepts pool options:

```
postgresql://book:book@localhost:5432/book?schema=public&connection_limit=10&pool_timeout=20
```

`connection_limit` caps the connections this Prisma instance opens. `pool_timeout` is the number of
seconds it waits for a free connection before failing. The default limit is based on the number of
CPU cores, which is a poor fit for a container with a low CPU limit.

Every application replica has its own pool. Ten replicas with a limit of 10 can open 100 connections,
which may exceed PostgreSQL's `max_connections`. [Chapter 23](advanced-database-engineering.md) covers the arithmetic and external
poolers. Serverless functions need special care because each instance may create a new pool.

### Log in development, not in production

`log: ['query']` is useful while learning and expensive under load. Log slow queries and errors in
production, not every statement. If you add Prisma metrics or OpenTelemetry, keep the labels small;
query text can contain sensitive values.

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Editing an applied migration | Environments diverge and `migrate deploy` warns. | Add a new migration instead. |
| Running `migrate dev` in production | It may reset the database. | Run `migrate deploy` in CI. |
| Running `migrate deploy` from every replica | Replicas race for the migration lock. | Use one migration job. |
| Forgetting `prisma generate` after a schema change | Types and runtime disagree. | Run it, or use a script that runs it after install. |
| Committing `.env` | The database password leaks. | Ignore `.env`; commit `.env.example`. |
| Using `db push` as the production workflow | No migration history, no review, no rollback. | Use `migrate dev` locally and `migrate deploy` remotely. |
| Using `findUnique` with a non-unique field | Type error or no matching overload. | Use `findFirst`. |
| Using `prisma` instead of `tx` inside an interactive transaction | Queries commit outside the transaction. | Pass `tx` everywhere inside the callback. |
| Sending email inside a transaction | The email is sent even when the write rolls back. | Send it after the commit. |
| Catching every Prisma error as `500` | Clients cannot handle conflicts or missing rows. | Map `P2002`, `P2025` and `P2003`. |
| Returning full models from controllers | Hidden columns such as password hashes leak. | Use `select` or a response DTO. |
| Adding `include` to every list query | Large responses and extra SQL. | Select only the relations the page uses. |
| Using `$queryRawUnsafe` with request input | SQL injection. | Use the tagged template or an allowlist. |
| Opening a transaction around an HTTP call | Locks and connections are held for seconds. | Do the call first, then transact the writes. |
| Assuming `DateTime` stores a time zone | Times shift when the server zone changes. | Use `@db.Timestamptz(3)`. |
| Ignoring the connection limit in containers | PostgreSQL refuses connections under load. | Set `connection_limit` and count replicas. |

## Practice

!!! example "Exercise 21.1: Generate and read the migration"

    Create the `book_prisma` database, run `npx prisma migrate dev --name init`, and open the
    generated `migration.sql`. List every table, foreign key, index and enum it creates. Explain why
    `report_tags` has a composite primary key and no `id` column.

!!! example "Exercise 21.2: Query through relations"

    Write a query that returns every published report whose author email ends with `@example.com`,
    with the author name and tag names. Then write the same query with `select` instead of
    `include`. Compare the shape of the two results.

!!! example "Exercise 21.3: Break a unique constraint"

    Insert the same email twice through Prisma Client. Catch the error and log `error.code` and
    `error.meta`. Map it to a NestJS `ConflictException`. Confirm the response no longer contains a
    stack trace.

!!! example "Exercise 21.4: Roll back an interactive transaction"

    Inside `$transaction`, create a user and then throw an error on purpose. Query the user table
    afterwards. Then repeat without the throw and confirm the user exists. Explain why the first
    attempt left no row.

!!! example "Exercise 21.5: Paginate with a cursor"

    Insert 50 reports. Fetch the first 10 by `id`, then use the last id as the cursor for the next
    page. Compare the SQL that Prisma logs with the SQL from a `skip` and `take` query. Which one
    stays fast when the offset is large?

!!! example "Exercise 21.6: Seed twice"

    Run `npx prisma db seed` twice. Explain why the second run does not create duplicate users or
    tags. Then change one `upsert` to `create` and run the seed again. What error appears?

## Summary

- Prisma is an ORM toolkit with a schema file, a generated client and a migration tool.
- The schema is the source of truth for the application; migrations are the bridge to the database.
- Models become tables, fields become columns, and `@map` and `@@map` keep database names separate
  from TypeScript names.
- Use `@db.Timestamptz` for events and `Decimal` for money; the default `DateTime` has no time zone.
- Relations need both sides, and the foreign key holder declares `fields` and `references`.
- A one-to-one relation needs a unique foreign key.
- An explicit join model is easier to extend than an implicit many-to-many table.
- `Restrict` protects parents with children; `Cascade` deletes children with the parent.
- `migrate dev` is for development; `migrate deploy` is the only production command.
- Never edit an applied migration. Add a new one.
- `migrate reset` drops data and must never run against production.
- `findUnique` needs a unique field; use `findFirst` for other filters.
- `select` controls fields, `include` adds relations, and the two cannot be combined at one level.
- Offset pagination is simple; cursor pagination stays fast on large tables.
- Nested writes and sequential transactions cover independent writes; interactive transactions cover
  read, decide, write flows.
- Use `tx` for every query inside an interactive transaction, and keep side effects outside it.
- PostgreSQL may abort a serializable transaction; catch `P2034` and retry an idempotent block.
- Tagged raw queries are parameterized; unsafe variants require an allowlist.
- Map `P2002`, `P2003` and `P2025` to clear HTTP responses.
- Expose Prisma through a NestJS provider, connect on init and disconnect on destroy.
- Select only public fields in responses, count queries per endpoint and size the connection pool.
- Unit tests mock Prisma; integration tests run the real migrations against a real database.

## Related chapters

- Previous: [Databases](database-fundamentals.md)
- Next: [TypeORM](typeorm.md)
- DTO validation: [Validation](../nestjs/validation.md)
- Error handling and filters: [Error Handling](../nestjs/error-handling.md)
- Providers and dependency injection: [Providers and DI](../nestjs/providers.md)
- Configuration and secrets: [Chapter 28](../infrastructure/configuration.md)
- Advanced queries, locks and pooling: [Advanced Databases](advanced-database-engineering.md)
- Testing: [Chapter 41](../testing/jest-nestjs.md)
- Production, backups and TLS: [Chapter 50](../advanced/production-deployment.md)
