# TypeORM

Prisma generated a client from a schema file. TypeORM starts from the other direction: you write
decorated TypeScript classes called entities, and TypeORM maps them to tables. A repository such as
`Repository<Report>` then gives you methods such as `find`, `save` and `delete`, plus a query builder
for queries that methods cannot express.

TypeORM is the older and more traditional ORM in the NestJS ecosystem. It is still widely used in
existing projects, and its ideas map closely to the SQL from [Chapter 20](database-fundamentals.md): every entity property is a
column, every relation is a foreign key or a join table, and every migration is SQL. Learning it after
Prisma is useful because the two tools make different trade-offs, and a backend engineer meets both.

This chapter uses the same users, reports, tags and report_tags tables. It targets TypeORM 0.3.x. The
current TypeORM 1.0 release changed some defaults and removed deprecated APIs; check the official
upgrade guide before using this code with a newer major version.

## What you will learn

- What an entity, a data source and a repository are
- How TypeORM differs from Prisma in daily use
- How to install TypeORM and connect NestJS to PostgreSQL 16
- How to declare columns, primary keys, timestamps, checks and indexes
- How to map entity and column names to the snake_case schema
- How to model many-to-one, one-to-many, one-to-one and many-to-many relations
- How `cascade` differs from `onDelete`
- How repositories create, read, update and delete rows
- How find options, operators, relations and pagination work
- How to write joins and aggregates with the query builder
- How to generate, run and revert migrations
- How `synchronize: true` can destroy data, and what to use instead
- How `dataSource.transaction` and `QueryRunner` control transactions
- How pessimistic locks protect a read, modify, write flow
- How to expose repositories through NestJS modules and test them
- How to recognise PostgreSQL error codes through `QueryFailedError`
- How to avoid N+1 queries and oversized responses

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Entity** | A class decorated with `@Entity` that maps to a table. |
| **Column** | A decorated property that maps to a table column. |
| **DataSource** | The configured connection to one database, plus its entities and migrations. |
| **Repository** | An object with methods for one entity, such as `find` and `save`. |
| **EntityManager** | The lower-level object that can work with every entity and run transactions. |
| **Query builder** | A fluent API for building SQL with method calls. |
| **Relation** | A link between entities, backed by a foreign key or join table. |
| **Join column** | The column that stores a foreign key. |
| **Cascade** | Whether saving a parent also saves its related entities. |
| **`onDelete`** | What the database does to child rows when the parent is deleted. |
| **Eager relation** | A relation loaded automatically with every query. |
| **Lazy relation** | A relation that loads only when its property is awaited. |
| **Migration** | A versioned class with `up` and `down` methods that changes the schema. |
| **Synchronize** | A TypeORM option that changes the database to match entities automatically. |
| **Pessimistic lock** | A database lock taken before a row is changed. |
| **`QueryFailedError`** | The TypeORM error that wraps a database error. |

Each term is explained again where the chapter uses it. The table is only a map.

## Feature map

| Area | What this chapter covers | Where the deeper work lives |
|---|---|---|
| Setup | Data source, connection options, NestJS module | [Chapter 28](../infrastructure/configuration.md), configuration and secrets |
| Entities | Columns, types, names, checks, indexes | [Chapter 20](database-fundamentals.md), SQL types and constraints |
| Relations | Many-to-one, one-to-many, one-to-one, many-to-many | [Chapter 20](database-fundamentals.md), keys and join tables |
| Repositories | CRUD, find options, operators, pagination | [Chapter 23](advanced-database-engineering.md), query plans and N+1 |
| Query builder | Joins, aggregates, raw results, parameters | [Chapter 23](advanced-database-engineering.md), advanced SQL and tuning |
| Migrations | Generate, run, revert, hand-written SQL | [Chapter 23](advanced-database-engineering.md), zero-downtime changes |
| Transactions | Callback, isolation, QueryRunner, locks | [Chapter 23](advanced-database-engineering.md), deadlocks and retries |
| NestJS | `TypeOrmModule`, `forFeature`, injection | [Chapter 10](../nestjs/providers.md), providers and modules |
| Errors | PostgreSQL codes, `QueryFailedError` | [Chapter 14](../nestjs/error-handling.md), exception filters |
| Testing | Repository mocks, real database tests | [Chapter 41](../testing/jest-nestjs.md), Jest and NestJS testing |
| Operations | Logging, pool sizing, query count | [Chapter 23](advanced-database-engineering.md), pooling; [Chapter 50](../advanced/production-deployment.md), production |

The order is the order of a real integration: connect, describe, relate, query, migrate, transact,
then wire into NestJS.

## What TypeORM is

TypeORM is an ORM for TypeScript and JavaScript. It supports PostgreSQL, MySQL, MariaDB, SQLite, SQL
Server, Oracle and others. It can generate a schema from entities, or work with an existing schema
through migrations.

### The three objects

| Object | Responsibility |
|---|---|
| `DataSource` | Holds the connection options and creates connections, managers and query runners. |
| `EntityManager` | Runs operations for any entity and owns transactions. |
| `Repository` | Focuses the entity manager on one entity. |

A NestJS application usually has one `DataSource`, created by `TypeOrmModule`, and one repository per
entity injected with `@InjectRepository`.

### TypeORM and Prisma side by side

Both tools send SQL to PostgreSQL, and both can run migrations. The daily experience differs:

| Task | Prisma | TypeORM |
|---|---|---|
| Schema source | Separate `schema.prisma` file | Decorated entity classes |
| Type safety | Generated client from the schema | Types come from the entity classes |
| Table names | `@@map` | `@Entity('users')` |
| Column names | `@map` | `@Column({ name: 'created_at' })` |
| Relations | Relation fields in both models | Decorators on both sides |
| CRUD | `prisma.user.findMany()` | `userRepository.find()` |
| Complex queries | Typed client, raw SQL when needed | Query builder and raw SQL |
| Migrations | Generated SQL files | Generated or hand-written migration classes |
| Schema sync | `db push` for prototyping | `synchronize: true` for prototyping |
| Main risk | Schema and database drift | Accidental schema sync and lazy loading |

Neither is universally better. Prisma gives a very small, typed query API. TypeORM gives a familiar
Active Record style, a powerful query builder and a shorter path from an existing NestJS project. The
database rules are identical.

## Install and configure

The commands assume the NestJS project from Chapter 6 and a PostgreSQL 16 server from [Chapter 20](database-fundamentals.md).
Create a separate practice database so the earlier schemas stay intact:

```bash
createdb book_typeorm
```

Inside the [Chapter 20](database-fundamentals.md) Docker container:

```bash
docker compose exec db createdb -U book book_typeorm
```

### Add the dependencies

```bash
npm install @nestjs/typeorm typeorm pg
```

`@nestjs/typeorm` provides the NestJS module and decorators. `typeorm` is the ORM. `pg` is the
PostgreSQL driver that TypeORM uses underneath. TypeORM does not speak the PostgreSQL protocol by
itself.

### The data source

Create one file that both the application and the TypeORM CLI can import:

```ts title="src/data-source.ts"
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { Report } from './reports/report.entity';
import { Tag } from './tags/tag.entity';
import { User } from './users/user.entity';

export const AppDataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [User, Report, Tag],
  migrations: ['src/migrations/*.ts'],
  synchronize: false,
  logging: ['error', 'warn'],
});
```

Every option matters:

- `type` selects the driver.
- `url` reads the full connection string, including the password, from the environment.
- `entities` lists the classes TypeORM may map. The CLI needs this list because it does not run the
  NestJS module.
- `migrations` tells the CLI where migration classes live.
- `synchronize: false` forbids automatic schema changes. This is not optional in production.
- `logging` prints warnings and errors without printing every query.

Set the URL:

```bash title=".env"
DATABASE_URL="postgresql://book:book@localhost:5432/book_typeorm"
```

!!! warning "Never enable `synchronize` in production"

    `synchronize: true` compares entities with the database and issues `ALTER TABLE` statements to
    make them match. It can drop columns, rewrite tables and lose data, often during startup when
    several replicas run at once. Use it only for a throwaway local database. Every real environment
    uses migrations.

### Check the connection

```bash
npx typeorm-ts-node-commonjs query "SELECT version()" -d src/data-source.ts
```

The command prints the PostgreSQL version. If it fails, the URL, the server or the driver is wrong.
Fix that before writing entities. A connection error during a migration is much harder to read.

## Entities

An entity is a class. Each decorated property is a column. TypeORM reads the decorators at runtime,
so `emitDecoratorMetadata` and `experimentalDecorators` must be enabled in `tsconfig.json`. A NestJS
project already has both.

```ts
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('identity')
  id: number;

  @Column({ type: 'varchar', length: 320, unique: true })
  email: string;
}
```

`@Entity('users')` sets the table name. Without an argument, TypeORM derives a name from the class,
which is usually not the plural snake_case name you want.

### Column types

TypeORM passes the column type to PostgreSQL. Common choices:

| TypeORM declaration | PostgreSQL type | Use it for |
|---|---|---|
| `@Column('text')` | `text` | Long text with no length limit |
| `@Column({ type: 'varchar', length: 200 })` | `varchar(200)` | Text with a maximum length |
| `@Column('int')` | `integer` | Counts and small identifiers |
| `@Column('bigint')` | `bigint` | Large identifiers; the driver returns a string |
| `@Column('boolean')` | `boolean` | Flags |
| `@Column({ type: 'numeric', precision: 10, scale: 2 })` | `numeric(10,2)` | Money |
| `@Column({ type: 'timestamptz' })` | `timestamptz` | Events with a time zone |
| `@Column({ type: 'jsonb' })` | `jsonb` | Flexible documents |
| `@Column({ type: 'uuid' })` | `uuid` | UUID values |

The PostgreSQL driver returns `bigint` and `numeric` as strings by default, because JavaScript numbers
cannot represent every value exactly. If you need a number in the application, convert it
deliberately and document the precision limit. Do not assume TypeORM turns every database number into
a JavaScript `number`.

A `bigint` primary key therefore looks like this:

```ts
@PrimaryGeneratedColumn({ type: 'bigint' })
id: string;
```

The type is `string`, not `number`. This surprises people who expect `id: number`. The practice
entities below use `integer` identity keys to keep the examples simple; [Chapter 20](database-fundamentals.md) explained why a
real system may prefer `bigint`.

### Primary keys

```ts
@PrimaryGeneratedColumn('identity')
id: number;
```

`identity` asks PostgreSQL for a `GENERATED ... AS IDENTITY` column. Other strategies are `increment`
and `uuid`. `increment` historically produced a `serial` column on PostgreSQL, while `identity` is
the SQL standard form. Both generate values; pick one and stay consistent.

A composite primary key uses `@PrimaryColumn` on each part:

```ts
@Entity('report_tags')
export class ReportTag {
  @PrimaryColumn({ name: 'report_id', type: 'int' })
  reportId: number;

  @PrimaryColumn({ name: 'tag_id', type: 'int' })
  tagId: number;
}
```

The practice schema lets TypeORM manage the join table instead, so you will not write this class.

### Special columns

TypeORM has decorators for common timestamp and version columns:

```ts
@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
createdAt: Date;

@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
updatedAt: Date;

@DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
deletedAt: Date | null;

@VersionColumn()
version: number;
```

`@CreateDateColumn` is set on insert. `@UpdateDateColumn` changes on every `save`. `@DeleteDateColumn`
enables soft deletes: `softDelete` sets the timestamp, and normal queries hide the row. `@VersionColumn`
increments on each save and is useful for optimistic locking.

The practice reports table has only `created_at`, because a published report should not silently
change its publication time when an unrelated column is updated.

### Checks and indexes

```ts
import { Check, Entity, Index } from 'typeorm';

@Entity('reports')
@Check(`"status" IN ('draft', 'published', 'archived')`)
@Index('reports_published_idx', ['publishedAt'])
export class Report {
  // columns
}
```

`@Check` adds a table-level check constraint. The expression is SQL, so quote identifiers carefully.
`@Index` creates an index. Index every column combination your real queries filter and sort by, not
every column.

For an index on a relation's foreign key, hand-write it in a migration:

```sql
CREATE INDEX reports_author_created_idx ON reports (user_id, created_at DESC);
```

That avoids guessing how the decorator translates a relation property and produces exactly the index
[Chapter 20](database-fundamentals.md) recommended.

## The practice entities

Put each entity next to its feature module. The imports are shown once here; a real project keeps
them at the top of each file.

### User

```ts title="src/users/user.entity.ts"
import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Report } from '../reports/report.entity';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('identity')
  id: number;

  @Column({ type: 'varchar', length: 320, unique: true })
  email: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @OneToMany(() => Report, (report) => report.author)
  reports: Report[];
}
```

`unique: true` creates a unique constraint, which is what makes duplicate emails fail. The
`OneToMany` side is virtual: it adds no column. The foreign key lives on `Report`.

### Report

```ts title="src/reports/report.entity.ts"
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  PrimaryGeneratedColumn,
  RelationId,
} from 'typeorm';
import { Tag } from '../tags/tag.entity';
import { User } from '../users/user.entity';

export type ReportStatus = 'draft' | 'published' | 'archived';

@Entity('reports')
@Check(`"status" IN ('draft', 'published', 'archived')`)
export class Report {
  @PrimaryGeneratedColumn('identity')
  id: number;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'varchar', length: 20, default: 'draft' })
  status: ReportStatus;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne(() => User, (user) => user.reports, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  author: User;

  @RelationId((report: Report) => report.author)
  authorId: number;

  @ManyToMany(() => Tag, (tag) => tag.reports)
  @JoinTable({
    name: 'report_tags',
    joinColumn: { name: 'report_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'tag_id', referencedColumnName: 'id' },
  })
  tags: Tag[];
}
```

Three details deserve attention:

- `@JoinColumn({ name: 'user_id' })` puts the foreign key in the column [Chapter 20](database-fundamentals.md) used. Without it,
  TypeORM would create `authorId` in camelCase.
- `@RelationId` exposes the foreign key value without loading the whole author. It is read-only.
- `@JoinTable` owns the many-to-many relation and creates `report_tags` with the two columns and a
  composite primary key.

The `status` property is a union of string literals, not a TypeScript enum. Both work; a union needs
no runtime object and matches the check constraint exactly.

### Tag

```ts title="src/tags/tag.entity.ts"
import { Column, Entity, ManyToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Report } from '../reports/report.entity';

@Entity('tags')
export class Tag {
  @PrimaryGeneratedColumn('identity')
  id: number;

  @Column({ type: 'varchar', length: 50, unique: true })
  name: string;

  @ManyToMany(() => Report, (report) => report.tags)
  reports: Report[];
}
```

`Tag` is the inverse side. Only `Report` has `@JoinTable`, so only one join table exists. If both
sides declared `@JoinTable`, TypeORM would create two tables with different names and the relation
would be broken.

## Relations

### Many-to-one and one-to-many

```ts
@Entity('reports')
export class Report {
  @ManyToOne(() => User, (user) => user.reports, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  author: User;
}

@Entity('users')
export class User {
  @OneToMany(() => Report, (report) => report.author)
  reports: Report[];
}
```

`@ManyToOne` holds the foreign key. `@OneToMany` is the back reference and holds no column. The second
argument is a function that returns the opposite property, which lets TypeORM connect the two sides
without circular import problems.

### One-to-one

A one-to-one relation needs a unique join column:

```ts
@Entity('profiles')
export class Profile {
  @PrimaryGeneratedColumn('identity')
  id: number;

  @Column({ type: 'text' })
  bio: string;

  @OneToOne(() => User, (user) => user.profile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;
}

@Entity('users')
export class User {
  @OneToOne(() => Profile, (profile) => profile.user)
  profile: Profile;
}
```

The side with `@JoinColumn` owns the relation. TypeORM normally adds a unique constraint on the join
column for a one-to-one relation, but verify it in the generated migration. If you add the column by
hand, add the unique constraint yourself; without it, PostgreSQL allows several profiles per user
even though the decorator says one-to-one.

### Many-to-many

```ts
@Entity('reports')
export class Report {
  @ManyToMany(() => Tag, (tag) => tag.reports)
  @JoinTable({
    name: 'report_tags',
    joinColumn: { name: 'report_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'tag_id', referencedColumnName: 'id' },
  })
  tags: Tag[];
}
```

The `@JoinTable` side owns the junction table. `joinColumn` points at the owning entity, and
`inverseJoinColumn` points at the other side. The names above match [Chapter 20](database-fundamentals.md) exactly.

To attach existing tags:

```ts
const tags = await this.tags.findBy({ id: In(tagIds) });
report.tags = tags;
await this.reports.save(report);
```

TypeORM inserts rows into `report_tags` when it saves the report. Without `cascade`, it does not
insert the tags themselves. That is what you want when the tags already exist.

### Eager and lazy loading

By default, relations are not loaded:

```ts
const report = await this.reports.findOneBy({ id: 1 });
console.log(report.author); // undefined
```

You must ask for the relation:

```ts
const report = await this.reports.findOne({
  where: { id: 1 },
  relations: { author: true, tags: true },
});
```

Two alternatives are tempting and usually wrong:

- `eager: true` loads the relation on every query for that entity. It is convenient until a list
  endpoint accidentally loads a huge graph.
- `lazy: true` makes the property a `Promise`. Every access needs `await`, and a loop over 20 reports
  can quietly issue 20 queries.

Prefer explicit `relations` in each query. It makes the query count visible in the code and keeps
list endpoints predictable.

### Cascade versus onDelete

These two options sound similar and do different jobs:

| Option | Runs where | What it does |
|---|---|---|
| `cascade: true` | TypeORM, in the application | Saves or removes related entities when you save the parent. |
| `onDelete: 'CASCADE'` | PostgreSQL, in the database | Deletes child rows when the parent row is deleted. |

`cascade` affects `save` and `remove` calls made through TypeORM. `onDelete` is part of the foreign
key and applies to every client, including `psql` and a migration script. For data integrity, the
database option is the one that cannot be bypassed.

The practice schema uses `onDelete: 'RESTRICT'` for reports. Deleting a user with reports fails with
a foreign key error, which is the intended business rule.

## Repositories

A repository is the main query surface for one entity. In NestJS, inject it with
`@InjectRepository(Report)`.

### Create and save

```ts
const report = this.reports.create({
  title: 'Monthly report',
  body: 'Revenue grew in every region.',
  author: { id: authorId },
});

const saved = await this.reports.save(report);
console.log(saved.id);
```

`create` builds an entity in memory. It does not touch the database. `save` inserts or updates the
row and returns the saved entity, including generated columns.

`author: { id: authorId }` is enough to set the foreign key. Without `cascade`, TypeORM does not try
to insert the author. It writes `user_id` on the report.

`insert` is a faster alternative when you do not need the returned entity:

```ts
await this.reports.insert({
  title: 'Imported report',
  body: 'From a batch job.',
  author: { id: authorId },
});
```

`insert` skips entity listeners and does not load relations. Use it for bulk imports, not for normal
business writes.

### Find

```ts
const report = await this.reports.findOne({
  where: { id: 1 },
  relations: { author: true, tags: true },
});

const published = await this.reports.find({
  where: { status: 'published' },
  order: { publishedAt: 'DESC', id: 'DESC' },
  take: 20,
});
```

`findOne` returns `null` when nothing matches. `findOneBy` is the shorthand for a simple equality
filter. `find` returns an array, empty when nothing matches.

To get rows and the total count in one call:

```ts
const [rows, total] = await this.reports.findAndCount({
  where: { status: 'published' },
  order: { publishedAt: 'DESC' },
  skip: 20,
  take: 10,
});
```

`findAndCount` runs two queries: one for the rows and one for the count. That is usually what a
paginated list needs.

### Filter operators

```ts
import { Between, ILike, In, IsNull, MoreThanOrEqual, Not } from 'typeorm';

const reports = await this.reports.find({
  where: {
    status: Not('archived'),
    title: ILike('%monthly%'),
    publishedAt: MoreThanOrEqual(new Date('2026-01-01')),
    author: { id: In([1, 2, 3]) },
    tags: { id: In([4, 5]) },
  },
  relations: { author: true, tags: true },
});
```

Common operators:

| Operator | SQL meaning |
|---|---|
| `Equal`, `Not` | `=`, `<>` |
| `MoreThan`, `MoreThanOrEqual` | `>`, `>=` |
| `LessThan`, `LessThanOrEqual` | `<`, `<=` |
| `Between` | `BETWEEN` |
| `In`, `Not(In(...))` | `IN`, `NOT IN` |
| `IsNull`, `Not(IsNull())` | `IS NULL`, `IS NOT NULL` |
| `Like`, `ILike` | `LIKE`, `ILIKE` on PostgreSQL |
| `Raw` | A SQL fragment with bound parameters |

An array of `where` objects means OR:

```ts
const matches = await this.reports.find({
  where: [
    { status: 'published' },
    { status: 'draft', createdAt: MoreThanOrEqual(twoWeeksAgo) },
  ],
});
```

The objects are joined with OR, and the conditions inside one object are joined with AND.

### Select and relations

`select` limits the columns. `relations` loads related entities:

```ts
const rows = await this.reports.find({
  select: {
    id: true,
    title: true,
    publishedAt: true,
    author: { id: true, name: true },
  },
  relations: { author: true },
  where: { status: 'published' },
  order: { publishedAt: 'DESC' },
  take: 20,
});
```

Select only what the response uses. A full entity may contain columns such as a password hash that
must never reach a client. TypeORM has no automatic "hidden field" guarantee across every query, so
response DTOs and explicit selection are the reliable tools.

### Update and delete

```ts
const result = await this.reports.update(
  { id: 42 },
  { status: 'published', publishedAt: new Date() },
);

if (result.affected === 0) {
  throw new NotFoundException('Report not found.');
}
```

`update` changes rows without loading them. It does not run `@BeforeUpdate` listeners or update
`@UpdateDateColumn` automatically in every case, so check the generated SQL when those matter. For
entity listeners and cascade behaviour, load the entity and call `save`.

```ts
const removed = await this.reports.delete({ id: 42 });

if (!removed.affected) {
  throw new NotFoundException('Report not found.');
}
```

`delete` is a hard delete. If the entity has `@DeleteDateColumn`, use `softDelete` to keep the row and
hide it from normal queries.

### Count and existence

```ts
const total = await this.reports.count({ where: { status: 'published' } });

const exists = await this.reports.exists({ where: { id: 42 } });
```

`count` is cheaper than loading every row just to measure the array. `exists` stops at the first
match. Both accept the same `where` syntax as `find`.

### Pagination

```ts
const page = 3;
const pageSize = 20;

const [rows, total] = await this.reports.findAndCount({
  where: { status: 'published' },
  order: { publishedAt: 'DESC', id: 'DESC' },
  skip: (page - 1) * pageSize,
  take: pageSize,
});
```

This is offset pagination, with the same cost [Chapter 20](database-fundamentals.md) described. For keyset pagination, use the
query builder and a `WHERE (published_at, id) < (:date, :id)` condition. TypeORM's `find` options do
not express a tuple comparison cleanly.

## Query builder

The query builder is for joins, aggregates and conditions that `find` cannot express. It builds SQL
from method calls and binds parameters.

```ts
const qb = this.reports
  .createQueryBuilder('report')
  .leftJoinAndSelect('report.author', 'author')
  .leftJoinAndSelect('report.tags', 'tag')
  .where('report.status = :status', { status: 'published' })
  .andWhere('report.title ILIKE :term', { term: '%monthly%' })
  .orderBy('report.publishedAt', 'DESC', 'NULLS LAST')
  .addOrderBy('report.id', 'DESC')
  .skip(0)
  .take(20);

const [rows, total] = await qb.getManyAndCount();
```

Use entity property names inside the query builder (`report.publishedAt`), not database column names.
TypeORM translates them and quotes the identifiers. The alias `report` is required.

### Aggregates

```ts
const rows = await this.reports
  .createQueryBuilder('report')
  .select('report.status', 'status')
  .addSelect('COUNT(*)', 'count')
  .groupBy('report.status')
  .orderBy('status', 'ASC')
  .getRawMany<{ status: string; count: string }>();
```

`getRawMany` returns plain objects with the aliases you chose. PostgreSQL returns `COUNT(*)` as a
string through the driver, so convert it before doing arithmetic.

### Parameters

```ts
const rows = await this.reports
  .createQueryBuilder('report')
  .where('report.status = :status', { status })
  .andWhere('report.createdAt >= :since', { since })
  .getMany();
```

Always bind values. Never build the query with template strings:

```ts
// Never do this with request input.
.where(`report.title = '${title}'`)
```

TypeORM also supports `Raw`, but the same rule applies: put values in the parameter object, not in
the SQL text.

### Raw queries

For SQL the query builder cannot express, use the data source:

```ts
type ReportRow = { id: number; title: string; created_at: Date };

const rows = await this.dataSource.query<ReportRow[]>(
  `SELECT id, title, created_at
   FROM reports
   WHERE user_id = $1
   ORDER BY created_at DESC
   LIMIT $2`,
  [userId, 20],
);
```

The `$1` and `$2` placeholders are PostgreSQL parameters. Never concatenate a request value into the
string. Raw queries return database column names, not entity property names.

## Migrations

A migration is a class with `up` and `down`. `up` applies the change; `down` reverses it. TypeORM
records applied migrations in a `migrations` table.

### Generate a migration

```bash
npx typeorm-ts-node-commonjs migration:generate src/migrations/Init -d src/data-source.ts
```

TypeORM compares the entities with the current database and writes a migration such as
`1720000000000-Init.ts`. Read the generated SQL before running it. The generator is good at creating
tables and columns; it is not good at knowing that a rename is a rename. It may drop and recreate a
column, which loses data.

For a rename, generate the file and edit it by hand:

```sql
ALTER TABLE "reports" RENAME COLUMN "title" TO "name";
```

### Run and revert

```bash
npx typeorm-ts-node-commonjs migration:run -- -d src/data-source.ts
npx typeorm-ts-node-commonjs migration:revert -- -d src/data-source.ts
```

`migration:run` applies every pending migration in timestamp order. `migration:revert` runs the
`down` method of the most recent migration only. To undo three migrations, run it three times.

`migration:run` works on compiled JavaScript by default. The `typeorm-ts-node-commonjs` binary runs
the TypeScript data source directly, which is convenient in development. In production, build first
and point the CLI at the compiled `dist/data-source.js`.

### Write a migration by hand

Create an empty migration:

```bash
npx typeorm-ts-node-commonjs migration:create src/migrations/AddReportAuthorIndex
```

```ts title="src/migrations/1720000001000-AddReportAuthorIndex.ts"
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReportAuthorIndex1720000001000 implements MigrationInterface {
  name = 'AddReportAuthorIndex1720000001000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "reports_author_created_idx"
       ON "reports" ("user_id", "created_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "reports_author_created_idx"`);
  }
}
```

The class name usually includes the timestamp so ordering is obvious. The `name` property is optional
but makes the recorded name stable if the class is renamed.

### Production rules

- Run migrations as a separate deploy step or a Kubernetes job, not from every replica at startup.
  Ten replicas racing to alter the same table is an outage waiting to happen.
- Never edit a migration that has already run in a shared environment. Add a new one.
- Keep `synchronize: false` everywhere except a disposable local database.
- Back up before a destructive migration, and test the restore.
- Put a lock timeout around `ALTER TABLE` so a migration does not wait forever behind a long query.
- For a large table, create indexes with `CREATE INDEX CONCURRENTLY` in a migration whose
  `transaction = false`, because that statement cannot run inside a transaction block.

## Transactions

A transaction groups writes so they commit or roll back together. TypeORM gives you a callback API
and a manual query runner.

### The callback API

```ts
await this.dataSource.transaction(async (manager) => {
  const user = manager.create(User, {
    email: 'grace@example.com',
    name: 'Grace Hopper',
  });
  await manager.save(user);

  const report = manager.create(Report, {
    title: 'First report',
    body: 'Created in a transaction.',
    author: user,
  });
  await manager.save(report);

  return { userId: user.id, reportId: report.id };
});
```

Use the `manager` passed into the callback for every query. A repository injected from the container
uses the global manager and a different connection, so its writes are outside the transaction and
will not roll back.

### Isolation levels

```ts
await this.dataSource.transaction('SERIALIZABLE', async (manager) => {
  // read, decide, write
});
```

The isolation level is the first argument. PostgreSQL supports `READ COMMITTED`, `REPEATABLE READ`
and `SERIALIZABLE`. At `SERIALIZABLE`, a conflict aborts one transaction with PostgreSQL code
`40001`. Catch it and retry an idempotent block.

### Pessimistic locks

A row lock protects a read, modify, write sequence:

```ts
await this.dataSource.transaction(async (manager) => {
  const report = await manager.findOne(Report, {
    where: { id },
    lock: { mode: 'pessimistic_write' },
  });

  if (!report) {
    throw new NotFoundException('Report not found.');
  }

  if (report.status !== 'draft') {
    throw new ConflictException('Only drafts can be published.');
  }

  report.status = 'published';
  report.publishedAt = new Date();
  await manager.save(report);
});
```

`pessimistic_write` issues `FOR UPDATE`. It is available only in `findOne` and `findOneBy` and only
inside a transaction. Without the transaction, the lock is released immediately and protects nothing.

For a job queue, use `lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' }`. Workers then skip
rows another worker already locked instead of all waiting for the same row. [Chapter 23](advanced-database-engineering.md) develops this
pattern.

### QueryRunner

Use a query runner when you need manual control:

```ts
const queryRunner = this.dataSource.createQueryRunner();

await queryRunner.connect();
await queryRunner.startTransaction();

try {
  const user = queryRunner.manager.create(User, { email, name });
  await queryRunner.manager.save(user);

  const report = queryRunner.manager.create(Report, {
    title,
    body,
    author: user,
  });
  await queryRunner.manager.save(report);

  await queryRunner.commitTransaction();
} catch (error) {
  await queryRunner.rollbackTransaction();
  throw error;
} finally {
  await queryRunner.release();
}
```

The `finally` block is not optional. A query runner holds a connection; forgetting `release` leaks it
until the process restarts. The callback API handles connect, commit, rollback and release for you,
so prefer it unless you need savepoints or several transaction boundaries on one connection.

### Retry conflicts

```ts
import { QueryFailedError } from 'typeorm';

function isRetryable(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }

  const code = (error.driverError as { code?: string }).code;
  return code === '40001' || code === '40P01';
}
```

`40001` is a serialization failure. `40P01` is a deadlock. Both mean the transaction did not commit
and may be retried. Retry only idempotent work, with a small backoff and a limit. Do not retry a
transaction that already sent an email.

## NestJS integration

`@nestjs/typeorm` creates the data source, shares it, and gives each feature module its repositories.

### The root module

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReportsModule } from './reports/reports.module';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      autoLoadEntities: true,
      synchronize: false,
      logging: ['error', 'warn'],
    }),
    ReportsModule,
  ],
})
export class AppModule {}
```

`autoLoadEntities: true` adds every entity registered with `forFeature` to the data source. That
keeps the root module from listing every entity by hand. The CLI still needs the explicit list in
`data-source.ts`, because it does not run NestJS.

For configuration through `ConfigService`, use `forRootAsync`:

```ts
TypeOrmModule.forRootAsync({
  useFactory: (config: ConfigService) => ({
    type: 'postgres',
    url: config.getOrThrow<string>('DATABASE_URL'),
    autoLoadEntities: true,
    synchronize: false,
  }),
  inject: [ConfigService],
});
```

[Chapter 28](../infrastructure/configuration.md) explains why configuration should be validated at startup instead of read ad hoc.

### The feature module

```ts title="src/reports/reports.module.ts"
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Report } from './report.entity';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [TypeOrmModule.forFeature([Report])],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
```

`forFeature` makes `Repository<Report>` injectable inside this module. It does not make it global;
another module that needs the repository imports `forFeature` for the same entity. The data source is
shared, so both repositories use the same connection pool.

### The service

```ts title="src/reports/reports.service.ts"
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Report } from './report.entity';

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Report)
    private readonly reports: Repository<Report>,
  ) {}

  findPublished() {
    return this.reports.find({
      where: { status: 'published' },
      relations: { author: true },
      select: {
        id: true,
        title: true,
        publishedAt: true,
        author: { id: true, name: true },
      },
      order: { publishedAt: 'DESC', id: 'DESC' },
      take: 20,
    });
  }
}
```

The injection token is generated from the entity class, which is why `@InjectRepository(Report)` must
name the same class that `forFeature` registered.

### Shutdown

`TypeOrmModule` closes the data source when Nest shuts down. Enable shutdown hooks so `SIGTERM` and
`SIGINT` trigger that path:

```ts title="src/main.ts"
const app = await NestFactory.create(AppModule);
app.enableShutdownHooks();
await app.listen(process.env.PORT ?? 3000);
```

Without it, a container stop may kill the process before in-flight queries finish.

### Testing

Unit tests should not open a connection. Replace the repository with a mock:

```ts title="src/reports/reports.service.spec.ts"
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Report } from './report.entity';
import { ReportsService } from './reports.service';

describe('ReportsService', () => {
  const repositoryMock = {
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
  };

  let service: ReportsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: getRepositoryToken(Report), useValue: repositoryMock },
      ],
    }).compile();

    service = moduleRef.get(ReportsService);
  });

  it('returns published reports', async () => {
    repositoryMock.find.mockResolvedValue([{ id: 1, title: 'Monthly report' }]);

    await expect(service.findPublished()).resolves.toHaveLength(1);
    expect(repositoryMock.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'published' } }),
    );
  });
});
```

This test proves the service calls the repository with the expected options. It does not prove the
SQL is valid. Integration tests use a real PostgreSQL database and the real migrations. [Chapter 41](../testing/jest-nestjs.md)
covers both.

## Errors

PostgreSQL reports failures with five-character SQLSTATE codes. TypeORM wraps them in
`QueryFailedError`, and the original error is available as `driverError`.

| Code | Name | Meaning | HTTP response |
|---|---|---|---|
| `23505` | `unique_violation` | A unique constraint was violated. | `409 Conflict` |
| `23503` | `foreign_key_violation` | A referenced row is missing or still in use. | `409 Conflict` |
| `23502` | `not_null_violation` | A required column was omitted. | `400 Bad Request` |
| `40001` | `serialization_failure` | A serializable transaction must retry. | `503` or retry |
| `40P01` | `deadlock_detected` | PostgreSQL aborted one transaction. | `503` or retry |

```ts
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

function postgresCode(error: unknown): string | undefined {
  if (error instanceof QueryFailedError) {
    return (error.driverError as { code?: string }).code;
  }

  return undefined;
}

@Injectable()
export class UsersService {
  async create(email: string, name: string) {
    try {
      const user = this.users.create({ email, name });
      return await this.users.save(user);
    } catch (error) {
      if (postgresCode(error) === '23505') {
        throw new ConflictException('That email address is already registered.');
      }

      throw error;
    }
  }

  async remove(id: number) {
    const result = await this.users.delete({ id });

    if (!result.affected) {
      throw new NotFoundException('User not found.');
    }
  }
}
```

A `23503` on delete usually means the user still has reports. That is a conflict, not a server bug.
Return a clear message and let the client decide.

Do not inspect `error.message` to decide what happened. Messages are localised, change between
PostgreSQL versions and include values that should not reach a client. Read the code.

## Performance and safety

TypeORM makes it easy to write a query that works on ten rows and fails on a million. These habits
keep it honest.

### Select only what you need

A full entity load reads every column. A list endpoint that returns full entities may expose columns
you did not intend to publish and always pays for the widest rows. Use `select` and response DTOs.

For a column that should almost never load, set `select: false` on it:

```ts
@Column({ type: 'varchar', select: false })
passwordHash: string;
```

Then add it deliberately when needed:

```ts
this.users.createQueryBuilder('user').addSelect('user.passwordHash');
```

`select: false` is a safety net, not a replacement for response design.

### Watch the query count

A loop like this is the classic N+1 problem:

```ts
for (const report of reports) {
  report.author = await this.users.findOneBy({ id: report.authorId });
}
```

One query for the reports plus one per report. Load the relation in the original query, or batch the
ids with `In`:

```ts
const authorIds = [...new Set(reports.map((report) => report.authorId))];
const authors = await this.users.findBy({ id: In(authorIds) });
```

Measure with logging:

```ts
logging: ['query', 'error'],
```

Turn query logging off in production after you have counted the statements. [Chapter 23](advanced-database-engineering.md) shows how to
spot N+1 in a real endpoint and how to fix it without loading half the database.

### Size the pool

The PostgreSQL driver keeps a pool of connections. The defaults are modest, and every replica has
its own pool. Ten replicas with ten connections each need 100 server slots, which may exceed
`max_connections`.

For fine control, create the data source with explicit pool options:

```ts
new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  extra: {
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  },
});
```

`extra` passes options to the `pg` pool. Keep the total across all replicas below the database limit,
and leave room for migrations and administrators. [Chapter 23](advanced-database-engineering.md) does the arithmetic.

### Keep transactions short

A transaction holds a connection and locks. Do not call an external API, wait for user input or
process a large file inside one. Prepare data first, then open the transaction for the writes that
must be atomic.

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Leaving `synchronize: true` on | Tables change or columns drop at startup. | Set it to `false`; use migrations. |
| Running migrations from every replica | Replicas race and block each other. | Run one migration job. |
| Editing an applied migration | History and database disagree. | Add a new migration. |
| Assuming `bigint` is a `number` | Values are strings and arithmetic breaks. | Type it as `string`, or convert deliberately. |
| Forgetting `@JoinColumn` | The foreign key uses camelCase, not the schema name. | Set the column name explicitly. |
| Declaring `@JoinTable` on both sides | Two junction tables appear. | Keep it on one side only. |
| Expecting relations to load automatically | `author` is `undefined`. | Add `relations` or a join. |
| Using `eager: true` everywhere | Every query loads a large graph. | Load relations explicitly. |
| Using `lazy: true` in a loop | Hidden N+1 queries. | Use `relations` or batch with `In`. |
| Confusing `cascade` with `onDelete` | Deleting through SQL leaves orphans or fails unexpectedly. | Use the database option for integrity. |
| Using a global repository inside a transaction | Writes commit outside the transaction. | Use the callback `manager`. |
| Forgetting `queryRunner.release()` | Connections leak until restart. | Release in `finally`. |
| Taking a lock outside a transaction | The lock is released immediately. | Wrap it in `dataSource.transaction`. |
| Building SQL with template strings | SQL injection. | Bind parameters. |
| Catching every error as `500` | Clients cannot handle conflicts. | Map PostgreSQL codes. |
| Logging every query in production | Log volume and sensitive values. | Log errors and slow queries only. |

## Practice

!!! example "Exercise 22.1: Generate the schema"

    Create `book_typeorm`, configure `data-source.ts`, and run a migration generate. Open the
    generated migration and list every table, foreign key, unique constraint and check. Compare it
    with the Prisma migration from [Chapter 21](prisma.md). Which tool added the composite index on
    `report_tags`?

!!! example "Exercise 22.2: Load relations explicitly"

    Fetch one report without `relations` and log `report.author`. Then fetch it with
    `relations: { author: true, tags: true }`. Explain why the first value is `undefined` and what
    SQL the second call adds.

!!! example "Exercise 22.3: Break a unique constraint"

    Save two users with the same email. Catch the error and log `error.driverError.code`. Map
    `23505` to a NestJS `ConflictException`. Confirm the response does not contain the SQL or the
    email address.

!!! example "Exercise 22.4: Lock a row"

    In a transaction, load a draft report with `pessimistic_write`, change its status, and save it.
    Then open two `psql` sessions and try to update the same row from both. Which one waits? What
    happens when the first transaction commits?

!!! example "Exercise 22.5: Count the queries"

    Turn on `logging: ['query']` and call a list endpoint that loads 20 reports with their authors.
    Count the SQL statements. Then load the authors with one `In` query and count again. Record both
    numbers.

!!! example "Exercise 22.6: Revert a migration"

    Create a migration that adds a nullable `summary` column to `reports`. Run it, confirm the column
    exists with `psql`, then run `migration:revert`. Confirm the column is gone. Explain why the
    `down` method must be written even if you never expect to use it.

## Summary

- TypeORM maps decorated entity classes to tables and provides repositories and a query builder.
- The `DataSource` owns the connection and the entity metadata; NestJS creates one through
  `TypeOrmModule`.
- `synchronize: true` is a prototyping tool. Production uses migrations.
- `@Entity`, `@Column`, `@PrimaryGeneratedColumn` and `@CreateDateColumn` describe the table.
- `bigint` and `numeric` arrive as strings from the PostgreSQL driver; convert deliberately.
- `@JoinColumn` names the foreign key column; `@JoinTable` owns a many-to-many junction table.
- A one-to-one relation needs a unique foreign key, which TypeORM does not always add for you.
- Relations are not loaded by default. Use `relations` explicitly and avoid eager and lazy loading.
- `cascade` is application behaviour; `onDelete` is a database rule. Use both for different jobs.
- Repositories cover CRUD, filters, counts and offset pagination.
- The query builder covers joins, aggregates and tuple comparisons; bind every value.
- Migrations are classes with `up` and `down`. Read generated SQL before running it.
- Never edit an applied migration, and never run migrations from every replica.
- Use the transaction callback's `manager` for every query inside a transaction.
- Pessimistic locks work only inside a transaction; `onLocked: 'skip_locked'` supports job queues.
- A manually created query runner must be released in `finally`.
- PostgreSQL errors arrive as `QueryFailedError` with a SQLSTATE code; map `23505`, `23503` and
  `23502` to clear responses.
- Unit tests mock repositories with `getRepositoryToken`; integration tests use real migrations.
- Select only needed columns, count queries per endpoint and size the pool across all replicas.

## Related chapters

- Previous: [Prisma](prisma.md)
- Next: [Advanced Databases](advanced-database-engineering.md)
- Database fundamentals: [Databases](database-fundamentals.md)
- Providers and dependency injection: [Providers and DI](../nestjs/providers.md)
- DTO validation: [Validation](../nestjs/validation.md)
- Error handling and filters: [Error Handling](../nestjs/error-handling.md)
- Configuration and secrets: [Chapter 28](../infrastructure/configuration.md)
- Advanced queries, locks and pooling: [Advanced Databases](advanced-database-engineering.md)
- Testing: [Chapter 41](../testing/jest-nestjs.md)
- Production, backups and TLS: [Chapter 50](../advanced/production-deployment.md)
