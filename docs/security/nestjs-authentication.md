# Passport Auth

Authentication connects the idea of proving a caller's identity to the framework that handles the request. NestJS has guards and providers that let you add authentication, but choosing and operating the credential system is still your application's responsibility.

The current NestJS documentation describes a first-party `@nestjs/authentication` package. It provides a global guard, decorators, server-side sessions, password hashing and extension points. Passport is a separate, strategy-based approach that many existing NestJS applications use. This book does not treat Passport as removed. Use the approach your application already supports, and do not run two global authentication systems side by side without a reason.

This chapter shows the first-party package for a new password sign-in, then shows the smaller Passport form for an existing project.

## What you will learn

- How an authentication module, a credential provider and a guard fit together
- How a global guard protects routes by default and how `@Public()` opens specific routes
- How to check passwords with `PasswordHasher` without returning the stored hash
- How to read the current user in a controller with `@CurrentUser()`
- Why validation and authentication solve different problems
- How session expiry and sign-out work at a high level
- How a Passport local strategy is written and wired
- Which security tests an authentication flow needs

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Provider** | A class that verifies one kind of credential, such as a bearer token or a session cookie. |
| **Registry** | The package's list of providers that the guard consults. You add to it with `registerProvider()`. |
| **Global guard** | A guard registered once that runs before every route. |
| **`@Public()`** | A decorator that skips the global guard for a route or controller. |
| **Session** | Server-side record of a sign-in. The browser holds only a random cookie that points to it. |
| **Password hasher** | The component that turns a password into a one-way hash and checks a password against it. |
| **Strategy** | A Passport plug-in that verifies one credential format. |
| **Decorator** | A `@Name()` marker placed on a class, method or parameter to add behaviour. [Chapter 17](../nestjs/guards.md) explains guards and decorators in more detail. |

## Feature map

A sign-in feature is more than a form and a password comparison. Before you implement it, list the paths a real account can take and the controls each path needs.

| Area | Questions for this feature |
|---|---|
| Core flow | How do sign-up, sign-in, sign-out and current-user lookup work? |
| Credentials | How are passwords hashed and checked? What does the response look like when an email is unknown? |
| Route exposure | Which routes are public? Does every other route require a signed-in user? |
| Session lifecycle | How long does a session last? Where is it stored? How is it ended? |
| Configuration | Where do secrets, cookie settings and public URLs come from? |
| Errors | Which response means missing credentials, wrong credentials or a deleted account? |
| Security | Is HTTPS used? Is CSRF protection enabled? Are failed attempts limited? |
| Performance | How much memory does one password hash use? Can a burst of sign-ins overload the server? |
| Testing | Are accepted and rejected flows tested through the real Nest application? |

[Chapter 12](../nestjs/validation.md) owns validation and [Chapter 27](application-security.md) owns the full application security policy.

## Install the package

Run this command in the root of an existing NestJS application:

```bash
npm install @nestjs/authentication
```

It adds the package to `dependencies` and updates the lock file. Use the package manager the project already uses. Request validation uses the `class-validator` and `class-transformer` setup from [Chapter 12](../nestjs/validation.md), so do not install duplicates for this chapter.

## The building blocks

A **credential provider** understands one kind of proof. The package's guard asks each registered provider whether the request carries a credential it accepts. A provider you write extends one of the package's provider base classes and calls `registerProvider()` on the `AuthenticationRegistry`.

The official README shows this pattern for a bearer-token provider:

```ts title="src/auth/jwt-auth.provider.ts (pattern from the official README)"
import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  JwtBearerProvider,
} from '@nestjs/authentication';
import { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class JwtAuth extends JwtBearerProvider<User> {
  constructor(
    private readonly users: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  validate({ sub }: { sub?: string }) {
    return sub ? this.users.findById(sub) : null;
  }
}
```

The README says the `validate()` method receives the decoded JWT claims and returns the user, or `null` when the user is not valid. The claim type in the example above is simplified. Check the exact `JwtClaims` type in the package before you copy it.

The guard runs before each route handler:

```mermaid
flowchart TD
    A[HTTP request] --> B[Global authentication guard]
    B --> C{Is the route marked @Public?}
    C -->|Yes| F[Controller handler runs]
    C -->|No| D[Registered providers check the credential]
    D --> E{Does a provider accept it and return a user?}
    E -->|No| G[401 Unauthorized]
    E -->|Yes| H[User attached to the request]
    H --> F
```

A controller then reads the attached user with `@CurrentUser()`.

A useful separation of responsibilities is:

- A **repository** reads and writes user data. Chapters 21 and 22 own the database code.
- A **credential service** checks a password and returns a safe user object.
- A **provider** tells the guard which credential it accepts and who the user is.
- A **controller** defines HTTP routes and turns service results into responses.
- The **package guard** checks authentication before protected route code runs.

## Define a safe user shape

A database record can contain private fields that must never leave the repository. The example uses this public shape. It has no password hash.

```ts title="src/users/user.ts"
export type User = {
  id: string;
  email: string;
  roles: string[];
};
```

The repository can keep a separate row type that includes `passwordHash`. Always map the row to `User` before you return it from an endpoint or write it to a log.

The services below depend on a repository with these operations. Implement them with the ORM your project uses.

```ts title="src/users/users.repository.ts (interface used by this chapter)"
import type { User } from './user.js';

export abstract class UsersRepository {
  abstract findById(id: string): Promise<User | null>;
  abstract findByEmail(email: string): Promise<User | null>;
  abstract findCredentials(
    email: string,
  ): Promise<{ user: User; passwordHash: string | null } | null>;
  abstract createWithPassword(
    email: string,
    passwordHash: string,
  ): Promise<User>;
  abstract updatePasswordHash(id: string, passwordHash: string): Promise<void>;
}
```

This is an interface example, not a complete repository. The lookup that returns `passwordHash` is used only by the credential service.

## Validate sign-up and sign-in input

Validation checks the shape and limits of incoming data. Authentication checks whether the submitted password belongs to an account. A well-formed email and password do not prove that the caller owns the account.

```ts title="src/auth/auth.dto.ts"
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class SignUpDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;
}

export class SignInDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MaxLength(4096)
  password!: string;
}
```

Sign-up enforces a minimum length. Sign-in does not repeat the minimum, so a password created under an older rule still works. The maximum length stops very large inputs from reaching the hasher.

A DTO is enforced only when a validation pipe is active. Register the global pipe once in `main.ts`, as [Chapter 12](../nestjs/validation.md) shows. A TypeScript annotation alone does not check data that arrives from a request. The maximum accepted password size is also a security choice: do not silently trim passwords, because that changes the secret the user entered.

## Hash and verify passwords with `PasswordHasher`

The official NestJS page describes `PasswordHasher` as a scrypt-based hasher. Scrypt is a password hashing function available in Node.js through `crypto.scrypt`. The page says it runs on the libuv thread pool, so it does not block the event loop. The page also says each hash records the parameters it was made with, and that `needsRehash()` tells you which stored hashes should be upgraded after you raise the cost.

Nest provides `PasswordHasher` as an injectable provider.

Its `hash()` method creates a scrypt hash, `verify()` checks a password against a stored hash, and `needsRehash()` tells you whether a successful sign-in should upgrade an older hash. For an unknown account or an account without a password, pass `undefined` as the stored hash: the hasher checks a dummy hash so response time does not reveal whether the email exists. The service below follows the current official example.

```ts title="src/auth/credentials.service.ts"
import { ConflictException, Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class CredentialsService {
  constructor(
    private readonly users: UsersRepository,
    private readonly passwords: PasswordHasher,
  ) {}

  async register(email: string, password: string): Promise<User> {
    if (await this.users.findByEmail(email)) {
      throw new ConflictException('Unable to create this account');
    }

    const passwordHash = await this.passwords.hash(password);
    return this.users.createWithPassword(email, passwordHash);
  }

  async verify(email: string, password: string): Promise<User | null> {
    const found = await this.users.findCredentials(email);
    const valid = await this.passwords.verify(password, found?.passwordHash ?? undefined);
    if (!valid || !found?.passwordHash) {
      return null;
    }

    if (this.passwords.needsRehash(found.passwordHash)) {
      const upgradedHash = await this.passwords.hash(password);
      await this.users.updatePasswordHash(found.user.id, upgradedHash);
    }

    return found.user;
  }
}
```

`register()` checks for an existing account, hashes the password and stores only the hash. A unique constraint in the database must still protect the email, because two sign-up requests can race.

`verify()` returns the safe `User` on success and `null` otherwise. It never returns the hash. It also performs a dummy password check when the account or hash is missing, which helps avoid exposing account existence through response time. A successful check may upgrade an older hash while the submitted password is available.

The hash has a deliberate memory cost. The official page gives OWASP's recommended scrypt setting as about 128 MiB per operation. Many simultaneous sign-ins can use a large amount of memory. Rate-limit sign-in, measure memory use on the target machine, and keep the hashing asynchronous.

## Configure the module and make sign-in routes public

Register the authentication module once in the root module. The official page shows `session.absoluteTtl` and `session.idleTtl` as session options.

```ts title="src/app.module.ts"
import { Module } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    AuthenticationModule.forRoot({
      session: {
        absoluteTtl: '14d',
        idleTtl: '3d',
      },
    }),
    UsersModule,
    AuthModule,
  ],
})
export class AppModule {}
```

- `absoluteTtl` is the maximum session age, even for an active user. `'14d'` means 14 days.
- `idleTtl` expires a session after a period with no requests. `'3d'` means 3 days.

These values are security decisions for your product, not universal defaults. The module registers a global guard, so from this point every route requires a signed-in user unless it is marked `@Public()`.

The official page also says that sessions are stored in memory until a store is registered, and that `NODE_ENV=production` makes startup fail in that state. Register a durable session store before you deploy. The package's `AuthenticationStorage.registerSource()` method is the documented way to register one. Its store interfaces are described in the official guide.

```ts title="src/auth/auth.module.ts"
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { CredentialsService } from './credentials.service.js';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [CredentialsService],
})
export class AuthModule {}
```

Sign-up and sign-in cannot require a session that does not exist yet. The controller is marked `@Public()`, verifies the password through the credential service, and calls `SignInService.signIn()`. The official page says `signIn()` creates the session and sets the session cookie on the response, so the controller does not need `@Res()`.

```ts title="src/auth/auth.controller.ts"
import {
  Body,
  Controller,
  HttpCode,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { Public, SignInService } from '@nestjs/authentication';
import { CredentialsService } from './credentials.service.js';
import { SignInDto, SignUpDto } from './auth.dto.js';

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentials: CredentialsService,
    private readonly signIn: SignInService,
  ) {}

  @Post('sign-up')
  async signUp(@Body() body: SignUpDto) {
    const user = await this.credentials.register(body.email, body.password);
    await this.signIn.signIn(user.id, { method: 'password' });
    return { id: user.id, email: user.email };
  }

  @Post('sign-in')
  @HttpCode(200)
  async signInWithPassword(@Body() body: SignInDto) {
    const user = await this.credentials.verify(body.email, body.password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    await this.signIn.signIn(user.id, { method: 'password' });
    return { id: user.id, email: user.email };
  }
}
```

- `@Public()` on the class skips the global guard for both routes. Keep this class limited to routes that are meant to be public, or move public sign-in routes into a separate controller.
- `@HttpCode(200)` changes the default `201 Created` status of a `POST` to `200 OK` for sign-in.
- Unknown email and wrong password return one message, so the response does not reveal which emails exist.

A successful sign-in looks like this on the wire. The cookie attributes match the official page:

```http
POST /auth/sign-in HTTP/1.1
Content-Type: application/json

{ "email": "alice@example.com", "password": "correct horse battery staple" }
```

```http
HTTP/1.1 200 OK
Set-Cookie: __Host-sid=8f3c...c21; Path=/; Secure; HttpOnly; SameSite=Lax
Content-Type: application/json

{ "id": "u_42", "email": "alice@example.com" }
```

The response contains no password hash.

## Read the current user

A protected route receives the signed-in user with `@CurrentUser()`:

```ts title="src/users/me.controller.ts"
import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { User } from './user.js';

@Controller('me')
export class MeController {
  @Get()
  getProfile(@CurrentUser() user: User) {
    return user;
  }
}
```

The controller does not take a user ID from the request body or query and trust it. The user comes from the validated credential. The response should still include only the fields that this endpoint is meant to show.

For a route that guests may also call, the official README uses `@Authenticate({ optional: true })`. The parameter type then includes `null`:

```ts
import { Controller, Get } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import type { User } from '../users/user.js';

@Controller()
export class GreetingController {
  @Authenticate({ optional: true })
  @Get('greeting')
  greeting(@CurrentUser() user: User | null) {
    return user ? `Hello, ${user.email}` : 'Hello, guest';
  }
}
```

Use `@Public()` for routes that do not need any user information. Use `@Authenticate({ optional: true })` when the route should recognise a signed-in user but still work for guests.

## Cookies, CSRF and HTTPS

A session cookie is a bearer credential: anyone who holds it can act as the owner until the server ends the session. The official page says the `__Host-sid` cookie is `HttpOnly`, `Secure` and `SameSite=Lax`, holds a random token, and that the server stores only a SHA-256 hash of that token.

- `HttpOnly` prevents browser JavaScript from reading the cookie. It does not stop cross-site scripting from sending requests on the user's behalf.
- `Secure` means the browser sends the cookie only over HTTPS. Serve production sign-in over HTTPS.
- `SameSite=Lax` limits when browsers send the cookie on cross-site requests, but it does not replace an explicit CSRF defence.

The official page says that the module ignores the session cookie on unsafe methods (`POST`, `PUT`, `PATCH`, `DELETE`) and on WebSocket handshakes when the request comes from another origin. Judgement uses the `Sec-Fetch-Site`, `Origin` and `Host` headers. If a separate frontend runs on another origin, list it in `session.trustedOrigins`.

On Nest 12.1 or later, the official page also says to call `app.enableCsrfProtection()` in `main.ts`, using the same `trustedOrigins`. It refuses cross-origin writes to every route, with a 403.

CORS controls whether browser JavaScript from another origin may read a response. It is not authentication and it does not stop a non-browser client from calling your API. [Chapter 15](../nestjs/middleware.md) covers middleware and [Chapter 27](application-security.md) covers the security policy.

## Use Passport when the project needs its strategy model

Passport is an authentication library built on strategies. A **strategy** verifies one credential format. For example, a local strategy checks an email and password, and a JWT strategy checks a bearer token.

NestJS integrates Passport through `@nestjs/passport`. The official Passport recipe says that for any Passport strategy you need `@nestjs/passport` and `passport`, plus the strategy package itself. For a local strategy, the recipe installs `passport-local` and its type definitions:

```bash
npm install @nestjs/passport passport passport-local
npm install --save-dev @types/passport-local
```

The strategy class extends `PassportStrategy(Strategy)`. Passport calls `validate()` with the username and password fields. The recipe shows `super({ usernameField: 'email' })` as the way to read `email` instead of the default `username`:

```ts title="src/auth/local.strategy.ts"
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-local';
import { CredentialsService } from './credentials.service.js';

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly credentials: CredentialsService) {
    super({ usernameField: 'email' });
  }

  async validate(email: string, password: string) {
    const user = await this.credentials.verify(email, password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return user;
  }
}
```

The recipe's guard extends `AuthGuard('local')`. The name `'local'` is the strategy name that `passport-local` registers:

```ts title="src/auth/local-auth.guard.ts"
import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class LocalAuthGuard extends AuthGuard('local') {}
```

```ts title="src/auth/auth.controller.ts (Passport form)"
import { Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { User } from '../users/user.js';
import { LocalAuthGuard } from './local-auth.guard.js';

@Controller('auth')
export class AuthController {
  @Post('sign-in')
  @HttpCode(200)
  @UseGuards(LocalAuthGuard)
  signIn(@Req() request: { user: User }) {
    return { id: request.user.id, email: request.user.email };
  }
}
```

The guard runs the strategy before the handler. The recipe says the user returned from `validate()` is placed on `req.user`, and the handler runs only if validation succeeds. Passport does not create a session by itself. Your application decides whether to add session support or to issue a token after the sign-in succeeds. Do not mix the Passport guard and the first-party global guard without a clear design.

Install only the strategies the application uses. If you copy an older tutorial, check its hashing algorithm, error behaviour and session setup first.

## Extend the flow carefully

Real projects need more than a password and a session. The official NestJS authentication guide describes these extension points:

- **Email verification:** a one-use link marks an address as verified. The mail sending and public URL belong to your application.
- **Password reset:** a random, expiring, one-use link. The official guide says a reset ends the account's sessions.
- **Two-factor authentication (TOTP):** the guide describes pending sessions, recovery codes and a separate encryption key for the TOTP secret.
- **OpenID Connect sign-in:** the guide describes state checks and ID token verification before a user is signed in.
- **Access and refresh tokens:** configured through the `accessToken` option, which needs a signing key and an issuer and audience.
- **API keys:** keys shown once, stored as verifiers and revocable. An API key does not replace user permissions.
- **Session management:** users can list and end their sessions. The official guide documents a sign-out-everywhere call.

Add only the features the application needs. Each one adds routes, storage and failure paths that you must test. Read the official [Authentication guide](https://docs.nestjs.com/security/authentication) for the exact options before you use any of them.

## Testing the authentication boundary

A **unit test** checks one class without starting the whole application. For example, test that the credential service returns `null` for a wrong password and never returns a hash.

An **end-to-end test** starts the Nest application and sends HTTP requests through its routes, guards, pipes and exception filters. Cover at least these cases:

1. A valid sign-up creates a user and sets a session cookie.
2. The response body does not contain `passwordHash`.
3. A request with a valid session reaches a protected route.
4. A request with no cookie, or an invalid cookie, is rejected with 401.
5. An unknown email and a wrong password return the same failure message.
6. A validation failure does not create an account or a session.
7. Sign-out ends the server session, not only the browser cookie.
8. Production startup fails when a required durable store is missing.
9. Authentication logs do not contain passwords, cookies or reset links.

Do not lower the production hashing cost to make tests faster. If a test needs a different setup, read the package's testing guidance before you change the hasher.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| No global validation pipe | DTO decorators do not run | Register the pipe in `main.ts` or with `APP_PIPE` |
| Returning a database row | `passwordHash` or internal fields leak | Map the row to a safe user shape |
| Making a whole controller public | Every route in it skips the guard | Mark only the routes that need it |
| Trusting a user ID from the body | A caller can act as another account | Take the user from the validated credential |
| Using in-memory sessions in production | Restarts end sessions and instances disagree | Register a shared durable store |
| Account-specific error messages | The response reveals which emails exist | Return one generic failure message |
| Treating CORS as a login check | A non-browser client can still call the API | Enforce authentication on the server |
| Running two global guard systems | The order of checks is unclear | Choose one authentication stack |
| Testing only successful sign-in | Expiry and rejection bugs go unnoticed | Test accepted and rejected paths |

## Practice

!!! example "Exercise 25.1: Protect the catalogue"

    Make `GET /products` public with `@Public()`, and keep `POST /products` behind the global guard. Send both requests with and without a session cookie, and record the status codes.

!!! example "Exercise 25.2: Fail the same way twice"

    Sign in with an unknown email, then with a known email and a wrong password. Compare the status and body. Explain why neither response may include the password hash.

!!! example "Exercise 25.3: Check the store requirement"

    Start the application with `NODE_ENV=production` and no durable session store registered. Read the startup error, then find the store registration in the official guide and describe what it needs.

!!! example "Exercise 25.4: Read an existing Passport project"

    Find a project that uses `@nestjs/passport`. Name the strategy that checks the credential, the place where the user is attached to the request, and the routes that skip the guard.

## Summary

- The first-party `@nestjs/authentication` package provides a global guard, `@Public()`, `@Authenticate()` and `@CurrentUser()`.
- A provider verifies one credential type and is added to the `AuthenticationRegistry` with `registerProvider()`.
- `PasswordHasher` hashes and verifies passwords. Hashes stay inside the credential service and repository.
- A DTO needs a runtime validation pipe, and sign-in needs generic error messages and rate limiting.
- `@Public()` is an explicit exception to the global guard, not a whole-controller shortcut.
- Production needs a durable store, HTTPS, secret management and a sign-out design.
- Passport strategies remain a valid approach for existing applications. Their lifecycle is still your responsibility.
- Test accepted and rejected requests through the real Nest application.

## Related chapters

- Previous: [Authentication Basics](authentication-fundamentals.md)
- Next: [Authorization](authorization.md)
- [Validation](../nestjs/validation.md)
- [Error Handling](../nestjs/error-handling.md)
- [Guards](../nestjs/guards.md)
- [Security](application-security.md)
- [Prisma](../databases/prisma.md)
- [TypeORM](../databases/typeorm.md)
