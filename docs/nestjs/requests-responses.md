# Requests and Responses

An API has two boundaries. At the first boundary, a client sends data to the server. At the second,
the server sends a representation back. Most beginner bugs live at one of those boundaries:

- A query value is used as a string when the service expects a number.
- A list endpoint returns every row because nobody set a limit.
- A database entity is returned directly, including an internal note or password hash.
- A new API version changes a field name and breaks every existing client.

[Chapter 12](validation.md) covered request bodies and validation. This chapter covers the rest of the contract:
query parameters, pagination, filtering, sorting, response DTOs, status codes and versioning. The goal
is an API that is predictable for clients and safe for the code behind it.

## What you will learn

- How request DTOs differ from response DTOs
- How to validate and transform query strings
- How offset and cursor pagination work
- How to filter and sort without trusting the client
- How to shape a list response with metadata
- How to return status codes and headers deliberately
- How to version an API without breaking older clients
- How to avoid leaking database fields

## The words in this chapter

The table answers one question: what does each term mean when it appears in the endpoint examples?
Read the sections below it for the code.

| Word | Plain-English meaning |
|---|---|
| **Request DTO** | A class that describes and validates data coming into the server. |
| **Response DTO** | A class that describes the data the server sends back. |
| **Query string** | The part of a URL after `?`, such as `?page=2&limit=20`. |
| **Pagination** | Splitting a long list into smaller pages. |
| **Offset** | How many records to skip before returning a page. |
| **Cursor** | A marker that says where the next page starts. |
| **Filtering** | Returning only records that match a condition, such as a status. |
| **Sorting** | Choosing the order of records, such as newest first. |
| **Serialization** | Turning an object into the JSON sent in a response. |
| **Metadata** | Information about the data, such as the total number of records. |
| **API versioning** | Keeping more than one contract available while clients migrate. |
| **Content negotiation** | Choosing a response format from headers such as `Accept`. |
| **Idempotent** | Repeating the request has the same effect as sending it once. |

A request DTO protects the input boundary. A response DTO protects the output boundary. They are
separate classes because the client should not be able to set every field it can read.

## Feature map

| Area | What this chapter covers |
|---|---|
| Boundaries | An input DTO is not an output DTO |
| Query strings | Text arrives as text, so parse and bound it |
| Output | Response DTOs, serialization and excluded fields |
| Lists | Pagination, filtering and sorting |
| HTTP | Status codes, headers and versioning |
| Negotiation | Content type and response format |
| Testing | Status, headers and body shape |

## Two boundaries, two DTOs

The same word, `Report`, can mean three different things:

- A **database entity**: the row stored by Prisma or TypeORM.
- A **request DTO**: the fields a client may send when creating or updating a report.
- A **response DTO**: the fields a client may read.

Keeping them separate prevents accidental privilege. A create DTO should not have `id`, `ownerId` or
`createdAt` unless the client is genuinely allowed to set them. A response DTO should not have
`internalNotes` or `passwordHash`.

| Boundary | Class | Typical fields |
|---|---|---|
| Create request | `CreateReportDto` | `title`, `body`, `status` |
| Update request | `UpdateReportDto` | Optional `title`, `body`, `status` |
| List query | `ListReportsQueryDto` | `page`, `limit`, `search`, `sort`, `order` |
| Response | `ReportResponseDto` | `id`, `title`, `body`, `status`, `createdAt` |

A response DTO is not just a copy of the entity with fields removed by hand. It is the public contract.
Changing it is an API change, even if the database schema stays the same.

## Query strings are text

A URL has no types. In `GET /reports?page=2&limit=20`, both `2` and `20` arrive as strings. If the
controller annotates them as numbers without a pipe, TypeScript is being told a lie:

```ts title="src/reports/reports.controller.ts (unsafe fragment)"
@Get()
findAll(@Query('page') page: number) {
  return this.reports.findAll(page);
}
```

At runtime `page` is `"2"`. Arithmetic such as `page * 20` may accidentally work because JavaScript
coerces the string, but comparisons and database calls can behave differently. Use a query DTO and
the global `ValidationPipe` from [Chapter 12](validation.md).

```ts title="src/reports/dto/list-reports-query.dto.ts"
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ListReportsQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;

  @IsOptional()
  @IsIn(['createdAt', 'title'])
  sort: 'createdAt' | 'title' = 'createdAt';

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'desc';
}
```

- `@Type(() => Number)` converts `"2"` to `2` before validation. Without it, `@IsInt()` rejects the
  string.
- `page` and `limit` have defaults, so an empty query still produces a valid object.
- `@Min(1)` prevents page zero and negative pages.
- `@Max(100)` caps the page size. Never let a client ask for every row.
- `search` is optional and limited to 80 characters.
- `sort` is an allowlist. The service never receives an arbitrary field name.
- `order` is also an allowlist, so the client cannot inject SQL or a database-specific direction.

Use the whole query object in the controller:

```ts title="src/reports/reports.controller.ts"
import { Controller, Get, Query } from '@nestjs/common';
import { ListReportsQueryDto } from './dto/list-reports-query.dto';
import { ReportsService } from './reports.service';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  findAll(@Query() query: ListReportsQueryDto) {
    return this.reports.findAll(query);
  }
}
```

`@Query()` without a property name gives the pipe the entire query object. The pipe validates known
fields and, with `whitelist: true`, removes unknown ones. With `forbidNonWhitelisted: true`, an unknown
query key returns `400` instead of being silently ignored.

## Response DTOs

Returning an entity is convenient and dangerous. The entity may gain an internal field later, and
that field silently appears in the API. A response DTO makes the public fields explicit.

```ts title="src/reports/dto/report-response.dto.ts"
import { Exclude } from 'class-transformer';

export class ReportResponseDto {
  id!: string;
  title!: string;
  body!: string;
  status!: 'draft' | 'published';
  createdAt!: string;

  @Exclude()
  internalNotes!: string;
}
```

The `@Exclude()` decorator removes `internalNotes` when the object is serialized. [Chapter 12](validation.md) explains
the important condition: the value must be a class instance, not a plain object. If a repository
returns a plain record, convert it:

```ts title="src/reports/reports.service.ts (mapping fragment)"
import { plainToInstance } from 'class-transformer';
import { ReportResponseDto } from './dto/report-response.dto';

return plainToInstance(ReportResponseDto, report);
```

If the project uses `ClassSerializerInterceptor`, returning the class instance is enough. If it does
not, call `instanceToPlain` before returning or serialize in the controller. Pick one approach and
use it consistently. A response DTO that is never instantiated is only a TypeScript suggestion; it
does not hide anything at runtime.

## Pagination

A list endpoint needs a boundary. Without one, the database returns every row, the JSON response
grows without limit, and one client can exhaust memory or bandwidth. Pagination returns a fixed-size
page and metadata that tells the client what it received.

There are two common designs.

| Design | How it works | Strength | Weakness |
|---|---|---|---|
| Offset | Skip `(page - 1) * limit` rows. | Easy page numbers and total count. | Slow on deep pages and can skip or repeat rows when data changes. |
| Cursor | Start after a marker, usually an id or timestamp. | Stable while rows are inserted and efficient on large tables. | No simple page number or total count. |

Start with offset pagination when the product needs page numbers and the data is small. Use cursor
pagination for feeds, logs or large tables where new rows arrive constantly.

### Offset pagination

The pagination fragment below is a method inside `ReportsService`. It assumes an in-memory array
named `reports`, the query DTO above, and the response DTO from the previous section. A real database
query moves filtering, sorting and counting into the database.

```ts title="src/reports/reports.service.ts (pagination fragment)"
export type PageMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type PaginatedResponse<T> = {
  data: T[];
  meta: PageMeta;
};

findAll(query: ListReportsQueryDto): PaginatedResponse<ReportResponseDto> {
  const search = query.search?.toLowerCase();

  const filtered = search
    ? this.reports.filter((report) =>
        report.title.toLowerCase().includes(search),
      )
    : this.reports;

  const sorted = [...filtered].sort((left, right) => {
    const a = left[query.sort];
    const b = right[query.sort];
    const result = a.localeCompare(b);
    return query.order === 'asc' ? result : -result;
  });

  const total = sorted.length;
  const start = (query.page - 1) * query.limit;
  const page = sorted.slice(start, start + query.limit);

  return {
    data: page.map((report) =>
      plainToInstance(ReportResponseDto, report),
    ),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}
```

`PaginatedResponse<T>` is a generic type. `T` is the item type, so the same shape works for reports,
users or orders. `data` is the current page and `meta` describes the whole result set.

The service copies the filtered array with `[...filtered]` before sorting. `sort()` changes the array
in place; mutating the service's stored list would change the order for later requests, especially
when the list is shared as a singleton.

`start` is the offset. Page 1 starts at `0`, page 2 starts at `limit`, and so on. `slice` returns an
empty array when the page is past the end. That is usually better than a `404`: the collection exists,
but this page has no rows.

The total page count is `Math.ceil(total / limit)`. With 41 rows and a limit of 20, there are three
pages. With zero rows, `totalPages` is `0`.

In a real database, do not load every row and filter in JavaScript. Push the search, filter, order,
`skip` and `take` into the query. The metadata still needs a `count` query. [Chapter 21](../databases/prisma.md) shows the Prisma
version, and [Chapter 22](../databases/typeorm.md) shows the TypeORM version.

### The response shape

A list response looks like this:

```json
{
  "data": [
    {
      "id": "rep_01",
      "title": "Monthly report",
      "status": "published",
      "createdAt": "2026-12-01T10:20:00.000Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 41,
    "totalPages": 3
  }
}
```

The client should not have to infer the page size from the array length. Return the limit and total
explicitly. If the list is empty, return `data: []` and the real `total`, not `null`.

### Cursor pagination

A cursor is an opaque marker. It might be an id, a timestamp, or an encoded pair of both. The client
sends it back to ask for the next page.

```ts title="src/reports/dto/report-cursor-query.dto.ts"
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class ReportCursorQueryDto {
  @IsOptional()
  @IsString()
  cursor?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
```

```ts title="src/reports/reports.service.ts (cursor fragment)"
export type CursorPage<T> = {
  data: T[];
  nextCursor: string | null;
};

findPage(query: ReportCursorQueryDto): CursorPage<ReportResponseDto> {
  const start = query.cursor
    ? this.reports.findIndex((report) => report.id === query.cursor) + 1
    : 0;

  const page = this.reports.slice(start, start + query.limit);
  const nextCursor =
    page.length === query.limit ? page[page.length - 1].id : null;

  return {
    data: page.map((report) =>
      plainToInstance(ReportResponseDto, report),
    ),
    nextCursor,
  };
}
```

If the cursor is unknown, `findIndex` returns `-1` and the code starts at `0`. A real API should
validate that the cursor was issued by the server and reject a malformed value. Do not expose a raw
database offset as a cursor; it has the same skipping problem as offset pagination.

Cursor pagination usually sorts by a stable field, such as `createdAt` plus `id` as a tie breaker.
Returning only one id is not enough when many rows share the same timestamp. The exact query belongs
with the database chapter.

## Filtering and sorting

Filtering and sorting are part of the API contract. They are not a place to pass arbitrary objects to
the database.

- Use a DTO field for every supported filter.
- Use `@IsIn()` for statuses and sort fields.
- Use `@IsDateString()` for date bounds.
- Use `@Min()` and `@Max()` for ranges.
- Never build a query string by concatenating a client value.
- Never pass `sort` directly into raw SQL.

A status filter looks like this:

```ts title="src/reports/dto/list-reports-query.dto.ts (status filter)"
import { IsIn, IsOptional } from 'class-validator';

export type ReportStatus = 'draft' | 'published' | 'archived';

@IsOptional()
@IsIn(['draft', 'published', 'archived'])
status?: ReportStatus;
```

The service can then add an exact condition. A search term is different from a filter: it usually
matches several fields and needs a database index to stay fast. A leading wildcard such as `%term%`
may prevent an index from being used, so test the query plan when the table grows.

Sorting is also an allowlist:

```ts title="src/reports/reports.service.ts (sort fragment)"
const sortField = query.sort;
const direction = query.order === 'asc' ? 1 : -1;
const sorted = [...filtered].sort((left, right) =>
  left[sortField].localeCompare(right[sortField]) * direction,
);
```

The DTO already restricts `sortField` to `createdAt` or `title`. TypeScript knows that union, and the
service has no path for an arbitrary property name. In a database, use a mapping from the public sort
name to a column, for example `createdAt` to `created_at`. Do not pass the public string into SQL.

## Status codes and headers

A response is more than a JSON body. The status code and headers tell the client what happened and
what it can do next.

| Action | Common status | Notes |
|---|---|---|
| Read one record | `200 OK` | `404` when the record does not exist. |
| List records | `200 OK` | Empty list is still `200`, with `data: []`. |
| Create a record | `201 Created` | Add a `Location` header when the client can fetch it. |
| Full update | `200 OK` or `204 No Content` | `204` must not include a body. |
| Partial update | `200 OK` | Return the updated representation when useful. |
| Delete | `204 No Content` | No body. A second delete may return `404` or `204`. |
| Accepted for later work | `202 Accepted` | Return a job id or status URL. |
| Validation failure | `400 Bad Request` | Include field-level messages. |
| Missing authentication | `401 Unauthorized` | The client must authenticate. |
| Missing permission | `403 Forbidden` | The identity is known but not allowed. |
| Missing record | `404 Not Found` | The route or record does not exist. |

NestJS already chooses many defaults. `POST` returns `201`, `DELETE` returns `200` unless you set
`204`, and `GET` returns `200`. Use `@HttpCode()` when the default does not match the action:

```ts title="src/reports/reports.controller.ts (status fragment)"
@Delete(':id')
@HttpCode(204)
async remove(@Param('id') id: string) {
  await this.reports.remove(id);
}
```

A `204` response must not contain a JSON body. If the service returns a value, NestJS may still send
it unless the status handling is correct, so test the response with `curl -i` or an HTTP client.

For a created resource, a `Location` header points to the new representation. The value is dynamic, so
use the response object rather than a static `@Header()`:

```ts title="src/reports/reports.controller.ts (location fragment)"
@Post()
async create(
  @Body() body: CreateReportDto,
  @Res({ passthrough: true }) response: Response,
) {
  const report = await this.reports.create(body);
  response.location(`/reports/${report.id}`);
  return report;
}
```

`passthrough: true` keeps NestJS in control of sending the returned value. Without it, you must send
the response yourself. [Chapter 08](controllers.md) explains the tradeoff in more detail.

Pagination metadata can live in the body, in headers, or both. A body `meta` object is easy for JSON
clients to read. `X-Total-Count` is convenient for table components. A `Link` header can express
next and previous pages, but it adds parsing work. Choose one contract and document it. Do not return
`X-Total-Count` on one endpoint and `meta.total` on another without a reason.

## API versioning

An API is a promise. Once clients depend on a field name or a status code, changing it can break them.
Versioning lets you keep an old contract while a new one is adopted.

NestJS supports three common strategies:

| Type | Where the version lives | Example |
|---|---|---|
| URI | In the path | `/v1/reports` |
| Header | In a custom request header | `X-API-Version: 1` |
| Media type | In the `Accept` header | `application/vnd.book.v1+json` |

URI versioning is the easiest to see in logs and documentation. Header and media-type versioning keep
URLs stable, but they are harder to test by hand and easier to forget in a client.

Enable URI versioning in `main.ts`:

```ts title="src/main.ts (versioning fragment)"
import { VersioningType } from '@nestjs/common';

app.enableVersioning({
  type: VersioningType.URI,
  defaultVersion: '1',
});
```

Then assign versions to controllers or methods:

```ts title="src/reports/reports.controller.ts (version fragment)"
import { Controller, Get, Version } from '@nestjs/common';

@Controller('reports')
@Version('1')
export class ReportsController {
  @Get()
  findAll() {
    return [];
  }
}
```

With URI versioning, the route becomes `/v1/reports`. A second controller can serve `/v2/reports`
with a different response shape:

```ts title="src/reports/reports-v2.controller.ts"
import { Controller, Get, Version } from '@nestjs/common';

@Controller('reports')
@Version('2')
export class ReportsV2Controller {
  @Get()
  findAll() {
    return { items: [], page: { next: null } };
  }
}
```

Use `VERSION_NEUTRAL` for routes that should not be versioned, such as a health check:

```ts title="src/health/health.controller.ts"
import { Controller, Get, VERSION_NEUTRAL, Version } from '@nestjs/common';

@Controller('health')
@Version(VERSION_NEUTRAL)
export class HealthController {
  @Get()
  check() {
    return { status: 'ok' };
  }
}
```

Header versioning uses a named header:

```ts title="src/main.ts (header versioning)"
app.enableVersioning({
  type: VersioningType.HEADER,
  header: 'X-API-Version',
  defaultVersion: '1',
});
```

Media-type versioning uses the `Accept` header and a key:

```ts title="src/main.ts (media type versioning)"
app.enableVersioning({
  type: VersioningType.MEDIA_TYPE,
  key: 'v',
  defaultVersion: '1',
});
```

A client then sends `Accept: application/vnd.book.v1+json`. The exact vendor tree is your API's
contract; document it. Do not switch versioning styles after clients ship unless you keep the old
style working during migration.

Versioning is not a substitute for compatibility. Additive changes, such as a new response field,
usually do not need a new version. A renamed field, a changed type or a removed endpoint does. When a
version is deprecated, announce a date and return a `Deprecation` or `Sunset` header if your API
contract supports it.

## Serialization and content negotiation

`Accept` tells the server which representation the client prefers. Most JSON APIs simply return
`application/json` and do not need content negotiation. If an endpoint can return JSON and CSV, read
`Accept` and set `Vary: Accept` so caches do not mix the two representations.

NestJS serializes returned objects to JSON by default. Dates become ISO strings, `undefined` fields
disappear, and `null` remains. Decide which of those is part of the contract:

- Return `null` when a field exists but has no value.
- Omit a field when the client should not know it exists.
- Return an empty array for an empty collection.
- Do not return `"123"` for an id that is conceptually a string, or `123` for a string id.

For downloads and streams, `@Res({ passthrough: true })` or a streaming library is appropriate.
Chapters 35 and 36 cover streams and file downloads. For normal JSON, let NestJS serialize a
response DTO.

## A complete request and response

A client asks for page 2:

```http
GET /v1/reports?page=2&limit=20&status=published&sort=createdAt&order=desc
Accept: application/json
```

The pipeline does this:

1. The URI version selects the v1 controller.
2. `ValidationPipe` converts `page` and `limit` to numbers.
3. The DTO accepts `status`, `sort` and `order` only because they are decorated.
4. The controller passes the typed query to the service.
5. The service filters, sorts and slices the data.
6. The service maps each record to `ReportResponseDto`.
7. NestJS serializes the response and sends `200 OK`.

The response:

```json
{
  "data": [
    {
      "id": "rep_01",
      "title": "Monthly report",
      "status": "published",
      "createdAt": "2026-12-01T10:20:00.000Z"
    }
  ],
  "meta": {
    "page": 2,
    "limit": 20,
    "total": 41,
    "totalPages": 3
  }
}
```

If `page=0`, the DTO returns `400` before the service runs. If `limit=1000`, the `@Max(100)` rule
returns `400`. If the client asks for page 99, the response is `200` with `data: []` and the real
metadata. The collection is valid; the page is simply empty.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Returning an entity directly | Internal fields leak when the entity changes. | Return a response DTO. |
| No maximum page size | One request can load the whole table. | Add `@Max()` and a default limit. |
| Treating query values as numbers | `"2"` is used as a string. | Use `@Type(() => Number)`. |
| Accepting any sort field | A client can sort by a private column or inject SQL. | Use an `@IsIn()` allowlist and a column map. |
| Filtering in JavaScript after loading all rows | Memory and latency grow with the table. | Push filters and pagination into the database. |
| Returning `404` for an empty list | Clients think the collection is missing. | Return `200` with `data: []`. |
| Using `offset` for a live feed | Rows are skipped or repeated as data changes. | Use cursor pagination. |
| Forgetting `204` has no body | Clients receive an unexpected payload. | Return no content or use `200` with a body. |
| Adding a version for every small change | Clients face unnecessary migrations. | Version only breaking changes. |
| Using `@Res()` everywhere | NestJS serialization and interceptors are bypassed. | Return a value unless low-level control is required. |
| Returning a plain object with `@Exclude()` | The excluded field still appears. | Return a class instance or serialize manually. |

## Practice

!!! example "Exercise 13.1: Add a status filter"

    Add an optional `status` field to `ListReportsQueryDto`. Allow only `draft`, `published` and
    `archived`. Filter the service results before pagination, and test an invalid status. What status
    code does the client receive?

!!! example "Exercise 13.2: Design a cursor page"

    Change the list endpoint to return `nextCursor` instead of `page` and `total`. Use the last id in
    the page as the cursor. Explain one case where this cursor is ambiguous and how adding
    `createdAt` fixes it.

!!! example "Exercise 13.3: Add a second API version"

    Create a v2 list response with `items` instead of `data`. Enable URI versioning and request
    `/v2/reports`. Keep `/v1/reports` working. Which fields changed, and why is that a breaking
    change?

## Summary

- Request DTOs validate input. Response DTOs define the public output and hide internal fields.
- Query values arrive as text. Convert them with `@Type` and validate them with `class-validator`.
- Use offset pagination for page numbers and cursor pagination for large or changing collections.
- Always cap `limit`, validate filters and sort only by allowlisted fields.
- Return metadata with a list, and return `200` with an empty array when a page has no rows.
- Choose status codes deliberately. `204` has no body, and `201` can include `Location`.
- Version only breaking contracts. NestJS supports URI, header and media-type versioning.
- Serialize a response DTO, not a raw entity. `@Exclude()` only protects a class instance.

## Related chapters

- Previous: [Validation](validation.md)
- Next: [Error Handling](error-handling.md)
- Controllers and routes: [Controllers](controllers.md)
- Validation and transformation: [Validation](validation.md)
- Error contracts: [Error Handling](error-handling.md)
- Database queries and pagination: Chapters 21 and 22
- Streams: [Chapter 35](../realtime/streaming.md)
- File uploads and downloads: [Chapter 36](../realtime/file-uploads.md)
