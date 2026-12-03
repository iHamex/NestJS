# NestJS Intro

## What are we learning?

A **framework** is a collection of tools and rules that gives an application a structure, so you do
not have to invent one. NestJS is a framework for building backend applications (the server side of
a product) with Node.js (the runtime that runs JavaScript outside a browser) and TypeScript
(JavaScript with type labels). This chapter explains what it is, why it exists, and how its pieces
fit together. You will install the NestJS CLI, create a project, understand every generated file, run
the application in development, build it for production (the live environment users use), and add
your first route.

This is an introduction, not a complete tour. Modules, controllers, providers and the request
lifecycle each get their own chapter later. The table below collects the words used most often on
this page, so you can return to it while reading:

| Word | Plain-English meaning |
|---|---|
| **Module** | A container that groups the files of one feature. |
| **Controller** | A class that receives HTTP requests and returns responses. |
| **Provider** | A class NestJS creates and shares, such as a service. |
| **Service** | A provider that holds business logic: the rules of your product, such as who may book a room. |
| **Dependency injection** | Giving a class what it needs instead of letting it create it. |
| **Decorator** | A label such as `@Get()` that adds instructions to code. |
| **CLI** | A command-line interface: a tool used by typing commands. |
| **Route** | A rule that matches a request path and method to a function. |

## Why does it exist?

Node.js gives you a runtime, not an architecture. A **runtime** is the program that executes your
code, and an **architecture** is the way the code is organised. With the built-in `http` module or a
minimal framework such as Express, you can build anything, but you must decide everything:

- How should folders be organised?
- How do parts of the application share code without importing each other in circles?
- How do you replace a database service with a fake one in a test?
- Where does validation happen?
- How do you keep one feature's code from leaking into another?

Express answers none of those questions. That freedom is excellent for a small service and
exhausting for a large team. Every project invents its own conventions, and new developers must learn
them from scratch.

NestJS provides a default architecture based on ideas proven in other ecosystems. Before the list,
here are the three words it depends on:

- A **module** is a labelled box for one feature. Everything related to users can live in a users
  module.
- A **controller** is the front desk. It receives a request, asks someone else to do the work, and
  sends the answer back.
- A **provider** is a worker that the application creates once and shares. A service is a provider
  that contains business logic.

| Idea | What it gives you |
|---|---|
| **Modules** | Clear boundaries between features. |
| **Dependency injection** | Classes receive what they need instead of creating it. |
| **Decorators** | Routing and configuration close to the code they describe. |
| **Platform abstraction** | The same application runs on Express, Fastify or the Node adapter. |
| **Official testing utilities** | The same container that runs the app can build test modules. |

The table summarises the benefits, not a list of requirements. Each idea is explained in context
later, and the next chapters show the code behind them.

You can still use Express directly when you need to. NestJS is a structure around the tools, not a
prison.

!!! note "NestJS is not a different kind of Node.js"

    A NestJS application is still a Node.js process listening on a port. It uses the same JavaScript,
    the same `npm` packages and the same HTTP protocol. **HTTP** is the agreed format browsers and
    servers use to send requests and responses. NestJS organises that code and manages its
    lifecycle.

## How NestJS works

A NestJS application has three central building blocks.

```mermaid
flowchart TD
    M["Module: groups one feature"] --> C["Controller: handles HTTP requests"]
    M --> S["Provider / Service: business logic"]
    C -->|"calls"| S
    S -->|"uses"| R["Repository or external service"]
    M --> M2["Other modules it imports"]
```

### Modules

A **module** is a container for one part of the application. It declares which controllers and
providers belong together, which other modules it needs, and what it exposes to them.

Every application has a **root module**, usually called `AppModule`. NestJS starts there and follows
the imports to build the whole application graph.

### Controllers

A **controller** receives HTTP requests, extracts the input, calls a service, and returns a
response. Controllers should stay thin. Business rules belong in services.

### Providers and services

A **provider** is any class that NestJS can create and share. A **service** is a provider that
contains business logic. Instead of creating dependencies with `new`, a class declares them in its
constructor, and NestJS supplies them. This is **dependency injection**.

```ts
import { Controller, Get, Injectable } from '@nestjs/common';

@Injectable()
export class UsersService {
  findAll() {
    return [{ id: '1', name: 'Ada' }];
  }
}

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  findAll() {
    return this.usersService.findAll();
  }
}
```

You never write `new UsersController(new UsersService())`. NestJS reads the constructor metadata,
creates the service, and passes it in.

### Decorators

The `@Module()`, `@Controller()`, `@Get()` and `@Injectable()` markers are **decorators**. They
attach metadata to classes and methods. At startup, NestJS reads that metadata and builds the
application: routes, dependencies, guards, pipes and all the rest.

[Chapter 09](decorators.md) explains decorators in depth, including how to write your own.

## NestJS compared with Express and Fastify

**Express** is a minimal HTTP framework. A **route** is a rule that matches a URL and an HTTP method
to a function. **Middleware** is code that runs before or after the route, often to parse a request
or log it. Express is small, mature and unopinionated.

**Fastify** is a newer HTTP framework focused on speed and a schema-first approach, meaning you
describe the shape of requests and responses up front. It is also minimal but includes validation
(checking input) and serialization (turning objects into JSON text) support.

**NestJS** is a full application framework. By default it runs on Express; it can also run on
Fastify or Nest's own Node adapter. NestJS talks to the HTTP library through an **adapter**, a small
layer that translates NestJS calls into calls on the underlying platform.

| Concern | Express / Fastify | NestJS |
|---|---|---|
| Routing | You structure it yourself | Controllers with decorators |
| Architecture | Your choice | Modules and dependency injection |
| TypeScript | Optional | First-class, designed around it |
| Validation | Add a library | `ValidationPipe` and DTO classes built in. A **DTO** (data transfer object) is a class that describes what data a request may contain. |
| Testing | Your choice | `@nestjs/testing` integration |
| Learning curve | Low at first, grows with the project | Higher at first, flatter later |
| Best for | Tiny services, prototypes, full control | Team applications that will grow |

Read this as a trade-off, not a scorecard. Express and Fastify give you fewer built-in decisions,
so you arrange the application structure yourself. NestJS adds conventions such as modules,
controllers and dependency injection. Those conventions take longer to learn, but help a team keep
a growing application organised. Choose based on the size and needs of the project, not because one
framework is always better.

```mermaid
flowchart LR
    N["NestJS application code"] --> A["HTTP adapter"]
    A --> E["Express (default)"]
    A --> F["Fastify (optional)"]
```

NestJS deliberately does not replace the HTTP layer. It gives you a consistent structure and exposes
the underlying platform when you need a feature only Express or Fastify provides.

!!! note "Which one should you choose?"

    If you are learning backend architecture and expect the application to grow, NestJS is a strong
    default. If you are writing a 60-line webhook receiver, plain Express or Fastify may be simpler.
    Choosing a framework is an engineering decision, not a loyalty test.

## Installation and setup

### Requirements

- Node.js 24 LTS, updated to at least 24.15. Current NestJS CLI releases require Node.js 22.22.3
  or newer on the 22.x line, 24.15 or newer on 24.x, or 26 or newer. The running application needs
  Node.js 20.19 or newer, so an updated 24 LTS satisfies both.
- npm, which ships with Node.js.
- A terminal and an editor.

### Install the CLI

A **CLI** (command-line interface) is a tool you use by typing commands instead of clicking
buttons. The NestJS CLI creates projects, generates files and runs builds. You can run it with
`npx` without installing it globally:

```bash
npx --yes @nestjs/cli@latest new hello-nest --package-manager npm --type cjs --no-observe
```

Or install it once and use the `nest` command everywhere:

```bash
npm install -g @nestjs/cli
nest --version
```

The first approach always uses the latest release. The second is convenient if you create projects
often. If a global install causes permission errors on macOS or Linux, use `npx` or fix your npm
prefix instead of using `sudo`.

### Create a project

With the CLI installed, the same command is shorter:

```bash
nest new hello-nest --package-manager npm --type cjs --no-observe
```

Recent CLI versions ask three questions. The flags above answer them in advance:

- **Package manager:** npm, the package manager installed with Node.js.
- **Module system:** ESM (the default, tested with Vitest) or CommonJS (tested with Jest). This book
  uses CommonJS so its import style, Jest examples and generated files stay consistent. The flags
  select CommonJS with `--type cjs`.
- **NestJS Observe:** an optional observability service. `--no-observe` skips it for now. You can
  connect it later without changing application code.

ESM is a good default for a new project. If you choose it, relative imports need `.js` extensions
and the tests use Vitest, so commands in this book will differ. The NestJS concepts are the same.

The CLI creates a folder, installs dependencies and initializes Git:

```text
CREATE hello-nest/src/main.ts
CREATE hello-nest/src/app.module.ts
CREATE hello-nest/test/app.e2e-spec.ts
✔ Installation in progress... ☕
🚀  Successfully created project hello-nest
```

Enter the folder and start the development server:

```bash
cd hello-nest
npm run start:dev
```

```text
[Nest] 18452  - 12/01/2026, 10:15:00 AM     LOG [NestFactory] Starting Nest application...
[Nest] 18452  - 12/01/2026, 10:15:00 AM     LOG [InstanceLoader] AppModule dependencies initialized
[Nest] 18452  - 12/01/2026, 10:15:00 AM     LOG [RoutesResolver] AppController {/}: 
[Nest] 18452  - 12/01/2026, 10:15:00 AM     LOG [RouterExplorer] Mapped {/, GET} route
[Nest] 18452  - 12/01/2026, 10:15:00 AM     LOG [NestApplication] Nest application successfully started
```

Open [http://localhost:3000](http://localhost:3000) or request it with `curl`:

```bash
curl http://localhost:3000
# Hello World!
```

Stop the server with ++ctrl+c++.

### What the CLI generated

```text
hello-nest/
  src/
    app.controller.spec.ts   unit test for the controller
    app.controller.ts        the root controller
    app.module.ts            the root module
    app.service.ts           the root service
    main.ts                  the entry point that starts the app
  test/
    app.e2e-spec.ts          end-to-end test
    jest-e2e.json
  nest-cli.json              CLI configuration
  package.json               dependencies and scripts
  tsconfig.json              TypeScript configuration
  tsconfig.build.json        production build exclusions
  .oxlintrc.json             lint rules
  .prettierrc                formatting rules
  jest.config.ts             Jest configuration
  AGENTS.md                  instructions for coding agents
  CLAUDE.md                  instructions for Claude Code
  README.md
```

| File | Purpose |
|---|---|
| `main.ts` | **Bootstraps** the application, meaning it performs the startup steps, and listens on a port (a numbered doorway for network traffic). |
| `app.module.ts` | The root module. Every feature module is imported here. |
| `app.controller.ts` | Handles `GET /` in the generated example. |
| `app.service.ts` | Contains the logic used by the controller. |
| `app.controller.spec.ts` | A unit test that creates the controller with a mocked service, meaning a fake service used in place of the real one. |
| `test/app.e2e-spec.ts` | An end-to-end test that starts the whole application and sends real HTTP requests. |
| `nest-cli.json` | Tells the CLI where source files are and how to build them. |
| `package.json` | Lists dependencies and the scripts used to run, test and build the project. |
| `tsconfig.json` | TypeScript settings, including decorator metadata. |
| `tsconfig.build.json` | Production build settings. It excludes test files from the compiled output. |
| `.oxlintrc.json` | Rules for oxlint, the linter that catches code problems. |
| `.prettierrc` | Formatting rules, such as line width and quote style. |
| `jest.config.ts` | Jest settings for unit tests. |
| `AGENTS.md` | Project instructions for coding agents such as Codex and Cursor. |
| `CLAUDE.md` | The same instructions for Claude Code. |
| `README.md` | The starting explanation for anyone who opens the project. |

Read `main.ts` first:

```ts title="src/main.ts"
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
```

`NestFactory` is the factory that creates the application, and `AppModule` is the root module it
starts from. The import lines make both available to this file. Then:

- `NestFactory.create(AppModule)` builds the application from the root module. The root module is
  the starting module; NestJS follows its imports to find the rest.
- `app.listen()` starts the HTTP server. The port comes from `PORT` if that environment variable is
  set, otherwise it uses `3000`. The `??` operator supplies the fallback only when the left value is
  `null` or `undefined`.
- `bootstrap()` is `async`, so it returns a promise. The leading `void` marks that promise as
  deliberately not awaited at the top level. NestJS can finish asynchronous setup before the server
  starts accepting traffic.

The generated `app.module.ts` is small:

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
```

`@Module({...})` is a decorator. It attaches metadata to the class, and NestJS reads that metadata
when the application starts. The three arrays answer three questions:

- `controllers` lists the classes that handle HTTP requests.
- `providers` lists the classes that can be created and injected as dependencies.
- `imports` is where other modules are added.

An empty `imports` array is normal for a new project. [Chapter 07](modules.md) covers all three in detail.

The generated service is where the greeting lives:

```ts title="src/app.service.ts"
import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getHello(): string {
    return 'Hello World!';
  }
}
```

`@Injectable()` tells NestJS that it may create this class and inject it where another class asks for
it. The `getHello` method returns the actual text. Keeping that text in the service means the
controller can focus on handling the request instead of owning application logic.

## Your first change

Open `src/app.controller.ts`:

```ts title="src/app.controller.ts"
import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}
```

- `@Controller()` marks the class as a controller. With no path argument, its routes start at `/`.
- `@Get()` marks `getHello` as the handler for a `GET` request to that base path.
- The constructor asks NestJS for an `AppService`. NestJS creates it and passes it in. The
  `private readonly` shortcut stores it as a field.
- `getHello` does not contain the greeting itself. It delegates to the service, which keeps HTTP
  details separate from business logic.

Add a second route:

```ts title="src/app.controller.ts"
import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  getHealth() {
    return {
      status: 'ok',
      service: 'hello-nest',
      time: new Date().toISOString(),
    };
  }
}
```

The development server notices the change and restarts. Request the new route:

```bash
curl http://localhost:3000/health
# {"status":"ok","service":"hello-nest","time":"2026-12-01T10:20:00.000Z"}
```

Two things happened:

1. `@Get('health')` registered the route `GET /health` inside the `@Controller()` with no prefix.
   A **route** is the pair of a method (`GET`) and a path (`/health`). A **prefix** is text added in
   front of every route in a controller.
2. Returning a plain object made NestJS **serialize** it, meaning convert it into text, as JSON (a
   text format for data) and set `Content-Type: application/json`.

### Route prefixes

Change `@Controller()` to `@Controller('api')` and the routes become `/api` and `/api/health`. A
controller prefix is a clean way to group endpoints without repeating the path on every method.

!!! warning "Restarting is not always enough"

    `start:dev` watches source files. Changes to `nest-cli.json`, environment variables or installed
    packages may require stopping and starting the server. If a change seems ignored, restart before
    debugging.

## Development and production

The generated `package.json` includes several scripts. A script is a saved command, so the team can
run a shared task with the same short name instead of remembering a long command:

| Script | What it does |
|---|---|
| `npm run start` | Starts once, without watching files. |
| `npm run start:dev` | Starts with file watching and automatic restarts. |
| `npm run start:debug` | Starts with the inspector enabled for a debugger. |
| `npm run build` | Compiles TypeScript into `dist/`. |
| `npm run start:prod` | Runs the compiled application with Node.js. |
| `npm test` | Runs unit tests with Jest, a test runner. |
| `npm run test:e2e` | Runs end-to-end tests, which start the whole application and call it like a real client. |
| `npm run lint` | Runs oxlint, a fast tool that reports likely mistakes. |
| `npm run format` | Runs Prettier, which rewrites files with consistent formatting. |

Build and run production mode:

```bash
npm run build
npm run start:prod
```

`start:prod` runs `node dist/main`. The `dist` folder contains JavaScript, not TypeScript. This
matters in Docker images and deployment pipelines (automated steps that build and release the
application): build first, then run the compiled output.

!!! tip "Do not use the dev server in production"

    `start:dev` watches files, prints extra logs and restarts on changes. It is slower and uses more
    memory than the compiled application. Production should run `node dist/main` under a process
    manager or container orchestrator.

## The NestJS CLI

The CLI generates code so you do not have to remember file layout conventions. These commands use
a **schematic**, a generator that creates files and updates the module registration for you. The
short `nest g` form means the same as `nest generate`.

```bash
nest generate module users
nest generate controller users
nest generate service users
```

Short forms work too:

```bash
nest g module users
nest g controller users
nest g service users
```

The `resource` schematic generates a whole CRUD feature. CRUD stands for create, read, update and
delete, the four basic operations on stored data. It includes DTOs (classes that describe request
data) and an entity class (a class that maps to a database table). A schematic can generate more
files than you need, so inspect the result and remove or adjust parts you do not use:

```bash
nest g resource users
```

It asks which transport layer to use (REST, GraphQL, WebSockets, microservices) and whether to
generate CRUD entry points. For this book, choose REST and yes.

Other useful commands:

```bash
nest new project-name     # create a project
nest build                # compile to dist/
nest start --watch        # run in development mode
nest info                 # show Node, npm and Nest versions
nest add @nestjs/swagger  # run a package's Nest schematic
```

The CLI is a convenience, not magic. Every generated file is ordinary TypeScript you can edit or
delete.

## Common mistakes

- **Putting business logic in controllers.** Controllers should parse input and delegate. Logic in a
  controller is hard to reuse and hard to test.
- **Creating services with `new`.** That bypasses dependency injection and makes testing harder.
  Declare the dependency in the constructor.
- **Forgetting to register a provider.** A class with `@Injectable()` is not available until it is
  listed in a module's `providers` or exported by an imported module.
- **Importing files with the wrong relative path.** Use `./` for siblings and `../` for parents.
  Watch the extension: TypeScript imports usually omit `.ts`.
- **Assuming `main.ts` is the application.** It only bootstraps. The application is the module graph.
- **Running the dev server in production.** Build and run the compiled output.
- **Installing NestJS packages with mismatched major versions.** Keep `@nestjs/*` packages on the
  same major version.

## Best practices

- Create a feature module per domain area (`users`, `orders`, `payments`), not one module per class.
- Keep controllers thin and services focused.
- Use DTOs (data transfer objects: classes that describe the shape of data crossing the API
  boundary) for every request body and query object. [Chapter 12](validation.md) explains how.
- Enable global validation and a global exception filter early, not after the first security review.
- Use `ConfigModule` for environment variables instead of reading `process.env` everywhere.
- Commit the lockfile.
- Keep the generated tests and add new ones as features grow.

## Advanced knowledge

NestJS is built around an **IoC container**. IoC means Inversion of Control: instead of your code
creating its own objects, the framework creates them and hands them over. At startup the container
scans **metadata** (extra information attached to classes by decorators), instantiates providers
(creates real objects from their classes) in dependency order, and stores them for reuse. When a request arrives, the router calls the controller
method that matches the method and path, after running the steps configured for that route.

Those steps have names you will see in NestJS logs and examples:

| Step | What it is | Why it exists |
|---|---|---|
| **Middleware** | Code that runs before the route handler for every matching request. | Parsing, logging or adding a request ID (a unique label for one request). |
| **Guard** | A yes-or-no check that decides whether a request may continue. | Authentication and permissions. |
| **Interceptor** | Code that wraps the handler and can run before and after it. | Logging, caching or changing the response shape. |
| **Pipe** | Code that transforms or validates an input value. | Turning `"42"` into `42`, or rejecting bad data. |
| **Filter** | Code that catches an exception and turns it into a clean response. | Returning a useful error instead of a crash. |

An **exception** is an error that interrupts normal execution. The table names the request pipeline:
middleware runs first, then guards decide access, interceptors can wrap the work, pipes prepare the
inputs, the controller runs, and filters format exceptions if something fails.
[Chapter 11](lifecycle.md) follows one request through these steps in detail.

The framework supports multiple **transport layers**. The same service can be called from an HTTP
controller, a WebSocket gateway, a microservice message handler or a scheduled job. This is why
business logic belongs in services: the transport is replaceable, the logic is not.

NestJS also has a **standalone application** mode for scripts and CLI tools:

```ts
const app = await NestFactory.createApplicationContext(AppModule);
const service = app.get(UsersService);
await service.importUsers();
await app.close();
```

`createApplicationContext` starts the module and provider system without opening an HTTP server.
`app.get` asks NestJS for the registered `UsersService`, then the script calls its import method and
closes the application context when the work finishes. This is useful for one-off jobs such as
importing data or sending a scheduled report.

This is useful for seed scripts and background workers, where no HTTP server is needed.

## Practice

!!! example "Exercise 6.1: A tasks endpoint"

    Create a new project called `tasks-api`. Add a `GET /tasks` route that returns an array of three
    tasks, each with `id`, `title` and `done`. Then add `GET /tasks/:id` that returns one task or a
    `404` response when the id does not exist.

    You only need what this chapter covered. Routing details come in [Chapter 08](controllers.md); try it first, then
    read ahead if you get stuck.

<details>
<summary>Hints</summary>

- A route parameter is declared with `@Get(':id')` and read with `@Param('id')`.
- To return a `404`, throw `new NotFoundException('Task not found')` from `@nestjs/common`.
- Keep the array in a service, not in the controller.

</details>

<details>
<summary>One possible solution</summary>

```ts title="src/tasks.service.ts"
import { Injectable, NotFoundException } from '@nestjs/common';

export interface Task {
  id: string;
  title: string;
  done: boolean;
}

@Injectable()
export class TasksService {
  private readonly tasks: Task[] = [
    { id: '1', title: 'Learn NestJS', done: false },
    { id: '2', title: 'Build an API', done: false },
    { id: '3', title: 'Write tests', done: false },
  ];

  findAll(): Task[] {
    return this.tasks;
  }

  findOne(id: string): Task {
    const task = this.tasks.find((item) => item.id === id);
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }
}
```

```ts title="src/tasks.controller.ts"
import { Controller, Get, Param } from '@nestjs/common';
import { TasksService } from './tasks.service';

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get()
  findAll() {
    return this.tasksService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.tasksService.findOne(id);
  }
}
```

```ts title="src/tasks.module.ts"
import { Module } from '@nestjs/common';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';

@Module({
  controllers: [TasksController],
  providers: [TasksService],
})
export class TasksModule {}
```

Import `TasksModule` into `AppModule`, then:

```bash
curl http://localhost:3000/tasks/2
# {"id":"2","title":"Build an API","done":false}

curl -i http://localhost:3000/tasks/99
# HTTP/1.1 404 Not Found
# {"message":"Task not found","error":"Not Found","statusCode":404}
```

</details>

## Summary

- NestJS is an application framework on top of Node.js and TypeScript.
- Modules group features, controllers handle HTTP, providers contain shared logic.
- Dependency injection supplies dependencies instead of classes creating them.
- Decorators attach the metadata that NestJS reads at startup.
- NestJS runs on Express by default and can use Fastify instead.
- `nest new`, `nest generate` and the npm scripts cover most everyday commands.
- Development uses watch mode; production runs compiled JavaScript from `dist/`.

## Related chapters

- Previous: [TypeScript](../typescript/from-zero.md)
- Next: [Modules](modules.md): how NestJS organises an application into independent parts.
- After that: [Controllers](controllers.md): routes, parameters and responses.
