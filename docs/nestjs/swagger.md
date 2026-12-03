# Swagger and OpenAPI

An API that only exists in code is hard to use. Clients need to know which routes exist, which fields
are required, which status codes are possible and how authentication works. OpenAPI is a standard
description of an HTTP API. Swagger UI is a browser interface that reads an OpenAPI document and lets
a developer inspect and try the endpoints.

NestJS can generate the OpenAPI document from decorators and DTO metadata. The generated document is
only as accurate as the metadata you provide.

## What you will learn

- The difference between OpenAPI and Swagger UI
- How to enable Swagger in a NestJS application
- What each part of the Swagger UI page shows
- How to try a request, read the response and recognise CORS failures
- How to configure, brand and hide the UI
- How to serve the document without the page
- How to protect the page and the document routes
- How to document routes, parameters and responses
- How to describe DTO fields and examples
- How to document bearer authentication
- How to handle versions, prefixes and internal routes
- How to keep documentation from leaking private fields
- How to verify the generated document

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **OpenAPI** | A machine-readable specification for an HTTP API. |
| **Swagger UI** | A web page that renders an OpenAPI document. |
| **Schema** | The shape and rules of a request or response object. |
| **Operation** | One method and path, such as `GET /reports`. |
| **Tag** | A label that groups operations in the UI. |
| **Bearer auth** | Authentication with an `Authorization: Bearer <token>` header. |
| **Contract** | The parts of the API clients are allowed to depend on. |
| **Try it out** | A Swagger UI control that sends a real request from the browser. |
| **Server** | A base URL that the page uses to build request URLs. |

OpenAPI is the document. Swagger UI is one viewer for that document. Other tools can generate client
SDKs, run contract tests, or compare two versions of the API from the same JSON.

## Feature map

| Area | What this chapter covers |
|---|---|
| Setup | Install, mount Swagger UI and set document options |
| UI | What the page shows and how to try a request |
| Schema | Tags, operations, DTO fields and the CLI plugin |
| Requests | Parameters, bodies, partial DTOs and file uploads |
| Security | Authentication schemes and protecting the docs |
| Versions | More than one document and internal routes |
| Verification | Checking the generated JSON, not only the page |

## Install and enable

Install the NestJS Swagger package:

```bash
npm install @nestjs/swagger
```

Create the document in `main.ts` before the server starts listening:

```ts title="src/main.ts"
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const config = new DocumentBuilder()
    .setTitle('Book API')
    .setDescription('Reports, users and publishing endpoints')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document);

  await app.listen(3000);
}

bootstrap();
```

The page is available at `/docs`, the JSON document at `/docs-json` and the YAML document at
`/docs-yaml`. `jsonDocumentUrl` and `yamlDocumentUrl` change the document paths.

`setVersion('1.0')` is the document version, not the API route version. If the API uses URI
versioning, create the document after `app.enableVersioning()`, or the generated paths miss the
version prefix. A function defers generation until the first request and avoids that ordering trap:

```ts title="src/main.ts (fragment)"
const documentFactory = () => SwaggerModule.createDocument(app, config);
SwaggerModule.setup('docs', app, documentFactory);
```

`setup()` accepts the document object or a function that returns it. The function also keeps startup
faster when the document is large. A global prefix changes the URLs in the page in the same way, so
verify the paths against the URLs clients really call.

## What Swagger UI is

Swagger UI is a small frontend application: one HTML page, a JavaScript bundle and a stylesheet. It
does not know anything about your controllers. It downloads an OpenAPI document, reads the paths,
schemas and security schemes in it, and draws the page from that data.

`@nestjs/swagger` serves both parts. `SwaggerModule.setup('docs', app, document)` mounts the static
assets at `/docs` and exposes the document the page loads. By default the same document is available
as JSON at `/docs-json` and as YAML at `/docs-yaml`. The page and the document are separate URLs,
which is why you can keep the document for client generators and switch the page off.

Because the page is only a browser application, it can show only what the document contains. A
missing `@ApiProperty()` is a missing field in the page, and a wrong `@ApiResponse()` is a wrong
response example. The next sections look at the page itself, then at the options that change it.

## What the page shows

Open `http://localhost:3000/docs` after starting the application. Every API produces the same page
structure, and each part comes from one part of the document.

The table answers one question: which decorator or option puts this element on the screen. If
something is missing from the page, look in the second column first.

| Part of the page | Where it comes from |
|---|---|
| Title, version and description | `setTitle()`, `setVersion()` and `setDescription()` |
| Servers dropdown | The document's server list, or the page origin when none is set |
| Authorize button | `addBearerAuth()` or `addApiKey()` |
| Filter box | The `filter` UI option |
| Tag sections | `@ApiTags()`, or the controller name |
| Operation rows | One per route and HTTP method |
| Lock icon on a row | The operation declares a security requirement |
| Parameters and request body | Route decorators, DTO metadata and `@ApiBody()` |
| Example Value and Schema tabs | The request schema and its `example` values |
| Responses | `@ApiResponse()` with its `type` or `schema` |
| Models at the bottom | Every schema the document references |
| Try it out button | The `supportedSubmitMethods` UI option |

The Servers dropdown deserves a second look. When the document has no server entry, Swagger UI sends
Try it out requests to the origin that served the page. If the API sits behind a gateway on another
host, add the real base URL with `.addServer('https://api.example.com')` in the `DocumentBuilder`.
Without it, the examples work on a local machine and fail everywhere else.

## Trying a request

Try it out turns the page into a small HTTP client. The browser sends the request; the `curl` snippet
that appears afterwards is only a copy for your terminal or a bug report.

1. Click Authorize and paste a token when the API uses bearer authentication.
2. Expand an operation and click Try it out.
3. Fill the fields. They come from the document, so required values are marked required.
4. Click Execute.
5. Read the result: request URL, `curl` command, status code, body, response headers and duration.

The `curl` command contains the current values, including the token you authorized with. Treat it as
a secret before pasting it into a chat or an issue tracker.

The browser applies its normal rules. A request to the origin that served the page is same-origin and
needs no CORS. A request to another origin passes through the CORS middleware from
[Chapter 15](middleware.md), so the preflight must allow the method and the headers the page sends. A
request that works in `curl` can therefore fail in the page, and the browser console names the header
or origin that was rejected.

Try it out does not bypass the server. Pipes, guards and filters still run, so a valid-looking example
can return `400`, `401` or `409`. That is useful: the error body shown in the page is the same error
contract from [Chapter 14](error-handling.md).

Example values are placeholders. The page does not load real data, and it does not know that `rep_01`
must exist in the database.

## Making the UI easier to read

The fourth argument of `setup()` is a `SwaggerCustomOptions` object. It changes the page, not the
API.

```ts title="src/main.ts (fragment)"
SwaggerModule.setup('docs', app, document, {
  customSiteTitle: 'Book API reference',
  swaggerOptions: {
    docExpansion: 'list',
    filter: true,
    displayRequestDuration: true,
    persistAuthorization: true,
    tryItOutEnabled: false,
    defaultModelsExpandDepth: -1,
    operationsSorter: 'alpha',
  },
});
```

| Option | What it changes |
|---|---|
| `customSiteTitle` | The browser tab title. |
| `customfavIcon` | The favicon URL. |
| `customCss` | CSS injected into the page. |
| `customCssUrl` | A stylesheet URL to load. |
| `swaggerOptions.docExpansion` | `list`, `full` or `none`: how much is open at first. |
| `swaggerOptions.filter` | Adds the search box above the tags. |
| `swaggerOptions.displayRequestDuration` | Shows how long Try it out took. |
| `swaggerOptions.persistAuthorization` | Keeps the token across page reloads. |
| `swaggerOptions.tryItOutEnabled` | Opens Try it out by default. |
| `swaggerOptions.defaultModelsExpandDepth` | `-1` hides the Models section. |
| `swaggerOptions.operationsSorter` | `alpha` or `method`. |
| `swaggerOptions.supportedSubmitMethods` | Which methods get a Try it out button. An empty array removes all of them. |

`docExpansion: 'list'` opens the tag names but not every operation, which keeps a large API
readable. `filter: true` adds a search box that matches tag names. `persistAuthorization: true`
stores the token in the browser, which is convenient on a developer machine and a bad idea on a
shared one. `defaultModelsExpandDepth: -1` hides the schema list at the bottom, while the schemas are
still shown inside each operation.

`customCss` depends on Swagger UI's internal class names, so a package upgrade can break it. Prefer
`customSiteTitle` and `customfavIcon` for light branding, and keep the CSS override small and
reviewed.

In a real project, keep these options in one exported object so every environment serves the same
page. A UI that behaves differently per environment makes bug reports harder to compare.

## The UI and the document

`setup()` serves three things: the page, the JSON document and the YAML document. You can keep the
document and remove the page, which is common when clients generate code from the JSON but the public
should not browse the API:

```ts title="src/main.ts (fragment)"
SwaggerModule.setup('docs', app, document, {
  swaggerUiEnabled: false,
  jsonDocumentUrl: 'openapi.json',
});
```

`swaggerUiEnabled: false` stops the page from being served. The document stays at `/openapi.json`
because `jsonDocumentUrl` replaced the default `/docs-json`. Newer releases name this option `ui` and
add `raw`, which accepts `false` or a list such as `['json']`. Check the installed version before
copying an option from another tutorial.

`useGlobalPrefix: true` moves these routes under the prefix set with `setGlobalPrefix()`. It is
`false` by default, so `/docs` usually stays at the root even when the API lives under `/api`.

When the application has several public contracts, generate one document per contract and mount each
one on its own path:

```ts title="src/main.ts (fragment)"
const publicDocument = SwaggerModule.createDocument(app, publicConfig, {
  include: [PublicModule],
});
SwaggerModule.setup('docs/public', app, publicDocument);

const adminDocument = SwaggerModule.createDocument(app, adminConfig, {
  include: [AdminModule],
});
SwaggerModule.setup('docs/admin', app, adminDocument);
```

Add `explorer: true` to the setup options if you prefer one page with a dropdown that switches
between the documents. Each path and each JSON URL still exists on its own.

Fastify does not serve static files by itself, so install `@fastify/static` when the application uses
the Fastify adapter. Without it, the page cannot load its assets:

```bash
npm install @fastify/static
```

`customSwaggerUiPath` points the page at a local copy of the Swagger UI assets, which is useful in an
offline build. It is a filesystem path, not a URL.

## Swagger UI and security headers

If the application uses Helmet from [Chapter 15](middleware.md), the default Content Security Policy
still allows Swagger UI, because the page loads its scripts and styles from the same application. Two
options break that:

- `customJs` loads a script from another host. Add that host to `scriptSrc`.
- `customJsStr` injects inline code. It needs `'unsafe-inline'` in `scriptSrc`, which weakens the
  policy for every page the application serves.

The default `upgrade-insecure-requests` directive also rewrites asset URLs to HTTPS. On a staging
server reached over plain HTTP, the page loads but its assets are blocked. Serve the docs over HTTPS,
or adjust the directive for that environment.

## Tags and operations

Use `@ApiTags()` to group endpoints and `@ApiOperation()` to describe one operation:

```ts title="src/reports/reports.controller.ts"
import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ListReportsQueryDto } from './dto/list-reports-query.dto';
import { ReportResponseDto } from './dto/report-response.dto';
import { ReportsService } from './reports.service';

@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @ApiOperation({ summary: 'List reports with pagination' })
  @ApiOkResponse({ type: [ReportResponseDto] })
  findAll(@Query() query: ListReportsQueryDto) {
    return this.reports.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one report' })
  @ApiOkResponse({ type: ReportResponseDto })
  @ApiNotFoundResponse({ description: 'Report not found' })
  @ApiResponse({ status: 500, description: 'Unexpected server error' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.findOne(id);
  }
}
```

`@ApiTags('reports')` puts both operations in a Reports section. `@ApiOkResponse({ type: ... })` gives
the UI a response schema. `@ApiNotFoundResponse()` documents an expected failure.

The decorators describe the API; they do not enforce it. `@ApiOkResponse` does not validate a return
value. `@Param('id', ParseUUIDPipe)` does enforce the id. Keep the documentation and the runtime
rules aligned.

## DTO fields

Swagger cannot infer every DTO rule from TypeScript, especially after compilation. Add
`@ApiProperty()` to required fields and `@ApiPropertyOptional()` to optional fields.

```ts title="src/reports/dto/create-report.dto.ts"
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateReportDto {
  @ApiProperty({
    example: 'Monthly report',
    maxLength: 120,
  })
  @IsString()
  @MaxLength(120)
  title!: string;

  @ApiProperty({
    example: 'Revenue and retention for November.',
  })
  @IsString()
  body!: string;

  @ApiPropertyOptional({
    enum: ['draft', 'published'],
    default: 'draft',
  })
  @IsOptional()
  @IsIn(['draft', 'published'])
  status: 'draft' | 'published' = 'draft';
}
```

The validator decorators are still the enforcement layer. The Swagger decorators add examples,
required flags and descriptions to the schema. If the two disagree, clients will follow the
documentation and the server will reject them.

Use realistic examples. An example of `"string"` teaches nothing. Do not put a real password, token
or customer record in an example.

## The Swagger CLI plugin

Writing `@ApiProperty()` on every field is repetitive. The Nest CLI can run a Swagger plugin during
compilation and infer many property types from TypeScript and `class-validator` decorators.

```json title="nest-cli.json"
{
  "collection": "@nestjs/schematics",
  "sourceRoot": "src",
  "compilerOptions": {
    "plugins": [
      {
        "name": "@nestjs/swagger",
        "options": {
          "classValidatorShim": true,
          "introspectComments": true
        }
      }
    ]
  }
}
```

- `classValidatorShim` reads supported `class-validator` decorators such as `@MaxLength()`.
- `introspectComments` copies JSDoc comments into descriptions. Review the output; comments are not a
  substitute for a clear API description.
- The plugin runs through the Nest CLI during `nest build` or `nest start`. A plain `tsc` build does
  not apply it.

Inference is convenient, but explicit `@ApiProperty()` is still needed for examples, enums, unions,
nullable fields and complex nested types. The plugin also does not validate requests; the pipes and
DTO rules still enforce the contract at runtime.

## Response DTOs

A response schema should describe what the client actually receives, not the database entity:

```ts title="src/reports/dto/report-response.dto.ts"
import { ApiProperty } from '@nestjs/swagger';

export class ReportResponseDto {
  @ApiProperty({ example: 'rep_01' })
  id!: string;

  @ApiProperty({ example: 'Monthly report' })
  title!: string;

  @ApiProperty({ example: 'Revenue and retention for November.' })
  body!: string;

  @ApiProperty({ enum: ['draft', 'published'] })
  status!: 'draft' | 'published';

  @ApiProperty({ example: '2026-12-01T10:20:00.000Z' })
  createdAt!: string;
}
```

Do not put `internalNotes`, `passwordHash` or an internal owner id in the response DTO. If an entity
is used in a request example, its hidden fields may appear in the generated schema. Create separate
DTOs and keep the public one intentional.

For a paginated response, describe the metadata too:

```ts title="src/reports/dto/paginated-reports-response.dto.ts"
import { ApiProperty } from '@nestjs/swagger';
import { ReportResponseDto } from './report-response.dto';

export class PageMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 41 })
  total!: number;

  @ApiProperty({ example: 3 })
  totalPages!: number;
}

export class PaginatedReportsResponseDto {
  @ApiProperty({ type: [ReportResponseDto] })
  data!: ReportResponseDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}
```

Use `@ApiOkResponse({ type: PaginatedReportsResponseDto })` on the list operation. If the list uses a
generic `PaginatedResponse<T>`, create a concrete response class for the document; OpenAPI tools need
a named schema, not a TypeScript generic.

## Request parameters

Route parameters, query parameters and request bodies can be documented with decorators:

```ts title="src/reports/reports.controller.ts (fragment)"
import {
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';

@Get(':id')
@ApiParam({
  name: 'id',
  description: 'Report UUID',
  example: '8f14e45f-ea2f-4a3a-9a1f-1c2d3e4f5a6b',
})
findOne(@Param('id', ParseUUIDPipe) id: string) {
  return this.reports.findOne(id);
}

@Get()
@ApiQuery({ name: 'page', required: false, example: 1 })
@ApiQuery({ name: 'limit', required: false, example: 20 })
findAll(@Query() query: ListReportsQueryDto) {
  return this.reports.findAll(query);
}
```

If the query fields already have `@ApiPropertyOptional()` in `ListReportsQueryDto`, Swagger can
generate them from the DTO. Explicit `@ApiQuery()` decorators are useful for a single parameter or
for a description that does not belong in the DTO. Do not document the same parameter twice with
conflicting types.

`@ApiBody()` is useful when the body is not a DTO class, or when one route accepts more than one
shape:

```ts title="src/reports/reports.controller.ts (fragment)"
@ApiBody({ type: CreateReportDto })
@Post()
create(@Body() body: CreateReportDto) {
  return this.reports.create(body);
}
```

For a normal typed body, the parameter type is usually enough.

## Authentication

`addBearerAuth()` adds a security scheme. `@ApiBearerAuth()` marks an operation or controller as
using it:

```ts title="src/reports/reports.controller.ts (fragment)"
@ApiBearerAuth()
@ApiTags('reports')
@Controller('reports')
export class ReportsController {}
```

The Swagger UI then shows an Authorize button. A developer can paste a token and try protected
endpoints. The documentation must not contain a real token.

If the app uses API keys, add a matching scheme:

```ts title="src/main.ts (fragment)"
const config = new DocumentBuilder()
  .setTitle('Book API')
  .setVersion('1.0')
  .addApiKey(
    {
      type: 'apiKey',
      name: 'x-api-key',
      in: 'header',
    },
    'api-key',
  )
  .build();
```

Use `@ApiSecurity('api-key')` on the operations that require it. The name in the decorator must match
the name passed to `addApiKey`.

## Updates and partial DTOs

An update DTO usually makes every create field optional. `PartialType()` from
`@nestjs/swagger` creates that class and copies the Swagger metadata:

```ts title="src/reports/dto/update-report.dto.ts"
import { PartialType } from '@nestjs/swagger';
import { CreateReportDto } from './create-report.dto';

export class UpdateReportDto extends PartialType(CreateReportDto) {}
```

`PartialType` marks the fields optional for validation and documentation. It does not make the
fields optional in the database by itself. `PickType`, `OmitType` and `IntersectionType` are useful
for other DTO combinations.

Do not reuse `CreateReportDto` as an update DTO if the update rules differ. A create request may
require a title, while an update may allow only a status change.

## File uploads

A multipart upload needs a request body schema that OpenAPI understands. A normal DTO class does not
describe a binary file by itself.

```ts title="src/reports/reports.controller.ts (fragment)"
import {
  Body,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
} from '@nestjs/swagger';

@Post('import')
@UseInterceptors(FileInterceptor('file'))
@ApiConsumes('multipart/form-data')
@ApiBody({
  schema: {
    type: 'object',
    properties: {
      file: { type: 'string', format: 'binary' },
      title: { type: 'string' },
    },
    required: ['file', 'title'],
  },
})
importReport(
  @UploadedFile() file: Express.Multer.File,
  @Body('title') title: string,
) {
  return this.reports.import(file, title);
}
```

The `file` property uses `format: 'binary'`. The `title` field is part of the same multipart form, so
it is described in the schema rather than in a JSON body. Validate the file size and type with
`ParseFilePipe` and the upload rules from [Chapter 36](../realtime/file-uploads.md). Do not let the schema imply that every uploaded
file is safe.

## Errors, versions and internal routes

Document expected errors on the operation:

```ts title="src/reports/reports.controller.ts (fragment)"
@ApiResponse({
  status: 409,
  description: 'A report with this title already exists',
  schema: {
    example: {
      error: {
        statusCode: 409,
        code: 'REPORT_TITLE_TAKEN',
        message: 'A report with this title already exists',
      },
    },
  },
})
```

The example should match the error contract from [Chapter 14](error-handling.md). If the filter changes the shape, update
the examples in the same change.

Use `@ApiExcludeEndpoint()` for an internal route that should not appear in the public document:

```ts title="src/internal/internal.controller.ts (fragment)"
@ApiExcludeEndpoint()
@Get('metrics')
metrics() {
  return this.metrics.snapshot();
}
```

`@ApiExcludeController()` hides a whole controller. Hiding a route from documentation is not a
security control; protect it with a guard as well.

If the API has more than one version, generate a separate document for each public contract, or use
the path and server settings that match the real deployment. A single document that mixes v1 and v2
paths, request bodies and response fields is worse than two clear documents.

## Protecting the documentation

Swagger UI can reveal route names, examples and internal error codes. It also serves the JSON and
YAML documents, and all three routes are public in every environment by default.

The important detail is that NestJS guards do not run for these routes. `setup()` registers them
outside the NestJS router, so a global guard does not protect the page or the document. On Express,
middleware registered before `setup()` does run for them; middleware registered after does not.
Protecting only the page path is not enough either, because `/docs-json` and `/docs-yaml` stay open.

Decide the policy first:

- Put the docs behind authentication or restrict them to an internal network.
- Do not include secrets or real customer data in examples.
- Disable the UI when the public contract is not meant to be public.
- Keep the OpenAPI JSON in the build artifact if clients use it.

For a development-only page, an environment check is enough:

```ts title="src/main.ts (fragment)"
if (process.env.NODE_ENV !== 'production') {
  SwaggerModule.setup('docs', app, document);
}
```

If the docs must exist in production, put your own middleware in front of all three paths, or put the
same rule in the gateway. The middleware must be registered before `setup()`:

```ts title="src/main.ts (fragment)"
const docsToken = process.env.DOCS_TOKEN;

if (!docsToken) {
  throw new Error('DOCS_TOKEN is required to serve the documentation');
}

app.use(['/docs', '/docs-json', '/docs-yaml'], (request, response, next) => {
  if (request.header('authorization') === `Bearer ${docsToken}`) {
    next();
    return;
  }

  response.status(401).json({
    error: { statusCode: 401, message: 'Unauthorized' },
  });
});

SwaggerModule.setup('docs', app, document);
```

`app.use()` registers adapter middleware for the three paths, and registration order decides whether
it runs before the Swagger routes. The example compares a static token to keep the idea small. In a
real project, verify a session or a signed token with the same service the API uses. If the document
paths were renamed with `jsonDocumentUrl` or `yamlDocumentUrl`, list the real paths instead.

On Fastify, `app.use()` is not the same mechanism. Protect these routes with a Fastify hook or a
gateway rule, and test each path.

This is a policy decision, not a complete security boundary. Disabling the page while leaving the
document open still publishes route names and schemas, which is why Exercise 19.4 asks you to check
both URLs.

## Verifying the document

The generated JSON is testable. Start the application and request the document:

```bash
curl http://localhost:3000/docs-json > openapi.json
```

Check that:

- Every public controller has a path.
- Required fields are marked required.
- Response schemas contain no private fields.
- Query parameters have the right types and defaults.
- The security scheme matches the guard.
- Error examples match the global filter.

A snapshot test can catch accidental contract changes:

```ts title="test/openapi.spec.ts (fragment)"
const response = await request(app.getHttpServer()).get('/docs-json');
expect(response.status).toBe(200);
expect(response.body.paths['/reports'].get).toBeDefined();
```

The exact URL depends on the setup and global prefix. Test the URL clients actually use.

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Treating Swagger decorators as validation | Invalid requests still reach the service. | Keep `class-validator` rules. |
| Leaving DTO fields undecorated | The schema is empty or incomplete. | Add `@ApiProperty()` or `@ApiPropertyOptional()`. |
| Reusing an entity as a response schema | Private fields appear in the docs. | Use a response DTO. |
| Documenting a different status than the controller returns | Clients handle the wrong failure. | Match `@ApiResponse` to the filter and handler. |
| Forgetting `@ApiBearerAuth()` | The UI cannot send the token. | Add the scheme and the decorator. |
| Using a real token in an example | A secret is published. | Use a fake placeholder. |
| Hiding a route but not guarding it | The route is still callable. | Add authentication and authorization. |
| Ignoring a global prefix or version | The documented URL is wrong. | Verify the generated paths. |
| Generating docs from a stale DTO | The contract drifts from the code. | Generate and test the document in CI. |
| Assuming Try it out uses the `curl` command | The browser sends the request, with the browser's CORS rules. | Check the console and the CORS setup. |
| Pasting a `curl` snippet with a real token | The token leaks. | Clear the authorization value before sharing. |
| Protecting `/docs` but not `/docs-json` | The document is still public. | Protect all three paths. |
| Expecting a global guard to protect the docs | Guards do not run for the Swagger routes. | Add middleware before `setup()`, or a gateway rule. |
| Leaving the default servers in a deployed page | Try it out calls the wrong host. | Add the real base URL with `addServer()`. |
| Redesigning the page with `customCss` | A Swagger UI upgrade breaks the styles. | Keep overrides small and reviewed. |

## Practice

!!! example "Exercise 19.1: Document the report list"

    Add tags, operation summaries and response schemas to the report list endpoint. Confirm that
    `page`, `limit`, `search`, `sort` and `order` appear as optional query fields with correct types.

!!! example "Exercise 19.2: Protect the docs"

    Add bearer authentication and mark the reports controller as protected. Click Authorize in the
    UI and try a request without a token. Which status code does the API return?

!!! example "Exercise 19.3: Catch a contract leak"

    Add `internalNotes` to the entity but not to `ReportResponseDto`. Generate the JSON document and
    search for `internalNotes`. Explain why the response DTO, not the entity, must be the schema.

!!! example "Exercise 19.4: Hide the page, keep the document"

    Set `swaggerUiEnabled: false` and `jsonDocumentUrl: 'openapi.json'`. Confirm that `/docs` returns
    `404` while `/openapi.json` still returns the document. Then explain why disabling the page did
    not remove the public contract.

## Summary

- OpenAPI describes the API; Swagger UI is a browser application that renders it.
- Enable Swagger with `DocumentBuilder`, `createDocument` and `setup`.
- The page shows tags, operations, schemas, responses, Models and an Authorize button, all built
  from the document.
- Try it out sends a real browser request, so CORS, guards, pipes and filters still apply.
- Configure expansion, filtering, duration and authorization persistence with `swaggerOptions`.
- Serve the document without the page with `swaggerUiEnabled: false` and a custom document URL.
- Use tags, operation summaries and response decorators to make routes understandable.
- Describe DTO fields with `@ApiProperty` and `@ApiPropertyOptional`.
- Document the real response shape, including pagination and errors.
- Add bearer or API key security and match it to the guards.
- Keep private fields out of response schemas and examples.
- Verify the generated JSON, and protect the page, JSON and YAML paths together.

## Related chapters

- Previous: [Interceptors](interceptors.md)
- Next: [Databases](../databases/database-fundamentals.md)
- Controllers and routes: [Controllers](controllers.md)
- Validation and DTOs: [Validation](validation.md)
- Requests and responses: [Requests and Responses](requests-responses.md)
- Error contract: [Error Handling](error-handling.md)
- Guards and bearer auth: [Guards](guards.md)
- Middleware, CORS and security headers: [Middleware](middleware.md)
