# Pipes

A pipe is a small class that runs on a value before it reaches a controller method. It either
transforms the value or rejects it. NestJS uses pipes for query conversion, UUID checks, enum checks
and DTO validation.

[Chapter 12](validation.md) used `ValidationPipe` to validate bodies. This chapter looks at the pipe mechanism itself:
where pipes run, how built-in pipes work, and how to write one that produces a useful error.

## What you will learn

- What `PipeTransform` does
- When a pipe transforms and when it validates
- How to use the built-in parsing pipes
- How to combine `DefaultValuePipe` with a parser
- How to write a custom pipe
- How pipe scope affects execution
- How to test a pipe without an HTTP server

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Pipe** | A class that transforms or validates a value before the handler receives it. |
| **Transform** | Convert a value from one representation to another. |
| **Validate** | Reject a value that does not satisfy a rule. |
| **Metadata** | Information about the value, such as whether it came from the body or a param. |
| **Metatype** | The runtime class of the expected value, when one exists. |
| **Parameter-level pipe** | A pipe attached to one argument with a decorator. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Contract | `transform`, `ArgumentMetadata` and what a pipe returns |
| Built-ins | Number, UUID, enum, boolean, default value and file pipes |
| Inputs | Route params, query strings, bodies, arrays and files |
| Custom | Parsing and validating with your own pipe |
| Scope | Global, controller, route and parameter |
| Validation | How `ValidationPipe` relates to the pipes in this chapter |
| Testing | Unit tests and the status code a bad value returns |

## The pipe contract

Every pipe implements `PipeTransform`:

```ts title="src/common/pipes/trim.pipe.ts"
import { Injectable, PipeTransform } from '@nestjs/common';

@Injectable()
export class TrimPipe implements PipeTransform {
  transform(value: unknown): unknown {
    return typeof value === 'string' ? value.trim() : value;
  }
}
```

The interface has one required method:

```ts
transform(value: any, metadata: ArgumentMetadata): any;
```

`value` is the raw argument. `metadata` describes where it came from:

```ts
export interface ArgumentMetadata {
  type: 'body' | 'query' | 'param' | 'custom';
  metatype?: Type<unknown>;
  data?: string;
}
```

- `type` is `body`, `query`, `param` or `custom`.
- `metatype` is the class NestJS expects, such as `CreateReportDto`.
- `data` is the property name passed to the decorator, such as `'id'`.

A pipe can be synchronous or asynchronous. If it returns a promise, NestJS awaits it before calling
the handler. A pipe can also throw an `HttpException`; that stops the request and the exception filter
from [Chapter 14](error-handling.md) writes the response.

The return value replaces the original argument. A pipe that returns `undefined` hands `undefined` to
the controller, even if the original value was valid. Always return a value when the pipe is meant to
transform.

## Built-in pipes

NestJS includes pipes for common parsing tasks.

| Pipe | Input | Output | Example |
|---|---|---|---|
| `ValidationPipe` | Object | Validated class instance | `@Body() body: CreateDto` |
| `ParseIntPipe` | String | Integer | `@Param('id', ParseIntPipe)` |
| `ParseFloatPipe` | String | Float | `@Query('price', ParseFloatPipe)` |
| `ParseBoolPipe` | String | Boolean | `@Query('active', ParseBoolPipe)` |
| `ParseArrayPipe` | Array | Typed array | `@Body(new ParseArrayPipe({ items: ItemDto }))` |
| `ParseUUIDPipe` | String | UUID string | `@Param('id', ParseUUIDPipe)` |
| `ParseEnumPipe` | String | Enum member | `@Query('status', new ParseEnumPipe(Status))` |
| `DefaultValuePipe` | Missing value | Default value | `@Query('page', new DefaultValuePipe(1))` |
| `ParseFilePipe` | Uploaded file | Validated file | [Chapter 36](../realtime/file-uploads.md) |

The parsing pipes reject invalid input with `400 Bad Request`. They do not silently convert `"abc"`
to `NaN`.

## Parsing route parameters

A URL parameter is always text. Use `ParseIntPipe` or `ParseUUIDPipe` instead of trusting the type
annotation.

```ts title="src/reports/reports.controller.ts (fragment)"
import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';

@Get(':id')
findOne(@Param('id', ParseUUIDPipe) id: string) {
  return this.reports.findOne(id);
}
```

`ParseUUIDPipe` accepts a valid UUID string and rejects `123` or `not-a-uuid`. It can also require a
specific UUID version:

```ts title="src/reports/reports.controller.ts (fragment)"
@Param('id', new ParseUUIDPipe({ version: '4' })) id: string
```

A numeric id uses `ParseIntPipe`:

```ts title="src/orders/orders.controller.ts (fragment)"
@Get(':id')
findOne(@Param('id', ParseIntPipe) id: number) {
  return this.orders.findOne(id);
}
```

The controller receives a real number, not a string. If the client sends `abc`, the request never
reaches the service.

## Query defaults

An optional query parameter often needs a default. `DefaultValuePipe` runs before the parser when
you list them in order:

```ts title="src/reports/reports.controller.ts (fragment)"
import {
  Controller,
  DefaultValuePipe,
  Get,
  ParseIntPipe,
  Query,
} from '@nestjs/common';

@Get()
findAll(
  @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
  @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
) {
  return this.reports.findAll({ page, limit });
}
```

Order matters. If `ParseIntPipe` runs first on a missing value, it rejects the request before the
default can be applied. For a larger query object, prefer the query DTO and `ValidationPipe` from
[Chapter 13](requests-responses.md); it gives one error response with all field problems.

`ParseBoolPipe` accepts the strings `'true'` and `'false'`. It does not treat `'1'`, `'yes'` or
`'on'` as true. If the client needs those forms, write a custom pipe or transform the field
explicitly.

## Enums

`ParseEnumPipe` checks that a query value belongs to an enum:

```ts title="src/reports/reports.controller.ts (fragment)"
import { ParseEnumPipe, Query } from '@nestjs/common';

enum ReportStatus {
  Draft = 'draft',
  Published = 'published',
  Archived = 'archived',
}

@Get()
findAll(
  @Query('status', new ParseEnumPipe(ReportStatus))
  status?: ReportStatus,
) {
  return this.reports.findAll({ status });
}
```

A missing `status` is still an issue: `ParseEnumPipe` receives `undefined` if the parameter is absent.
Use `@IsOptional()` in a DTO when the filter is optional, or provide a default before the enum pipe.
Do not make an optional filter accidentally required.

## Arrays and files

`ParseArrayPipe` turns a repeated query value or a JSON array into a typed array. It can split a
comma-separated query value and convert each item:

```ts title="src/reports/reports.controller.ts (fragment)"
import { ParseArrayPipe, Query } from '@nestjs/common';

@Get('by-ids')
findByIds(
  @Query('ids', new ParseArrayPipe({ items: Number, separator: ',' }))
  ids: number[],
) {
  return this.reports.findByIds(ids);
}
```

For a JSON body containing an array of objects, pass the DTO class as the item type:

```ts title="src/reports/reports.controller.ts (fragment)"
import { Body, ParseArrayPipe, Post } from '@nestjs/common';
import { CreateReportDto } from './dto/create-report.dto';

@Post('bulk')
createMany(
  @Body(new ParseArrayPipe({ items: CreateReportDto }))
  reports: CreateReportDto[],
) {
  return this.reports.createMany(reports);
}
```

`ParseArrayPipe` handles the array shape, converts each item and runs validation for the item DTO.
Keep `ValidationPipe` enabled globally for ordinary bodies and query DTOs; the array pipe handles
this top-level array case. An empty array is a valid array, so decide in the service whether the
operation should reject it.

`ParseFilePipe` is the file equivalent. It checks file size, type and required status, and it works
with the upload fields from [Chapter 36](../realtime/file-uploads.md). File validation belongs with the upload endpoint because the
allowed types and size depend on the product, not on every route.

## Custom pipes

A custom pipe is useful when the transformation is reused and the error message should be specific.
This pipe parses an ISO date:

```ts title="src/common/pipes/parse-date.pipe.ts"
import {
  BadRequestException,
  Injectable,
  PipeTransform,
} from '@nestjs/common';

@Injectable()
export class ParseDatePipe implements PipeTransform<string, Date> {
  transform(value: string): Date {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(
        'The date must be a valid ISO date, such as 2026-12-01',
      );
    }

    return date;
  }
}
```

Use it on a query parameter:

```ts title="src/reports/reports.controller.ts (fragment)"
@Get('since/:date')
findSince(@Param('date', ParseDatePipe) date: Date) {
  return this.reports.findSince(date);
}
```

A pipe should do one job. If it both parses a date and checks that it is in the future, the name and
the error contract become unclear. Put business rules in the service or in a validator with a clear
name.

A pipe that depends on a service can use constructor injection:

```ts title="src/common/pipes/validate-project.pipe.ts"
import {
  Injectable,
  NotFoundException,
  PipeTransform,
} from '@nestjs/common';
import { ProjectsService } from '../../projects/projects.service';

@Injectable()
export class ValidateProjectPipe implements PipeTransform<string, string> {
  constructor(private readonly projects: ProjectsService) {}

  async transform(value: string): Promise<string> {
    const project = await this.projects.findById(value);

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    return value;
  }
}
```

This is a guard-shaped decision in a pipe. It works for a path parameter, but authorization and
access checks usually belong in a guard. A pipe should not become a second controller.

## Pipe scope

Pipes can be attached at four levels:

```ts title="src/reports/reports.controller.ts (fragment)"
@UsePipes(new TrimPipe())
@Controller('reports')
export class ReportsController {
  @Post()
  @UsePipes(new ValidationPipe({ whitelist: true }))
  create(@Body() body: CreateReportDto) {
    return this.reports.create(body);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.findOne(id);
  }
}
```

- A parameter-level pipe applies to one argument.
- A method-level pipe applies to every argument of one handler.
- A controller-level pipe applies to every handler in the controller.
- A global pipe applies to the whole application.

Pipes run from the broadest scope to the narrowest, ending with parameter-level pipes. If two pipes
both transform a value, the later result is what the controller receives. This is why a trimming pipe
should run before validation, not after it.

Register a global pipe with dependency injection:

```ts title="src/app.module.ts (fragment)"
import { Module, ValidationPipe } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';

@Module({
  providers: [
    {
      provide: APP_PIPE,
      useFactory: () =>
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
        }),
    },
  ],
})
export class AppModule {}
```

`useFactory` lets you pass options. `useClass: ValidationPipe` constructs the pipe with no options.
The alternative is `app.useGlobalPipes(new ValidationPipe(...))` in `main.ts`. With `APP_PIPE`, the
pipe is part of the module context and can inject dependencies if it has any.

## ValidationPipe is a pipe

`ValidationPipe` is not a special framework feature separate from pipes. It implements
`PipeTransform`, reads the DTO metatype, validates the object with `class-validator`, and returns a
transformed class instance when `transform: true`.

That means its scope rules are the same as any other pipe:

```ts title="src/reports/reports.controller.ts (fragment)"
@Post()
create(
  @Body(new ValidationPipe({ whitelist: true }))
  body: CreateReportDto,
) {
  return this.reports.create(body);
}
```

Use a global validation pipe for consistent behaviour. Use a local pipe only when one endpoint needs
different options, and document why. Two different whitelist policies in one API are a source of
security bugs.

[Chapter 12](validation.md) covers nested DTOs, `@Type`, `@Transform`, custom validators and serialization.

## Testing a pipe

A pipe is a class with a `transform` method, so it can be tested without HTTP:

```ts title="test/parse-date.pipe.spec.ts"
import { BadRequestException } from '@nestjs/common';
import { ParseDatePipe } from '../src/common/pipes/parse-date.pipe';

describe('ParseDatePipe', () => {
  const pipe = new ParseDatePipe();

  it('parses an ISO date', () => {
    const result = pipe.transform('2026-12-01T10:00:00.000Z');
    expect(result).toBeInstanceOf(Date);
  });

  it('rejects an invalid date', () => {
    expect(() => pipe.transform('not-a-date')).toThrow(BadRequestException);
  });
});
```

Test the boundary values: empty string, whitespace, a valid value, an invalid value and a value that
is technically valid but outside the allowed range. If the pipe depends on a service, pass a mock in
the constructor.

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Annotating a param as `number` without a pipe | The runtime value is a string. | Use `ParseIntPipe` or a DTO. |
| Putting `ParseIntPipe` before `DefaultValuePipe` | A missing value becomes a `400`. | Put the default first. |
| Returning `undefined` from a transform | The controller receives no value. | Return the original or transformed value. |
| Using `ParseBoolPipe` for `1` or `yes` | The request is rejected. | Normalize the input or write a custom pipe. |
| Validating a whole body with a local pipe only | Other endpoints skip validation. | Use a global `ValidationPipe`. |
| Throwing a plain `Error` in a pipe | The client receives `500`. | Throw `BadRequestException` or another `HttpException`. |
| Doing authorization in a pipe | The guard layer is bypassed. | Use a guard. |
| Transforming after validation | Rules see the untrimmed value. | Order transforms before validation. |
| Forgetting `transform: true` | DTO values may remain strings. | Enable it in the global pipe. |
| Testing only the happy path | Invalid input reaches the service. | Test rejection and boundary values. |

## Practice

!!! example "Exercise 16.1: Parse a positive integer"

    Create a pipe that accepts a string, converts it to an integer, and rejects zero or negative
    values. Use it on `GET /reports/:page`. Compare it with `ParseIntPipe` plus a DTO rule.

!!! example "Exercise 16.2: Trim before validating"

    Add a `TrimPipe` before a `ValidationPipe` on a body field. Send a title containing only spaces.
    Does the validation fail? Explain why order matters.

!!! example "Exercise 16.3: Optional enum filter"

    Add an optional `status` query filter. It should accept `draft`, `published` or `archived`, and
    be absent when the client sends nothing. Build it with a DTO and explain why a bare
    `ParseEnumPipe` is awkward here.

## Summary

- A pipe transforms or validates one value before the handler receives it.
- Built-in parsers turn URL text into numbers, booleans, enums and UUIDs.
- `DefaultValuePipe` must run before a parser that rejects missing values.
- Custom pipes should do one job and throw HTTP exceptions for bad input.
- Pipes can be parameter, method, controller or global scoped.
- `ValidationPipe` is a pipe, and its scope follows the same rules.
- Test both successful transformation and rejection.

## Related chapters

- Previous: [Middleware](middleware.md)
- Next: [Guards](guards.md)
- Validation and transformation: [Validation](validation.md)
- Query DTOs: [Requests and Responses](requests-responses.md)
- Request lifecycle: [Request Lifecycle](lifecycle.md)
