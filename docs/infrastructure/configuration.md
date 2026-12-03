# Configuration

Every application runs in more than one place. On your laptop the database may be a container with a
simple password. In production it is a managed service with a different host, a different user and a
secret that must never appear in Git. The code should be the same in both places. The **configuration**
is what changes.

This chapter teaches how to load configuration, how to validate it at startup, how to read it with
types, and how to keep secrets out of source control and logs. It uses the official `@nestjs/config`
package for the loading and validation parts, and the OWASP guidance for the secret-handling policy.

## What you will learn

- What configuration is, and why it does not belong in source code
- Environment variables, `.env` files and precedence rules
- How `ConfigModule` and `ConfigService` work
- Required values with `getOrThrow()` and defaults with `get()`
- Typed configuration with `registerAs()` and `ConfigType`
- Startup validation with a Standard Schema library or a custom function
- Namespaced configuration and async module registration
- Feature flags, conditional modules and variable expansion
- How to separate development, test and production configuration
- How to store, rotate and leak-check secrets
- How to test configuration, including failure cases

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Configuration** | Values that describe how the application behaves in one environment. |
| **Environment** | One deployment target, such as development, test or production. |
| **Environment variable** | A named value the operating system passes to the process. |
| **`.env` file** | A text file of key-value pairs loaded for local development. |
| **Namespace** | A named group of related configuration values. |
| **Validation** | Checking configuration at startup and stopping on bad values. |
| **Secret** | A value that grants access when known, such as a password or signing key. |
| **Rotation** | Replacing a secret with a new value and retiring the old one. |
| **Feature flag** | A configuration value that enables or disables a feature. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Loading | `.env` files, real variables and precedence |
| Reading | `ConfigService`, defaults, `getOrThrow()` and typed namespaces |
| Validation | Standard Schema, a custom `validate()` and startup failure |
| Modules | Async configuration, `forRootAsync()` and conditional modules |
| Environments | Development, test, staging and production differences |
| Secrets | Storage, least privilege, rotation and leak response |
| Operations | Caching, expansion, reload behaviour and safe logs |
| Testing | Validation unit tests and provider overrides |

## The problem: values that change

Imagine this line inside a service:

```ts
const url = 'postgresql://admin:hunter2@localhost:5432/shop';
```

The line works on one machine. It fails when the database moves. It also puts a password in Git, in
code review, in editor history and in every copy of the repository. Rotating the password would
require a code change and a deployment.

**Configuration** is the set of values that describe how an application should behave in a particular
environment: ports, database URLs, feature flags, timeouts, mail sender addresses, storage buckets and
credentials. The code reads those values at startup instead of containing them.

An **environment** is one deployment target: development on your machine, test in continuous
integration, staging before release, production for users. Each environment has its own values.

An **environment variable** is a named value that the operating system passes to a process. Node.js
exposes them on `process.env`, a plain object of strings:

```ts
console.log(process.env.NODE_ENV);
```

If `NODE_ENV` was set to `production`, this prints `production`. If it was never set, it prints
`undefined`. Note the type: environment variables are always strings, even when they look like
numbers or booleans, so `process.env.PORT` is `"3000"`, not `3000`.

## Configuration is loaded, validated, then used

The order matters. A typical NestJS process does this:

```mermaid
flowchart TD
    A[Read environment variables and .env files] --> B[Validate and convert the values]
    B --> C[Build ConfigService and namespaced config objects]
    C --> D[Create modules that receive configuration]
    D --> E[Start accepting requests]
```

If validation fails, the process should stop immediately with a message that names the missing or
malformed value. A server that starts with a missing database URL and fails on the first request is
harder to operate: the failure appears later, in a less obvious place, sometimes only for one route.

## Install `@nestjs/config`

```bash
npm install @nestjs/config
```

The package uses `dotenv` internally to read `.env` files. Install the validation library you choose
separately; the examples below use Zod through the Standard Schema interface.

## Register the module

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
    }),
  ],
})
export class AppModule {}
```

`forRoot()` loads and parses the default `.env` file from the directory the process was started in,
merges those values with real environment variables, and registers `ConfigService`. `isGlobal: true`
lets every module inject `ConfigService` without importing `ConfigModule` again. `cache: true` keeps
read values in memory, which avoids repeated `process.env` lookups on a hot path.

The precedence rule is important: a real environment variable wins over the value in the `.env` file.
That is usually what you want, because the deployment platform sets the real value. Pass
`override: true` if a `.env` file should win instead, for example in a local setup that deliberately
replaces a stale exported value.

## Read values with `ConfigService`

```ts title="src/database/database.service.ts"
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class DatabaseService {
  constructor(private readonly config: ConfigService) {}

  describe() {
    const host = this.config.get<string>('DATABASE_HOST', 'localhost');
    const port = this.config.get<number>('DATABASE_PORT', 5432);
    const url = this.config.getOrThrow<string>('DATABASE_URL');

    return { host, port, url };
  }
}
```

`get<T>()` reads a key and returns `T | undefined`. The second argument is a default used when the
key is absent. `getOrThrow<T>()` throws when the value is `undefined`, and its return type does not
include `undefined`, so later code does not need a fallback check.

The `get<number>()` call is a **type hint**, not a conversion. The underlying value is still whatever
the environment provided, usually a string. If a numeric setting must really be a number, convert and
validate it during configuration, as the validation section shows. Do not rely on a `get<number>()`
annotation to parse `"5432"`.

Never print a configuration object in full. A single debug log can publish every secret the process
holds.

## Group related settings into a namespace

A growing application has dozens of settings. Passing `DATABASE_HOST`, `DATABASE_PORT` and
`DATABASE_POOL_SIZE` around by name is workable but easy to mistype. A **namespace** groups them under
one typed object.

```ts title="src/config/database.config.ts"
import { registerAs } from '@nestjs/config';

export default registerAs('database', () => ({
  host: process.env.DATABASE_HOST ?? 'localhost',
  port: Number(process.env.DATABASE_PORT ?? 5432),
  url: process.env.DATABASE_URL ?? '',
  poolSize: Number(process.env.DATABASE_POOL_SIZE ?? 10),
}));
```

`registerAs('database', factory)` returns a provider description with a `KEY` property. The factory
runs after `ConfigModule` has loaded the environment, so `process.env` is already merged. The object
it returns becomes readable as `database.host`, `database.port` and so on.

Register the factory in the root module:

```ts title="src/app.module.ts (relevant imports)"
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import databaseConfig from './config/database.config.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [databaseConfig],
    }),
  ],
})
export class AppModule {}
```

Now a service can read nested values by path or inject the namespace directly:

```ts title="src/database/database.service.ts"
import { Inject, Injectable } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import databaseConfig from '../config/database.config.js';

@Injectable()
export class DatabaseService {
  constructor(
    @Inject(databaseConfig.KEY)
    private readonly database: ConfigType<typeof databaseConfig>,
  ) {}

  poolSize() {
    return this.database.poolSize;
  }
}
```

`ConfigType<typeof databaseConfig>` extracts the return type of the factory, so `poolSize` is typed as
`number` in the whole application. The injection token is `databaseConfig.KEY`, not the string
`'database'`. This is the recommended typed style for feature configuration.

## Validate at startup

Typed access is useful while writing code, but TypeScript disappears at runtime. A value that is
missing, empty or malformed still reaches the process. **Startup validation** rejects a bad
configuration before the server begins listening.

### Validation with a Standard Schema

`@nestjs/config` accepts any schema that implements the Standard Schema specification. Zod, Valibot
and ArkType all implement it.

```bash
npm install zod
```

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { z } from 'zod';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: z.object({
        NODE_ENV: z
          .enum(['development', 'production', 'test', 'provision'])
          .default('development'),
        PORT: z.coerce.number().int().min(1).max(65535).default(3000),
        DATABASE_URL: z.string().min(1),
        JWT_SECRET: z.string().min(32),
      }),
    }),
  ],
})
export class AppModule {}
```

The schema says: `NODE_ENV` must be one of four names and defaults to `development`; `PORT` arrives as
a string and is converted to an integer in the allowed range, defaulting to `3000`; `DATABASE_URL` and
`JWT_SECRET` have no default, so a missing value stops the application. `z.coerce.number()` is
required because environment variables are strings.

`ConfigService` serves the values returned by the schema, so `PORT` is a real number after this step.
Unknown variables such as `PATH` do not fail validation by default. Every failing declared variable is
reported rather than only the first, each formatted as `PATH: message` and joined by newlines.

The option object can carry library-specific settings:

```ts title="src/app.module.ts (excerpt)"
ConfigModule.forRoot({
  validationSchema: z.object({
    NODE_ENV: z.string().default('development'),
  }),
  validationOptions: {
    libraryOptions: {},
  },
});
```

Joi is still supported, but it must be version 18 or later because that version implements Standard
Schema. For a new project, a modern Standard Schema library is the simpler choice.

### Validation with a custom function

A team that already uses `class-validator` can validate the environment with a function instead:

```ts title="src/config/env.validation.ts"
import { plainToInstance } from 'class-transformer';
import { IsEnum, IsInt, IsString, Max, Min, validateSync } from 'class-validator';

enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

class EnvironmentVariables {
  @IsEnum(Environment)
  NODE_ENV!: Environment;

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT!: number;

  @IsString()
  DATABASE_URL!: string;
}

export function validate(config: Record<string, unknown>) {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length > 0) {
    throw new Error(errors.toString());
  }

  return validated;
}
```

```ts title="src/app.module.ts (excerpt)"
import { validate } from './config/env.validation.js';

ConfigModule.forRoot({
  isGlobal: true,
  validate,
});
```

`plainToInstance` creates a class instance from the plain environment object.
`enableImplicitConversion` converts `"3000"` to a number for the `PORT` property, so `@IsInt()`
applies to a number. `skipMissingProperties: false` makes every declared property required unless it
has a validation decorator that allows absence. The function must be synchronous. If it throws,
bootstrap stops.

Do not write both `validationSchema` and `validate` for the same setting group. Pick one style so
there is one source of truth for required values.

## Configuration files and environment files

`ConfigModule` can read more than `.env`. `envFilePath` accepts one path or an array, and the first
match wins when a variable exists in several files:

```ts
ConfigModule.forRoot({
  envFilePath: ['.env.development.local', '.env.development'],
});
```

`ignoreEnvFile: true` ignores files completely and reads only real environment variables. That is the
usual production setting: the platform injects variables, and no `.env` file exists in the image.
Node.js can also load a file itself with `--env-file` or `process.loadEnvFile()`; in that case keep
`ignoreEnvFile: true` so only one loader is responsible.

Custom configuration files can be factories that return any object. They are not validated by
`validationSchema`, which applies to environment variables only, so validate inside the factory when
the file matters:

```ts title="src/config/http.config.ts"
export default () => {
  const port = Number(process.env.HTTP_PORT ?? 3000);

  if (!Number.isInteger(port) || port < 1024 || port > 49151) {
    throw new Error('HTTP_PORT must be an integer between 1024 and 49151');
  }

  return { port };
};
```

### Variable expansion

`expandVariables: true` lets one value refer to another with `${NAME}` syntax:

```dotenv
APP_URL=https://app.example.com
SUPPORT_EMAIL=support@${APP_URL}
```

This uses `dotenv-expand`. Expansion is convenient for URLs but can hide dependencies between
variables. Do not use it to build secrets from other secrets; set the final value explicitly.

## Async configuration

A module that needs configuration often cannot receive it at import time. NestJS modules support
`forRootAsync()` with a factory, a class or an existing provider. Here is a database client style
example using `ConfigService`:

```ts title="src/database/database.module.ts"
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: 'DATABASE_OPTIONS',
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        url: config.getOrThrow<string>('DATABASE_URL'),
        maxConnections: config.get<number>('DATABASE_POOL_SIZE', 10),
      }),
    },
  ],
  exports: ['DATABASE_OPTIONS'],
})
export class DatabaseModule {}
```

`inject` names the providers the factory needs. `useFactory` runs during module initialization, so it
can read validated configuration. Importing `ConfigModule` without calling `forRoot()` again is enough:
the root module already registered it, and here the import only makes the dependency visible. A module that exposes its own `forRootAsync()` follows the same
pattern with an options interface and an async options type; `@nestjs/config` does not change that
mechanism, which is explained in [Chapter 07](../nestjs/modules.md).

## Feature flags and conditional modules

A **feature flag** is a configuration value that enables or disables a feature without a new code
deployment. Flags are useful for gradual rollout and for turning off an integration during an
incident, but they add branches that must be tested. Validate a flag as a boolean, not as a free
string.

`ConditionalModule` from `@nestjs/config` loads another module based on an environment variable:

```ts title="src/app.module.ts (excerpt)"
import { ConditionalModule } from '@nestjs/config';
import { MailModule } from './mail/mail.module.js';

@Module({
  imports: [
    ConditionalModule.registerWhen(MailModule, 'MAIL_ENABLED'),
  ],
})
export class AppModule {}
```

With this form, the module loads unless `MAIL_ENABLED` is `false` (case-insensitive). If the variable
is undefined, the module loads. You can also pass a function that receives `process.env` and returns
a boolean, which is clearer when the condition is not a single flag.

Do not make security controls optional through a flag. A flag that can disable authorization, CSRF
protection or TLS turns a configuration mistake into a vulnerability.

## Development, test and production

Configuration differs by environment, and so do the risks:

| Environment | Typical source | What must be true |
|---|---|---|
| Development | `.env` file, local containers | Safe defaults, no real customer data, verbose errors acceptable |
| Test | Inline values or a test file | Deterministic, isolated database, cheap password hashing |
| Staging | Platform variables or secret manager | Production-like, separate credentials, real TLS |
| Production | Secret manager or platform secrets | Least privilege, rotation plan, no debug endpoints |

A `.env` file is a development convenience. It is not a secret manager. Anyone with repository access
can read a committed file, and it is copied into backups, CI logs and support bundles. Keep `.env` in
`.gitignore` and commit a `.env.example` with names and safe placeholder values instead. The example
file documents what the application needs without revealing anything.

Production secrets belong in a system designed for them: your cloud provider's secret manager, a
dedicated vault, or the platform's encrypted environment configuration. That system should support
audit logs, access control and rotation. [Chapter 50](../advanced/production-deployment.md) covers deployment, and the security policy is in
[Chapter 27](../security/application-security.md).

## Secrets: a working policy

A **secret** is a value that grants access when known: a password, signing key, API token, private
key or connection string that contains a password. Treat it differently from ordinary configuration
such as a page size or a feature flag.

- Keep secrets out of Git, container images, frontend bundles and documentation.
- Give each environment and each service its own credentials.
- Grant the minimum permission the service needs, scoped to the resources it uses.
- Load secrets at startup from the approved source. Do not fetch them per request.
- Never log secrets, and configure request logging to redact authorization headers, cookies and
  query strings that may carry tokens.
- Rotate on a schedule and immediately after suspected exposure. Have a tested procedure, not a plan
  written during the incident.
- Separate encryption keys from the data they protect, and restrict who can read them.
- Keep a short, current inventory of which service uses which secret, so rotation does not break an
  unknown consumer.

A **leak** in a public repository cannot be fixed by deleting the commit. Assume the value is
compromised and rotate it first. History rewrites, force pushes and repository deletion do not reach
forks, clones, caches or automated scanners.

After rotation, verify the old credential no longer works. A common failure is rotating the value in
one place while a second deployment, cron job or worker still uses the old one.

## Testing configuration

Configuration code deserves tests because a mistake there stops the whole application.

A unit test for a validation function is small and fast:

```ts title="test/env.validation.spec.ts"
import { validate } from '../src/config/env.validation.js';

describe('environment validation', () => {
  it('rejects a missing database URL', () => {
    expect(() =>
      validate({ NODE_ENV: 'test', PORT: '3000' }),
    ).toThrow();
  });

  it('converts the port to a number', () => {
    const result = validate({
      NODE_ENV: 'test',
      PORT: '3000',
      DATABASE_URL: 'postgresql://localhost/test',
    });

    expect(result.PORT).toBe(3000);
  });
});
```

For module tests, override the configuration provider rather than reading the developer's `.env`
file. A test that passes only on one machine is not a test:

```ts title="test/database.module.spec.ts (excerpt)"
const moduleRef = await Test.createTestingModule({
  imports: [DatabaseModule],
})
  .overrideProvider('DATABASE_OPTIONS')
  .useValue({ url: 'postgresql://localhost/test', maxConnections: 1 })
  .compile();
```

Also test the failure path you rely on in production: start the application with a required variable
missing and confirm that it exits with a clear message and a non-zero status. That behavior is what
protects you from a half-configured deployment.

## Common mistakes

- **Reading `process.env` all over the code.** Values bypass validation and types, and become hard to
  find. Read through `ConfigService` or an injected namespace.
- **Trusting `get<number>()` to convert.** The generic is a compile-time hint only.
- **Starting without required values.** Validate at startup and fail fast.
- **Committing `.env`.** Commit `.env.example` and ignore the real file.
- **Using one secret everywhere.** Separate environments and services, with least privilege.
- **Logging the configuration object.** One line can expose every credential.
- **Assuming a restart picks up changed environment variables.** Most platforms require a new
  deployment or process; document how each environment reloads configuration.
- **Changing a flag without a test.** Feature flags create alternate paths through the code.
- **Leaving a debug route enabled in production.** It often bypasses the controls the rest of the
  application enforces.

## Practice

!!! example "Exercise 28.1: Remove a required value"

    Delete `DATABASE_URL` from your local environment file and start the application. Confirm that it
    stops before listening, and that the message names the variable.

!!! example "Exercise 28.2: Type a namespace"

    Move the mail settings into a `registerAs('mail', ...)` factory. Inject it with `ConfigType` and
    change a field name. Confirm that the compiler reports every place that still uses the old name.

!!! example "Exercise 28.3: Find the leak"

    Add `console.log(config)` to a temporary route, call it, and list every value that must never be
    logged. Remove the route and write a redaction rule for the logger instead.

!!! example "Exercise 28.4: Split the environments"

    Create development, test and production configuration with different database URLs. Prove that a
    test run cannot connect to the development database.

## Summary

- Configuration is the part of the application that changes between environments.
- Environment variables are strings; validate and convert them once at startup.
- `ConfigModule.forRoot()` loads values, and `ConfigService` reads them with `get()` or `getOrThrow()`.
- `registerAs()` and `ConfigType` give related settings a typed namespace.
- A Standard Schema or a custom `validate()` function stops the application on bad configuration.
- Async module registration is how other modules receive configuration through dependency injection.
- A `.env` file is for development. Production secrets belong in a managed secret store.
- Rotate exposed secrets first, then investigate. Deleting a commit is not remediation.
- Test both accepted and rejected configuration, including startup failure.

## Related chapters

- Previous: [Security](../security/application-security.md)
- Next: [HTTP Clients](http-clients.md)
- [Modules](../nestjs/modules.md)
- [Providers and DI](../nestjs/providers.md)
- [Security](../security/application-security.md)
- [Observability](../advanced/observability.md)
- [Deployment](../advanced/production-deployment.md)
