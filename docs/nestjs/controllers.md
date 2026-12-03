# Controllers

A **controller** is the front door of a feature. It receives an HTTP request (HTTP is the format
browsers and servers use to exchange messages), reads the input, asks a service (a class that holds
the business rules) to do the real work, and returns a response. A **route** is the rule that
connects a request to one controller method.

This chapter builds a complete users API (a set of routes a server offers) with list, search, detail,
create and delete endpoints. It also explains the request pieces that beginners usually meet without
warning: parameters, query strings, bodies, headers and status codes.

## What you will learn

- What a controller and a route are
- How `@Controller()` and `@Get()` build a route table
- How to read route parameters, query strings and request bodies
- Why every value from a URL starts as text
- How to return JSON (a text format for data) and choose a status code
- How to design clean REST routes (resource-oriented routes), including wildcard routes
- How to redirect an old route with `@Redirect()`
- How to report a missing record with `NotFoundException`

## The words in this chapter

**HTTP** is the agreed format that browsers and servers use to exchange requests and responses. An
**API** is the set of routes a server offers. **JSON** (JavaScript Object Notation) is a text format
for data. The table defines the other words used in this chapter:

| Word | Plain-English meaning |
|---|---|
| **Request** | A message from a client (the program asking) to a server (the program answering). |
| **Response** | The message the server sends back. |
| **HTTP method** | The verb of a request, such as `GET`, `POST`, `PATCH` or `DELETE`. |
| **URL** | The full address of a resource, such as `http://localhost:3000/users/42`. |
| **Path** | The part of a URL after the domain (the site name), such as `/users/42`. |
| **Route** | A method plus a path, such as `GET /users/42`. |
| **Handler** | The controller method that runs for a route. |
| **Endpoint** | A route that an API makes available to clients. |
| **Parameter** | A value written inside the path, such as `42` in `/users/42`. |
| **Query string** | Text after `?` in a URL, such as `?page=2&limit=10`. |
| **Body** | Data sent with a request, usually JSON. |
| **Header** | Extra information about a request, such as its content type. |
| **Status code** | A number that says how the request ended, such as `200` or `404`. |
| **DTO** | A data transfer object: a class that describes the shape of request data. |
| **API** | The set of routes a server offers to clients. |
| **Pipe** | Code that transforms or validates a value before the handler receives it. |
| **Prefix** | Text added in front of every route in a controller. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Routing | Methods, paths, status codes, wildcards, redirects |
| Input | Path, query, body and headers |
| Output | Return values, response objects, headers, serialization |
| Errors | Missing records and HTTP exceptions |
| Design | Resource naming, nesting, idempotency |
| Testing | Requests, status codes and response bodies |

## The smallest useful controller

Start with one route that returns a list of users. The controller depends on a service, which holds
the data and the rules:

```ts title="src/users/users.service.ts"
import { Injectable } from '@nestjs/common';

export type User = {
  id: number;
  name: string;
  email: string;
};

@Injectable()
export class UsersService {
  private readonly users: User[] = [
    { id: 1, name: 'Ada', email: 'ada@example.com' },
    { id: 2, name: 'Grace', email: 'grace@example.com' },
  ];

  findAll(): User[] {
    return this.users;
  }
}
```

```ts title="src/users/users.controller.ts"
import { Controller, Get } from '@nestjs/common';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  findAll() {
    return this.usersService.findAll();
  }
}
```

```ts title="src/users/users.module.ts"
import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
```

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { UsersModule } from './users/users.module';

@Module({
  imports: [UsersModule],
})
export class AppModule {}
```

```ts title="src/main.ts"
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}

void bootstrap();
```

`void bootstrap();` means "start this asynchronous function, and deliberately ignore the promise (a
value that arrives later) it returns". Without `void`, some linters (tools that check code for likely
mistakes) warn that a promise is not handled.

The controller's `constructor` is the function that runs when NestJS creates the controller. Listing
`UsersService` as a parameter is how the controller asks NestJS to provide one. This is
**dependency injection**: the class declares what it needs, and the framework supplies it.

Start the app with `npm run start:dev`. `npm` is the package manager installed with Node.js; it runs
the saved command `start:dev` from `package.json`. Then send a request:

```bash
curl http://localhost:3000/users
```

**curl** is a command-line tool for sending HTTP requests. The response is:

```json
[
  { "id": 1, "name": "Ada", "email": "ada@example.com" },
  { "id": 2, "name": "Grace", "email": "grace@example.com" }
]
```

Returning an array is enough. NestJS converts it to JSON and sets
`Content-Type: application/json`. To **serialize** means to turn an object into text that can travel
over the network.

## How a route is built

Two decorators create the route above:

- `@Controller('users')` marks the class as a controller and sets a **prefix**. Every route in this
  class starts with `/users`.
- `@Get()` marks `findAll` as the handler for a `GET` request to the prefix itself.

Together they produce `GET /users`. Change the prefix to `@Controller('accounts')` and the same
method answers `GET /accounts`. Change `@Get()` to `@Post()` and it answers `POST /users` instead.

A **decorator** is a function written with `@` that attaches metadata (extra information about the
code) to a class or method. NestJS reads that metadata at startup and builds a route table:

| Method | Path | Handler |
|---|---|---|
| `GET` | `/users` | `UsersController.findAll` |
| `GET` | `/users/:id` | `UsersController.findOne` |
| `POST` | `/users` | `UsersController.create` |

The **router** (the part of NestJS that matches requests to routes) compares an incoming method and
path with this table. The first match wins, which becomes important when one route contains a
parameter.

## Reading a value from the path

A path such as `/users/42` contains a **route parameter**: the `42` is a value chosen by the client.
Declare it with `:id` and read it with `@Param()`:

```ts title="src/users/users.controller.ts"
import { Controller, Get, Param } from '@nestjs/common';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.usersService.findOne(id);
  }
}
```

`@Param('id')` means "give me the part of the path named `id`". Without the argument, `@Param()`
returns an object containing every parameter.

There is a trap: **`id` is a string**, not a number. A URL is text, so `42` arrives as `"42"`. If the
service compares `user.id === id`, it compares a number with a string and never matches. Convert it:

```ts title="src/users/users.controller.ts"
@Get(':id')
findOne(@Param('id', ParseIntPipe) id: number) {
  return this.usersService.findOne(id);
}
```

`ParseIntPipe` is a **pipe**: code that runs before the handler and changes the value. It converts
`"42"` to `42`. If the text is not a number, it throws a `400 Bad Request` automatically. That is
better than letting `NaN` (Not a Number) travel deeper into the application.

Add the import:

```ts
import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
```

## Reading a query string

A **query string** starts after `?` and contains named values:

```text
GET /users?page=2&limit=10
```

Declare it with `@Query()`:

```ts title="src/users/users.controller.ts"
@Get()
findAll(
  @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
  @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
) {
  return this.usersService.findAll(page, limit);
}
```

Read the decorators from left to right:

1. `@Query('page')` reads the text named `page`.
2. `DefaultValuePipe(1)` replaces a missing value with `1`. Without it, a missing query value is
   `undefined`, and `ParseIntPipe` would reject it.
3. `ParseIntPipe` converts the text to a number.

Pipes can be chained, and they run in the order written. The service can now use numbers:

```ts title="src/users/users.service.ts"
findAll(page: number, limit: number): User[] {
  const start = (page - 1) * limit;
  return this.users.slice(start, start + limit);
}
```

This is **pagination**: splitting a long list into smaller pages. `page=1` returns the first `limit`
items, `page=2` returns the next ones. Always cap `limit` in real code, otherwise a client can ask
for a million rows.

A query value is also text. `page=2` arrives as `"2"`, which is why the pipe is needed here too.

## Reading a request body

`POST` and `PATCH` requests usually carry data in the **body**. A body is not part of the URL. It is
sent after the headers, usually as JSON.

First describe the expected shape with a DTO:

```ts title="src/users/create-user.dto.ts"
export class CreateUserDto {
  name!: string;
  email!: string;
}
```

`!` is a TypeScript (JavaScript with type labels) **definite assignment assertion**. It tells the
compiler "this property will be filled in later, do not complain that it has no initializer". NestJS
does not create this object from the class. The **body parser** (middleware, meaning code that runs
before the controller, which reads the raw request body and turns it into an object) produces a
**plain object**, meaning a value written with `{}`. TypeScript trusts your declared type. That is
why a DTO alone does not make input safe. [Chapter 12](validation.md) adds runtime validation with
`class-validator` and `class-transformer`.

Read the body with `@Body()`:

```ts title="src/users/users.controller.ts"
@Post()
create(@Body() dto: CreateUserDto) {
  return this.usersService.create(dto);
}
```

The service can now create a record:

```ts title="src/users/users.service.ts"
private nextId = 3;

create(dto: CreateUserDto): User {
  const user: User = {
    id: this.nextId,
    name: dto.name,
    email: dto.email,
  };

  this.nextId += 1;
  this.users.push(user);
  return user;
}
```

The service copies only `name` and `email` from the DTO. It does not spread the whole body. If a
client sent an extra field such as `isAdmin`, spreading would copy it into the stored object.
Copying known fields is a simple defence against unexpected input. The result is a `User` with an
`id` added.

Send a request with curl:

```bash
curl -X POST http://localhost:3000/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Lin","email":"lin@example.com"}'
```

- `-X POST` chooses the HTTP method.
- `-H` adds a request header. `Content-Type: application/json` tells the server how to read the body.
- `-d` sends the body.

NestJS replies with status `201 Created` by default for `POST`, and with the created object:

```json
{ "id": 3, "name": "Lin", "email": "lin@example.com" }
```

## Reading a header

A **header** is a named piece of extra information about a request. `Content-Type` is one example.
Authentication usually arrives in an `Authorization` header. A separate controller can read one
header like this:

```ts
import { Controller, Get, Headers } from '@nestjs/common';

@Controller('users')
export class UsersController {
  @Get('agent')
  agent(@Headers('user-agent') userAgent?: string) {
    return { userAgent: userAgent ?? 'unknown' };
  }
}
```

`@Headers('user-agent')` reads one header. Without an argument, `@Headers()` returns all headers as
an object. Header names are case-insensitive, so `User-Agent` and `user-agent` are the same header.

Do not build authentication (proving who a user is) from a header by hand in every controller.
[Chapter 17](guards.md) shows guards (checks that decide whether a request may continue), which centralise that
check.

## Returning a response

NestJS has three common ways to answer:

1. **Return a value.** NestJS serializes it to JSON and sends status `200`, except for `POST`, which
   defaults to `201`.
2. **Return a value and set the status.** Use `@HttpCode()`.
3. **Use the response object directly.** Use `@Res()`, but only when you need low-level control.

The first option is the right default. It keeps the handler small and testable.

### Choosing a status code

A **status code** is a three-digit number that summarises the result. These are the ones you will use
most:

| Code | Name | When to use it |
|---|---|---|
| `200` | OK | A normal successful read or update |
| `201` | Created | A new resource (a thing the API manages) was created |
| `204` | No Content | Success, but there is nothing to return |
| `400` | Bad Request | The input is malformed, such as `id=abc` |
| `401` | Unauthorized | The client is not signed in |
| `403` | Forbidden | The client is signed in but not allowed |
| `404` | Not Found | The resource does not exist |
| `409` | Conflict | The request clashes with current state, such as a duplicate email |
| `422` | Unprocessable Entity | The input is well formed but fails business rules |
| `500` | Internal Server Error | The server has a bug |

`401` and `403` are easy to confuse. `401` means "I do not know who you are". `403` means "I know who
you are, and you still may not do this".

For a delete endpoint with no response body, use `204`:

```ts
import { Delete, HttpCode, HttpStatus, Param, ParseIntPipe } from '@nestjs/common';

@Delete(':id')
@HttpCode(HttpStatus.NO_CONTENT)
remove(@Param('id', ParseIntPipe) id: number): void {
  this.usersService.remove(id);
}
```

`HttpStatus` is a set of named constants, each holding a status number. `HttpStatus.NO_CONTENT` is
clearer than the number `204`, and it is harder to mistype.

### Setting a header

```ts
import { Get, Header } from '@nestjs/common';

@Get(':id')
@Header('Cache-Control', 'no-store')
findOne(@Param('id', ParseIntPipe) id: number) {
  return this.usersService.findOne(id);
}
```

`Cache-Control: no-store` tells browsers and proxies (servers that forward requests) not to keep a
copy in a cache (a stored copy reused later). User data should not be stored in a shared cache.

### Redirecting

A **redirect** tells the client to request a different URL. Use `@Redirect()` when a route has moved
and old links must keep working:

```ts title="src/users/users.controller.ts (redirect route)"
import { Controller, Get, Query, Redirect } from '@nestjs/common';

@Controller('users')
export class UsersController {
  @Get('legacy')
  @Redirect('/users', 308)
  legacyUsers() {
    return undefined;
  }
}
```

`@Redirect()` takes a URL and a status code. The default is `302 Found`; `308 Permanent Redirect`
preserves the HTTP method, so a `POST` stays a `POST`. `301 Moved Permanently` is also common, but
some clients turn a `POST` into a `GET` after a `301`.

The target can depend on the request. Return an object with `url` and, optionally, `statusCode`:

```ts title="src/users/users.controller.ts (dynamic redirect)"
@Get('docs')
@Redirect('https://docs.nestjs.com', 302)
getDocs(@Query('version') version?: string) {
  if (version === '5') {
    return { url: 'https://docs.nestjs.com/v5/' };
  }

  return undefined;
}
```

A returned object overrides the arguments passed to `@Redirect()`. Keep the decorator arguments as
the normal destination, and return an object only for the exceptional case.

### Using `@Res()`

`@Res()` gives you the underlying response object. NestJS then stops sending the return value for
you, so you must call `res.json()` or `res.send()` yourself:

```ts
import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';

@Controller('health')
export class HealthController {
  @Get()
  check(@Res() response: Response) {
    response.status(200).json({ status: 'ok' });
  }
}
```

This works, but it couples the controller to Express, the default HTTP library that NestJS uses.
Prefer returning a value. If you only need to
set a header and still return a value, use `@Res({ passthrough: true })`. If you need to stream a
file (send it gradually) or set a cookie (a small value stored by the browser), using the response
object can be justified.

## Reporting a missing record

Returning `null` with status `200` tells the client "everything worked, here is nothing", which is
misleading. A missing record (one stored item) is a `404`.

NestJS has built-in **exceptions** for common cases. An exception is an error object that interrupts
the handler. NestJS catches it with an **exception filter** and turns it into a JSON response:

```ts title="src/users/users.service.ts"
import { Injectable, NotFoundException } from '@nestjs/common';

findOne(id: number): User {
  const user = this.users.find((item) => item.id === id);

  if (!user) {
    throw new NotFoundException(`User ${id} was not found`);
  }

  return user;
}
```

The response is:

```json
{
  "statusCode": 404,
  "message": "User 99 was not found",
  "error": "Not Found"
}
```

The same `NotFoundException` works for delete:

```ts title="src/users/users.service.ts"
remove(id: number): void {
  const index = this.users.findIndex((user) => user.id === id);

  if (index === -1) {
    throw new NotFoundException(`User ${id} was not found`);
  }

  this.users.splice(index, 1);
}
```

Throwing in the service keeps the rule in one place. The controller stays a thin translation layer.
The returned JSON fields have clear jobs: `statusCode` repeats the HTTP status, `message` explains
the problem to the caller, and `error` gives a short category name. NestJS's default exception
handling creates this response from the thrown `NotFoundException`.

The delete method first searches for the user's array position with `findIndex`. It returns `-1` if
there is no match, so the service throws the same 404 exception. Otherwise `splice(index, 1)` removes
one item from that position.

## Designing routes that make sense

A **REST API** organises routes around resources, which are the things the API manages, such as
users or orders. Use nouns, not verbs, and let the HTTP method carry the action:

| Route | Meaning |
|---|---|
| `GET /users` | List users |
| `GET /users/42` | Read one user |
| `POST /users` | Create a user |
| `PATCH /users/42` | Change part of a user |
| `DELETE /users/42` | Delete a user |

Avoid routes such as `POST /createUser` or `GET /getAllUsers`. The method already says what happens,
and the path should name the thing.

### Wildcard routes

A wildcard matches part of a path without naming every value. The `*` character matches any
characters after a prefix:

```ts title="src/files/files.controller.ts"
import { Controller, Get } from '@nestjs/common';

@Controller('files')
export class FilesController {
  @Get('*')
  findFile() {
    return { found: true };
  }
}
```

This route matches `/files/`, `/files/report.pdf` and `/files/2026/report.pdf`. Use it for a
fallback or a proxy-style route, not for normal resources. A route such as `GET /files/:name` is
clearer when the value is a single segment.

The syntax depends on the HTTP adapter. NestJS keeps the plain `*` working on Express through a
compatibility layer, even though Express 5 itself requires a named wildcard such as `*splat`. A
wildcard in the middle of a path, such as `ab{*splat}cd`, works on Express but not on Fastify. When
the route must work on both adapters, prefer a parameter or a controller class.

### Route order matters

The router checks routes in the order they are declared. If `@Get(':id')` comes before
`@Get('search')`, a request to `/users/search` matches `:id` with the text `"search"` and
`ParseIntPipe` returns `400`. Declare specific routes first:

```ts
@Get('search')
search(@Query('name') name = '') {
  return this.usersService.search(name);
}

@Get(':id')
findOne(@Param('id', ParseIntPipe) id: number) {
  return this.usersService.findOne(id);
}
```

The same rule applies to `@Get('me')` or any other fixed path that could be mistaken for an id.

## The complete users controller

Here is the full controller with every endpoint from this chapter. Its imports name the NestJS
decorators and pipes used below, while the local imports provide the DTO and service types. The
controller itself only reads request data, applies conversions and delegates the work to the
service:

```ts title="src/users/users.controller.ts"
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { DefaultValuePipe } from '@nestjs/common';
import { CreateUserDto } from './create-user.dto';
import { User, UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  findAll(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  ): User[] {
    return this.usersService.findAll(page, limit);
  }

  @Get('search')
  search(@Query('name') name = ''): User[] {
    return this.usersService.search(name);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  findOne(@Param('id', ParseIntPipe) id: number): User {
    return this.usersService.findOne(id);
  }

  @Post()
  create(@Body() dto: CreateUserDto): User {
    return this.usersService.create(dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseIntPipe) id: number): void {
    this.usersService.remove(id);
  }
}
```

The complete service now contains every method used above. Keep it in one file:

```ts title="src/users/users.service.ts"
import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateUserDto } from './create-user.dto';

export type User = {
  id: number;
  name: string;
  email: string;
};

@Injectable()
export class UsersService {
  private readonly users: User[] = [
    { id: 1, name: 'Ada', email: 'ada@example.com' },
    { id: 2, name: 'Grace', email: 'grace@example.com' },
  ];

  private nextId = 3;

  findAll(page: number, limit: number): User[] {
    const start = (page - 1) * limit;
    return this.users.slice(start, start + limit);
  }

  search(name: string): User[] {
    const needle = name.trim().toLowerCase();

    if (!needle) {
      return this.users;
    }

    return this.users.filter((user) =>
      user.name.toLowerCase().includes(needle),
    );
  }

  findOne(id: number): User {
    const user = this.users.find((item) => item.id === id);

    if (!user) {
      throw new NotFoundException(`User ${id} was not found`);
    }

    return user;
  }

  create(dto: CreateUserDto): User {
    const user: User = {
      id: this.nextId,
      name: dto.name,
      email: dto.email,
    };

    this.nextId += 1;
    this.users.push(user);
    return user;
  }

  remove(id: number): void {
    const index = this.users.findIndex((user) => user.id === id);

    if (index === -1) {
      throw new NotFoundException(`User ${id} was not found`);
    }

    this.users.splice(index, 1);
  }
}
```

The controller and service work together like this:

- `findAll` reads page options from the query string. The default pipes fill missing values and
  convert text to numbers before the service paginates the in-memory list.
- `search` accepts an optional search term. An empty term returns the whole list; otherwise the
  service filters names without caring about letter case.
- `findOne` converts the `id` path text to a number and sets `Cache-Control: no-store` so a browser
  or proxy does not retain a copy.
- `create` reads the JSON body and lets the service choose the new ID and copy only allowed fields.
- `remove` converts the path ID, asks the service to delete it, and returns `204 No Content`.

With the controller, service, DTO, module and `AppModule` in place, the example runs as written.
The only thing missing is validation, which [Chapter 12](validation.md) adds.

Try the endpoints:

```bash
# List the first page
curl "http://localhost:3000/users?page=1&limit=1"

# Search by name
curl "http://localhost:3000/users/search?name=ada"

# Read one user
curl http://localhost:3000/users/2

# Create a user
curl -X POST http://localhost:3000/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Lin","email":"lin@example.com"}'

# Delete a user and show the response status
curl -i -X DELETE http://localhost:3000/users/3
```

Quote URLs that contain `?` or `&`. Without quotes, the shell treats `&` as "run this in the
background" and cuts the URL in half. The `-i` flag tells curl to print the response status and
headers as well as the body.

## Common mistakes

This table is a quick diagnosis guide. The first column is what the code does, the second is the
symptom a caller or developer sees, and the last column points to the correction. For example, a
route parameter is always text at first, so `ParseIntPipe` must convert it before comparing it with a
number in the service.

| Mistake | What happens | Fix |
|---|---|---|
| Treating `@Param('id')` as a number | Comparisons fail because it is text | Add `ParseIntPipe` |
| Forgetting `DefaultValuePipe` | Missing query values fail parsing | Add a default or make the value optional |
| Trusting a DTO at runtime | Missing fields reach the database | Add validation in [Chapter 12](validation.md) |
| Declaring `:id` before `search` | `search` is parsed as an id | Put fixed routes first |
| Returning `null` for a missing record | Client sees `200` with no data | Throw `NotFoundException` |
| Doing business logic in the controller | Logic is duplicated and hard to test | Move it into a service |
| Using `@Res()` everywhere | You lose NestJS response handling | Return a value by default |
| Returning a database record (one row from the data store) with a password | Secret data leaks | Map to a safe response shape |

## Practice

1. Add `PATCH /users/:id` that accepts an `UpdateUserDto` with optional `name` and `email` fields.
   Update only the fields that are present.
2. Add `GET /users/search?name=...` with a case-insensitive search over both name and email.
3. Change `findAll` so `limit` can never be greater than `100`. Return `400 Bad Request` when a
   client asks for more.
4. Add a `GET /users/count` route and explain why it must be declared before `GET /users/:id`.

## Summary

- A controller is a class decorated with `@Controller()` that turns requests into service calls.
- `@Controller('users')` sets a prefix; `@Get(':id')` declares a route with a parameter.
- Route parameters and query strings arrive as text. Use pipes such as `ParseIntPipe` to convert
  them.
- `@Body()` reads JSON, but a TypeScript type does not validate it at runtime.
- Return values and let NestJS serialize them. Choose status codes deliberately.
- A wildcard route matches the rest of a path, but adapter syntax differs; prefer a parameter when
  one segment is enough.
- `@Redirect()` sends the client to another URL and defaults to `302`.
- Declare fixed routes before parameter routes.
- Throw `NotFoundException` instead of returning `null` for missing records.

## Related chapters

- Previous: [Modules](modules.md)
- Next: [Decorators](decorators.md)
- Validation in depth: [Validation](validation.md)
- Guards and authentication: [Guards](guards.md)
