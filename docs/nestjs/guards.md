# Guards

A guard answers one question before a controller runs: may this request continue? The answer is
usually based on authentication, roles, ownership or an API key. If the answer is no, the guard stops
the request and NestJS returns an error response.

Guards run after middleware and before pipes, interceptors and the controller. That position is
important. A guard can read the route and the request headers, but it cannot trust the request body,
because validation has not run yet.

## What you will learn

- What `CanActivate` does
- The difference between authentication and authorization
- How to write an API key guard and a bearer token guard
- How to attach user data to the request
- How to build a roles guard with `Reflector`
- How to make some routes public
- How global guards and guard order work
- How to test a guard

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Guard** | A class that decides whether a request may reach the route. |
| **Authentication** | Proving who the caller is. |
| **Authorization** | Deciding what an authenticated caller may do. |
| **Principal** | The identity attached to the request, usually `request.user`. |
| **Role** | A named permission group, such as `admin` or `editor`. |
| **Public route** | A route that skips a global authentication guard. |
| **`Reflector`** | A NestJS helper that reads metadata set by decorators. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Difference | Authentication proves identity; authorization decides access |
| Contract | `canActivate`, `ExecutionContext` and async guards |
| Scope | Global, controller, route and execution order |
| Strategies | A bearer token guard and Passport guards |
| Policy | Public routes, roles, permissions and ownership |
| Cost | What runs on every request and how to keep it cheap |
| Testing | Guard unit tests and denied requests end to end |

## Authentication and authorization

These are different failures and deserve different status codes.

- **Authentication** asks "who are you?" If the answer is missing or invalid, return `401
  Unauthorized`.
- **Authorization** asks "are you allowed?" If the identity is valid but lacks permission, return
  `403 Forbidden`.

A guard can perform both, but keep the checks separate in your head. A missing token is not the same
as a valid token for a user without the admin role. Clients and monitoring systems need to tell the
difference.

## The guard contract

A guard implements `CanActivate`:

```ts title="src/common/guards/api-key.guard.ts"
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.header('x-api-key');
    const expected = this.config.get<string>('API_KEY');

    if (!expected || provided !== expected) {
      throw new UnauthorizedException('A valid API key is required');
    }

    return true;
  }
}
```

`canActivate` may return a boolean, a promise of a boolean, or an observable of a boolean. Returning
`false` makes NestJS throw `ForbiddenException`. Throwing a specific exception gives a more accurate
status and message.

The API key comparison above is simple but not constant time. For a public production API, use a
secret manager and a constant-time comparison where the threat model requires it. Never put the
expected key in source control.

## Reading the execution context

`ExecutionContext` extends `ArgumentsHost` and adds the handler and class:

```ts title="src/common/guards/guard-context.ts (fragment)"
const request = context.switchToHttp().getRequest<Request>();
const response = context.switchToHttp().getResponse<Response>();
const handler = context.getHandler();
const controller = context.getClass();
```

Use `getHandler()` and `getClass()` when a guard needs metadata from `@SetMetadata`, `@Roles()` or a
custom decorator. Use `switchToHttp()` for HTTP. A guard can also support WebSockets or RPC by
switching on `context.getType()`, but most applications use separate guards for those transports.

### Non-HTTP contexts

A guard is not always an HTTP guard. `context.getType()` returns `'http'`, `'ws'` or `'rpc'` depending
on the transport. `switchToHttp()` on a WebSocket context returns the wrong objects, and a cast such
as `getRequest<Request>()` hides the problem from TypeScript.

```ts title="src/auth/transport-aware.guard.ts (fragment)"
if (context.getType() === 'ws') {
  const client = context.switchToWs().getClient();
  return this.authenticateSocket(client);
}

if (context.getType() === 'http') {
  return this.authenticateHttp(context);
}

return false;
```

A WebSocket guard usually reads a token from the handshake or the first message, not from an HTTP
`Authorization` header. Keep the transport-specific token extraction separate and return the same
small user object to the rest of the application.

## Guard scope and order

Guards can be method-scoped, controller-scoped or global:

| Scope | Registration | Typical use |
|---|---|---|
| Method | `@UseGuards(Guard)` on the handler | One special route |
| Controller | `@UseGuards(Guard)` on the controller | Every route in one feature |
| Global | `APP_GUARD` provider | Authentication by default |

NestJS runs global guards first, then controller guards, then method guards. Inside one
`@UseGuards(...)` call, the guards run from left to right. Global authentication followed by
controller role checks is a common order. If a global role guard runs before the authentication
guard, it has no `request.user` to inspect.

Use the narrowest scope that expresses the rule. A controller-level guard is easier to audit than a
collection of method decorators, while a method-level guard is appropriate for one exceptional route.
Do not put a global guard on the application and then repeat it on every controller; duplicate checks
add latency and make the order harder to understand.

## A bearer token guard

A bearer guard reads the `Authorization` header, verifies the token, and attaches the user to the
request.

```ts title="src/auth/auth.types.ts"
import { Request } from 'express';

export type AuthenticatedUser = {
  id: string;
  email: string;
  roles: string[];
};

export type AuthenticatedRequest = Request & {
  user?: AuthenticatedUser;
};
```

```ts title="src/auth/auth.guard.ts"
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { TokenService } from './token.service';
import { AuthenticatedRequest } from './auth.types';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('A bearer token is required');
    }

    const user = await this.tokens.verify(token);

    if (!user) {
      throw new UnauthorizedException('The token is invalid or expired');
    }

    request.user = user;
    return true;
  }
}
```

`TokenService.verify` is your token implementation. It might verify a JWT, look up a session or call
an identity provider. The guard does not care; it only needs a user or `null`.

Attach the guard to a controller:

```ts title="src/reports/reports.controller.ts (fragment)"
import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';

@UseGuards(AuthGuard)
@Controller('reports')
export class ReportsController {
  @Get()
  findAll() {
    return this.reports.findAll();
  }
}
```

Every route in the controller now requires a valid bearer token. To protect one route, put
`@UseGuards(AuthGuard)` on the method instead. To protect the application by default, register the
guard globally.

## Passport guards

Many NestJS applications do not write token verification by hand. `@nestjs/passport` wraps a Passport
strategy in a guard:

```ts title="src/auth/jwt-auth.guard.ts"
import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {}
```

The string `'jwt'` must match a registered Passport strategy. The strategy validates the token and
returns the user, and the guard attaches that user to `request.user`. You can override
`handleRequest` to customize the error, but keep the default `401` behaviour unless the product needs
a different message.

Use `JwtAuthGuard` exactly like the hand-written `AuthGuard`:

```ts title="src/reports/reports.controller.ts (fragment)"
@UseGuards(JwtAuthGuard)
@Controller('reports')
export class ReportsController {}
```

The same rules apply: derive the user from the verified strategy, not from a request body, and check
roles or ownership in a later guard. [Chapter 25](../security/nestjs-authentication.md) covers Passport strategies and the login flow.

## Making authentication global

A global guard is safer than remembering `@UseGuards` on every controller. Register it with
`APP_GUARD`:

```ts title="src/app.module.ts (fragment)"
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './auth/auth.guard';
import { RolesGuard } from './auth/roles.guard';

@Module({
  providers: [
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {}
```

Global guards run in registration order. Put authentication before role checks. A roles guard needs
`request.user`; if it runs first, there is no user to inspect.

A global auth guard would also protect the login route and the health check. Mark those routes as
public.

## Public routes

Create a metadata decorator:

```ts title="src/auth/public.decorator.ts"
import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
```

Add `Reflector` to the guard constructor, then start `canActivate` with the metadata check:

```ts title="src/auth/auth.guard.ts (fragment)"
const isPublic = this.reflector.getAllAndOverride<boolean>(
  IS_PUBLIC_KEY,
  [context.getHandler(), context.getClass()],
);

if (isPublic) {
  return true;
}

// The rest of canActivate verifies the token and attaches request.user.
```

Use it on the login endpoint:

```ts title="src/auth/auth.controller.ts (fragment)"
@Public()
@Post('login')
login(@Body() body: LoginDto) {
  return this.auth.login(body);
}
```

`getAllAndOverride` checks the handler first and the controller second. A method-level decorator can
override a controller-level value. `getAllAndMerge` is useful when both levels should contribute, but
for a boolean public flag, override is the expected behaviour.

Be careful with `@Public()` on a controller. It makes every route public. Use it only for a controller
that is intentionally public, such as documentation or health checks.

## Roles

A role guard checks metadata set by a `@Roles()` decorator.

```ts title="src/auth/roles.decorator.ts"
import { SetMetadata } from '@nestjs/common';

export type Role = 'user' | 'editor' | 'admin';
export const ROLES_KEY = 'roles';

export const Roles = (...roles: Role[]) =>
  SetMetadata(ROLES_KEY, roles);
```

```ts title="src/auth/roles.guard.ts"
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedRequest } from './auth.types';
import { Role, ROLES_KEY } from './roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!required || required.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    if (!request.user) {
      throw new UnauthorizedException('Authentication is required');
    }

    const allowed = required.some((role) =>
      request.user?.roles.includes(role),
    );

    if (!allowed) {
      throw new ForbiddenException('You do not have the required role');
    }

    return true;
  }
}
```

Use it after authentication:

```ts title="src/admin/admin.controller.ts (fragment)"
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin')
@Controller('admin')
export class AdminController {}
```

The order in `@UseGuards` matters. `AuthGuard` runs first, attaches `request.user`, and then
`RolesGuard` reads the roles. If the global auth guard is registered, you only need
`@UseGuards(RolesGuard)` here, but the global order still matters.

`required.some(...)` means any listed role is enough. Use `required.every(...)` when the route needs
all roles. Document the choice; "admin or editor" and "admin and editor" are very different rules.

## Resource ownership

Roles are coarse. A user with the `editor` role may still be forbidden from editing another user's
report. Resource ownership needs a guard or policy that loads the resource and compares its owner
with the authenticated user.

```ts title="src/reports/report-owner.guard.ts"
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedRequest } from '../auth/auth.types';
import { ReportsService } from './reports.service';

@Injectable()
export class ReportOwnerGuard implements CanActivate {
  constructor(private readonly reports: ReportsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest & { params: { id: string } }>();

    const report = await this.reports.findById(request.params.id);

    if (!report) {
      throw new NotFoundException('Report not found');
    }

    if (report.ownerId !== request.user?.id) {
      throw new ForbiddenException('You do not own this report');
    }

    return true;
  }
}
```

Use it after authentication:

```ts title="src/reports/reports.controller.ts (fragment)"
@UseGuards(AuthGuard, ReportOwnerGuard)
@Patch(':id')
update(@Param('id') id: string, @Body() body: UpdateReportDto) {
  return this.reports.update(id, body);
}
```

The guard loads the report, so the service may load it again. That is an extra query. If the cost
matters, attach the loaded resource to the request in a request-scoped service, or move the ownership
check into a policy used by the service. Do not accept `ownerId` from the body as proof of ownership.

For a resource that should be hidden from users who cannot see it, return `404` instead of `403`.
Both choices are valid, but document the policy. A `403` confirms that the record exists; a `404`
reveals less.

## Guards run before validation

A guard sees the raw request. The body has not passed through `ValidationPipe`, and interceptors have
not run. Do not read `request.body` in an authorization decision unless the raw shape is safe and
intentional.

This is a common security mistake:

```ts title="src/reports/reports.controller.ts (unsafe fragment)"
@Post()
create(@Body() body: CreateReportDto) {
  // The guard already decided based on body.ownerId,
  // but the body may be invalid or contain attacker-controlled values.
}
```

A client can send any `ownerId` it wants. Derive the owner from `request.user.id` in the service, not
from the body. If authorization depends on a resource, load the resource and compare its owner with
the authenticated user inside the service or a dedicated policy.

## Async guards and performance

A guard may call a database or identity provider. That work happens on every protected request, so
cache what is safe to cache and avoid an extra query for data already in the token.

Do not put a slow report query in a guard. A guard should answer the access question, not build the
response. If the service needs the same resource, load it once and pass the result through a
request-scoped service or a small cache.

A guard that returns an observable must complete:

```ts title="src/auth/feature-flag.guard.ts (fragment)"
import { map, Observable } from 'rxjs';

canActivate(context: ExecutionContext): Observable<boolean> {
  return this.flags.isEnabled('reports').pipe(
    map((enabled) => enabled),
  );
}
```

If the observable never emits, the request never reaches the controller.

## Testing a guard

A guard can be tested with a fake execution context. The fake needs only the methods the guard uses:

```ts title="test/api-key.guard.spec.ts"
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ApiKeyGuard } from '../src/common/guards/api-key.guard';

function contextWithKey(key?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        header: (name: string) =>
          name === 'x-api-key' ? key : undefined,
      }),
    }),
  } as unknown as ExecutionContext;
}

it('rejects a missing key', () => {
  const guard = new ApiKeyGuard({
    get: () => 'secret',
  } as never);

  expect(() => guard.canActivate(contextWithKey())).toThrow(
    UnauthorizedException,
  );
});
```

For a roles guard, include `getHandler`, `getClass` and a fake `Reflector`, or use a real `Reflector`
instance with metadata. Test these cases:

- No token, which should produce `401`.
- Valid token but missing role, which should produce `403`.
- Valid token and allowed role, which should return `true`.
- A public route, which should bypass authentication.

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Using `false` for a missing token | The client receives `403` instead of `401`. | Throw `UnauthorizedException`. |
| Checking roles before authentication | `request.user` is undefined. | Register and run the auth guard first. |
| Trusting `body.ownerId` | A client can claim another user's resource. | Derive the owner from `request.user`. |
| Protecting only the controller you remember | New routes are accidentally public. | Use a global auth guard and explicit `@Public()`. |
| Marking a whole controller public | Every route skips authentication. | Mark only the intended methods. |
| Doing heavy database work in a guard | Every request becomes slower. | Cache or move work into the service. |
| Returning an observable that never emits | The request hangs. | Ensure it completes with a boolean. |
| Forgetting to export `Reflector` metadata | The roles guard sees no roles. | Use the same key and import the decorator. |
| Assuming guards validate input | Raw, invalid bodies reach authorization logic. | Validate in pipes and derive authority from trusted data. |

## Practice

!!! example "Exercise 17.1: Add an API key"

    Protect a `/internal/reports` controller with `ApiKeyGuard`. Return `401` for a missing key and
    for a wrong key. What is the difference between returning `false` and throwing the exception?

!!! example "Exercise 17.2: Add an editor role"

    Create a route that allows `editor` or `admin`, but not `user`. Use `@Roles()` and `RolesGuard`.
    Then change the rule to require both roles and explain the difference.

!!! example "Exercise 17.3: Make login public"

    Register `AuthGuard` globally. Add `@Public()` to the login route. Confirm that login works while
    the reports route still requires a token. What happens if the public decorator is placed on the
    controller instead of the method?

## Summary

- Guards decide whether a request may reach the route.
- Authentication failures are `401`; authorization failures are `403`.
- Guards run before pipes, so the body is not validated yet.
- Attach the authenticated user to `request.user` in the auth guard.
- Use `Reflector` and metadata decorators for roles and public routes.
- Register global guards in the right order: authentication, then authorization.
- Derive ownership from the authenticated user, not from client input.
- Test the missing, invalid, forbidden and allowed cases.

## Related chapters

- Previous: [Pipes](pipes.md)
- Next: [Interceptors](interceptors.md)
- Custom decorators and `Reflector`: [Decorators](decorators.md)
- Error responses: [Error Handling](error-handling.md)
- Request lifecycle: [Request Lifecycle](lifecycle.md)
- Authentication systems: [Chapter 25](../security/nestjs-authentication.md)
