# Companion Code

A code block in a page is a photograph of a file, not the file itself. The companion code is the set of
runnable projects behind the photographs: one folder per chapter, each with its own `package.json`, its
own tests and a README that says which command proves the chapter works.

This page explains the layout, what each folder contains, and how to turn an excerpt in a chapter into
the full file it came from.

!!! warning "What exists today"

    The repository currently holds the book source. The chapter folders below are the agreed layout, and
    a folder is only linked from a chapter after its examples compile and run on the baseline versions.
    Do not assume a folder is populated because its name appears here. Each chapter's "Excerpt" label is
    the honest signal: it names the file that belongs in this layout.

## One folder per chapter

```text
nestjs-from-zero-to-production/
  book/                     # the MkDocs source you are reading now
  code/
    06-introduction/
    07-modules/
    08-controllers/
    ...
    53-recipes/
  README.md
```

The `book` and `code` folders are separate on purpose. A book build should never depend on a compiled
project, and a project should not need MkDocs installed to run.

```bash
cd code/08-controllers
npm ci
npm run start:dev
```

```text
[Nest] 48212  - 12/03/2026, 9:14:02 AM     LOG [NestFactory] Starting Nest application...
[Nest] 48212  - 12/03/2026, 9:14:02 AM     LOG [InstanceLoader] AppModule dependencies initialized
[Nest] 48212  - 12/03/2026, 9:14:02 AM     LOG [RoutesResolver] OrdersController {/orders}:
[Nest] 48212  - 12/03/2026, 9:14:02 AM     LOG [RouterExplorer] Mapped {/orders, GET} route
```

## What every folder contains

| File or folder | Purpose |
|---|---|
| `package.json` | The exact scripts and dependency versions for the chapter |
| `package-lock.json` | The resolved versions, so `npm ci` is reproducible |
| `tsconfig.json` | Compiler settings from the book baseline |
| `src/` | The files named in the chapter's code blocks |
| `test/` | The tests the chapter asks you to run, if the chapter has them |
| `README.md` | The chapter title, the commands, and the expected output |
| `.env.example` | Every environment variable the chapter needs, with fake values |

The README is not decoration. It is the contract that makes the folder runnable by someone who has never
read the chapter.

## The baseline

Every folder uses the same versions, so a lesson learned in chapter 8 still applies in chapter 48.

```json title="code/08-controllers/package.json (excerpt)"
{
  "engines": { "node": ">=24.15" },
  "dependencies": {
    "@nestjs/common": "^12.0.0",
    "@nestjs/core": "^12.0.0",
    "@nestjs/platform-express": "^12.0.0"
  },
  "devDependencies": {
    "typescript": "^5.7.0"
  }
}
```

The book's baseline is recorded in [Introduction](getting-started/introduction.md) and kept current there.
When a chapter needs a newer version for one package, the chapter says so in its setup section instead of
silently changing the shared baseline.

## How an excerpt maps to a file

A chapter that shows part of a file labels it `(excerpt)` and names the path. That path is the same path
inside the chapter folder.

```ts title="src/orders/orders.service.ts (excerpt)"
@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}
}
```

The full file lives at `code/08-controllers/src/orders/orders.service.ts`. It adds the imports, the
decorators and the methods the excerpt leaves out, so the excerpt and the file can be compared line by
line.

| Label in the chapter | What it means |
|---|---|
| `title="src/app.module.ts"` | This block is the whole file |
| `title="src/app.module.ts (excerpt)"` | Part of the file, with the rest in the companion folder |
| `title="src/app.module.ts (fragment)"` | A few lines shown for focus; not runnable alone |
| `title="src/app.module.ts (pattern)"` | Idiomatic shape to copy, not a file from a working project |

If a block has no label and cannot run by itself, that is a book bug. Report it with the page and the
block, and it will be labelled or completed.

## Run the checks in a folder

Each folder supports the same three commands, so you do not have to relearn the tooling.

```bash
npm ci
npm run lint
npm test
```

```bash
npm run test:e2e
```

A folder that needs a database or Redis ships a `docker-compose.yml` with just those services. Starting
it is one command and does not require a global installation.

```bash
docker compose up -d
npm run test:e2e
docker compose down -v
```

`-v` removes the volumes too, so the next run starts from an empty database. That matters for tests that
count rows.

## Chapter groups

The folders are grouped by the parts of the book, which makes the dependency order obvious.

| Part | Folders | Shared services |
|---|---|---|
| Language foundations | `04-javascript`, `05-typescript` | None |
| NestJS fundamentals | `06-introduction` to `19-swagger` | None |
| Databases | `20-databases` to `23-advanced-databases` | PostgreSQL |
| Authentication and security | `24-authentication` to `27-security` | PostgreSQL, Redis |
| Infrastructure | `28-configuration` to `33-docker` | Redis, RabbitMQ |
| Real time | `34-websockets` to `36-file-uploads` | Redis, object storage |
| AI | `37-ai` to `39-ai-backends` | Qdrant, model provider key |
| Testing and quality | `40-testing` to `42-code-quality` | PostgreSQL |
| Architecture | `43-architecture` to `46-advanced-architecture` | PostgreSQL, RabbitMQ |
| Advanced engineering | `47-performance` to `53-recipes` | All of the above |

A folder never imports from a later folder. [Chapter 20](databases/database-fundamentals.md) does not depend on chapter 47. That rule keeps each
chapter runnable on its own and keeps the reading order honest.

## Contributing a fix

If you find a broken example, the smallest useful report contains the folder, the command you ran and the
first error line. A pull request that changes a book page should change the matching companion file in the
same commit, so the two cannot drift apart.

## Related chapters

- [Book Map](book-map.md): every chapter and its level.
- [Troubleshooting](troubleshooting.md): what to do when a command fails.
- [Environment Setup](getting-started/development-environment.md): the tools the folders expect.
- [Introduction](getting-started/introduction.md): how examples are labelled.
