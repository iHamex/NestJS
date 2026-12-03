# Security

Application security is the work of preventing unauthorized people from reading data, changing data or using a service in ways its owners did not intend. It is not one package or one guard. It is a set of small, testable decisions across request parsing, authentication, authorization, database access, configuration, error handling and operations.

This chapter gives a practical map of those controls for a NestJS backend. It does not repeat the complete lessons owned by other chapters: DTO validation belongs to [Chapter 12](../nestjs/validation.md), middleware and adapter setup to [Chapter 15](../nestjs/middleware.md), database query safety to Chapters 20 to 23, error contracts to [Chapter 14](../nestjs/error-handling.md), and production operations to [Chapter 50](../advanced/production-deployment.md).

## What you will learn

- How to reason about assets, attackers and trust boundaries
- What the OWASP Top 10:2025 risk categories mean for a backend
- Why input validation, authentication and authorization are separate controls
- How to protect secrets, cookies, tokens and server endpoints
- How current NestJS CSRF protection, CORS and rate limiting fit together
- How to reduce injection, cross-site scripting, server-side request forgery and file risks
- How to log security events without recording credentials
- How to rotate secrets and check the software supply chain
- How to test failure paths and maintain a production security checklist

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Threat model** | A short description of assets, attackers and trust boundaries. |
| **Trust boundary** | A place where data moves from a less trusted system to a more trusted one. |
| **Injection** | Input that changes the meaning of a query or command. |
| **XSS** | Cross-site scripting: attacker content runs as code in a browser. |
| **CSRF** | Cross-site request forgery: a browser sends an unwanted state-changing request. |
| **CORS** | Browser rules for which origins may read a response. |
| **SSRF** | Server-side request forgery: the server is tricked into fetching an attacker's URL. |
| **Rate limit** | A bound on operations per caller per time window. |
| **Fail closed** | A failed security check denies access instead of allowing it. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Reasoning | Assets, attackers, trust boundaries and abuse cases |
| Risk list | OWASP Top 10:2025 categories in backend terms |
| Input | Validation, allowlists, output encoding and safe queries |
| Browser state | CSRF protection, cookie settings and CORS |
| Abuse | Rate limits, account protection and proxy trust |
| Outbound risk | SSRF, redirects and response validation |
| Cryptography | Hashing, encryption, random tokens and key storage |
| Secrets | Storage, rotation and revocation |
| Supply chain | Lockfiles, audit, signatures and image scanning |
| Failure | Failing closed, safe errors and no secret logging |
| Testing | Direct API tests for denied and hostile requests |
| Release | A production checklist tied to the real deployment |

## Begin with what needs protection

A **threat model** is a short description of what an application must protect, who might try to misuse it, and where the system trusts input or another system. It helps a team spend effort on realistic risks rather than adding security features without a reason.

For a shop API, important assets may include customer passwords, orders, payment references, staff permissions and the availability of the service. A trust boundary may be where JSON from a browser enters a controller, where an API calls an external service, or where one tenant's data is separated from another's.

For each endpoint, ask:

1. What data or action is valuable here?
2. Who can send this request, and what can they control?
3. What must be true before the request is parsed, authenticated, authorized and stored?
4. What happens if a dependency times out or gives malformed data?
5. What evidence would help detect abuse without exposing secrets?

For example, `POST /orders/:id/refund` must authenticate the caller, authorize the caller for this exact order, confirm that the order can be refunded, use a safe payment-provider call, prevent duplicate refunds, and log the outcome without logging credentials. No single decorator proves all of these conditions.

## The OWASP Top 10:2025 in plain English

The OWASP Top 10 is an awareness list of broad web application risk categories, not a complete checklist and not a substitute for threat modeling or testing. This table translates its current 2025 categories into questions a NestJS team can ask. The first column names the risk; the second explains its meaning; the final column points to the kind of code review that finds it.

| Category | Plain-English meaning | Example review question |
|---|---|---|
| A01 Broken Access Control | A caller can read or change something outside their permission. | Does every record operation check the caller and the exact record? |
| A02 Security Misconfiguration | A service or framework is exposed with unsafe settings. | Are debug output, permissive CORS, default secrets or open admin routes present? |
| A03 Software Supply Chain Failures | A dependency, build tool or release path introduces unsafe code. | Are dependencies reviewed, updated and locked, and are install scripts trusted? |
| A04 Cryptographic Failures | Sensitive data is exposed or protected with the wrong cryptography. | Are passwords hashed, transport encrypted and keys stored separately? |
| A05 Injection | Untrusted input changes a query or command's meaning. | Are database values parameterized and external commands avoided or safely built? |
| A06 Insecure Design | The flow has no safe rule for abuse or failure. | Can a workflow be called out of order or an operation repeated? |
| A07 Authentication Failures | An attacker can guess, steal, reuse or bypass credentials. | Are sign-in, recovery, MFA, session expiry and revocation covered? |
| A08 Software or Data Integrity Failures | Untrusted code or data is accepted as trusted. | Are webhooks, serialized data, dependencies and update processes verified? |
| A09 Security Logging and Alerting Failures | Important abuse is not visible or alerts do not reach anyone. | Are auth failures and access denials observable without secrets in logs? |
| A10 Mishandling of Exceptional Conditions | Errors or partial failures leave the application unsafe. | Does a failed permission check deny access, and are partial operations recoverable? |

The table helps organize a review. It does not claim that each category is fixed by one library. The [OWASP Top 10:2025](https://owasp.org/Top10/2025/) page has the current category descriptions.

## Validation, authentication and authorization are separate controls

**Input validation** asks whether a value has an allowed shape and meaning. For example, an order ID may need to be a UUID and a quantity may need to be a positive integer within a business limit.

**Authentication** asks who sent the request. **Authorization** asks whether that caller may perform this operation on the chosen resource. These controls are independent, and Nest runs them in a fixed order:

```mermaid
flowchart TD
    A[Middleware: parse the body, apply limits] --> B[Global guard: authenticate the caller]
    B --> C[Route guard: authorize the action with raw values]
    C --> D[Pipe: validate and transform the DTO]
    D --> E[Handler: authorize the exact record in the service]
    E --> F[Perform the operation]
```

Guards run before pipes, so an authorization check placed in a guard sees route parameters as strings, before validation has run. That is why checks that need a validated value or a loaded record belong in the service, after the record is fetched, as [Chapter 26](authorization.md) shows. A failed check then denies the request before any database read the handler would have made.

Validation does not make a query safe from injection, and a valid ID does not grant permission to read that record. Use DTOs and validation pipes from [Chapter 12](../nestjs/validation.md), parameterized database operations from [Chapters 20 to 22](../databases/database-fundamentals.md), and policies from [Chapter 26](authorization.md).

Prefer allowlists for structured fields: a status may be one of `draft`, `paid` or `cancelled`. For free text, set reasonable length and size limits without rejecting legitimate punctuation or languages. Use a maintained HTML sanitizer if the product deliberately accepts HTML. Validation is not output encoding and does not make arbitrary HTML safe.

## Protect browser credentials and state-changing requests

Browsers automatically attach matching cookies to many requests. An attacker can exploit this behavior by causing a signed-in browser to send an unwanted change request. This is **cross-site request forgery (CSRF)**.

NestJS provides built-in `app.enableCsrfProtection()`. It reads `Sec-Fetch-Site` and `Origin` and rejects a cross-origin state-changing request before middleware, guards and controllers run.

Call it immediately after creating the application and before `init()` or `listen()`. Keep `trustedOrigins` and `exclude` narrow.

The check does not cover `GET`, `HEAD` or `OPTIONS`, so those handlers must not change server state. A WebSocket upgrade needs its own origin and authentication checks.

```ts title="src/main.ts (relevant setup)"
const app = await NestFactory.create(AppModule);
app.enableCsrfProtection({
  trustedOrigins: ['https://app.example.com'],
});
await app.listen(process.env.PORT ?? 3000);
```

This code enables the framework check and trusts one explicitly named frontend origin. Import `NestFactory` and `AppModule` as in the project's normal bootstrap file. Do not add `trustedOrigins: ['*']`: the official API requires serialized origins, and a broad trust policy defeats the protection.

The protection uses browser-origin signals, not a synchronizer token. A request that carries neither Fetch Metadata nor Origin is allowed, because it may come from a non-browser client, and `X-Forwarded-Host` is ignored.

Configure the proxy to preserve the public host, or set the documented trusted-origin option. If the deployment needs older clients or a different threat model, use a token-based CSRF defense supported by the adapter. Read the [NestJS CSRF documentation](https://docs.nestjs.com/security/csrf) before adding exclusions.

A session cookie should normally be `Secure`, `HttpOnly`, and set with an explicit `SameSite` policy. `SameSite` helps, but it is not a general replacement for a CSRF defense, especially when sibling subdomains are not equally trusted. Cookie and session details are covered in [Chapter 25](nestjs-authentication.md).

### CORS is not authentication

**Cross-origin resource sharing (CORS)** tells browsers which web origins may read a response. It does not prevent a command-line client, bot or server from calling the API, and it does not check the user's permissions.

Allow only the frontend origins the application serves. Be especially careful with credentials: reflecting any request origin while allowing credentials can let an attacker-controlled site make authenticated browser requests and read their responses. The Express and Fastify adapters have different default allowed-method lists, so configure the methods the API needs explicitly. [Chapter 15](../nestjs/middleware.md) owns the Nest adapter-specific CORS setup; the [official CORS guide](https://docs.nestjs.com/security/cors) documents exact options.

## Limit online abuse

A **rate limit** bounds how many operations a caller can make in a time window. It can reduce password guessing, reset-email flooding, scraping and accidental overload. It does not replace authentication or eliminate distributed denial-of-service attacks.

Nest's `@nestjs/throttler` supports named limits, route overrides, skipped routes, custom tracking and storage. Its `ttl` value is in milliseconds. The default store is in-process memory, which does not coordinate counters across multiple server instances. Use shared storage for a distributed deployment. Behind a proxy, trust only the known proxy addresses; blindly trusting a client-supplied forwarded IP lets an attacker change their own tracker identity.

This configuration allows at most ten requests per minute for routes protected by the throttler guard:

```ts title="src/app.module.ts (relevant imports)"
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 10 }],
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
```

`ttl` is the counting window in milliseconds, and `limit` is the number of requests allowed in that window. The guard is global because `APP_GUARD` registers it across the application. To make sign-in stricter, use `@Throttle({ default: { limit: 3, ttl: 60_000 } })` on the sign-in handler. A route-level override narrows this limit for that endpoint. Import the decorator from `@nestjs/throttler`.

For sign-in, consider both an IP-based limit and an account-based limit. An IP-only limit can punish people who share a network, while an account-only limit can let an attacker lock out a target. Avoid permanent account lockout triggered by unauthenticated requests because it can be used as a denial-of-service attack. [Chapter 25](nestjs-authentication.md) shows where login limits attach; the exact configuration and proxy tracker behavior are in the [Nest rate-limiting guide](https://docs.nestjs.com/security/rate-limiting).

## Prevent injection and unsafe output

**Injection** happens when data is treated as executable instructions. A SQL query assembled by concatenating a search term can let input alter the query:

```ts title="src/reports/reports.repository.ts (unsafe, do not copy)"
const rows = await this.db.query(
  `SELECT id, title FROM reports WHERE title = '${title}'`,
);
```

A `title` of `x' OR '1'='1` changes the condition and returns every report. The safe form binds the
value instead of pasting it into the statement:

```ts title="src/reports/reports.repository.ts (parameterized)"
const rows = await this.db.query(
  'SELECT id, title FROM reports WHERE title = $1',
  [title],
);
```

The database receives the statement and the value separately, so the value cannot become SQL syntax.
Use the ORM's parameterized query APIs and review raw SQL carefully. Database chapter 20 owns SQL and
query safety.

**Cross-site scripting (XSS)** happens when a browser executes attacker-controlled content as code. Validate and constrain input, but also encode output for its context. If the application stores rich HTML, sanitize it with a maintained HTML sanitizer. `HttpOnly` cookies limit token theft but do not stop injected code from sending requests as the user.

**Server-side request forgery (SSRF)** happens when an attacker influences a server to fetch an internal or unexpected URL. If a feature fetches a user-supplied URL, allowlist schemes and hosts, reject private or link-local destinations as appropriate, re-check redirects and DNS resolution, set timeouts and response-size limits, and do not expose cloud metadata endpoints. A string that passes URL parsing is not automatically safe to fetch.

```ts title="src/previews/preview.service.ts (host allowlist)"
const ALLOWED_HOSTS = new Set(['images.example.com', 'cdn.example.com']);

function assertAllowed(raw: string): URL {
  const url = new URL(raw);

  if (url.protocol !== 'https:') {
    throw new BadRequestException('Only HTTPS URLs are allowed');
  }
  if (!ALLOWED_HOSTS.has(url.hostname)) {
    throw new BadRequestException('This host is not allowed');
  }

  return url;
}
```

The check runs before the request and again after any redirect. Blocking only a private IP string is
not enough, because a host name can resolve to a different address later.

For uploads, treat file names, extensions and `Content-Type` as untrusted claims. Enforce size limits, inspect content with an appropriate method, generate storage names, store outside executable web roots and serve with safe content headers. Full upload and object-storage guidance belongs to [Chapter 36](../realtime/file-uploads.md).

## Use cryptography and secrets for the right job

A password is hashed because the application should not recover it. A session or reset token is generated with a cryptographically secure random generator. A TOTP seed is encrypted because the server must read it to verify a code. These are different jobs.

Keep signing keys, database credentials, mail credentials and encryption keys out of source control and logs. Give each environment and service only the secrets it needs. Keep encryption keys separate from the data they protect.

Plan how to rotate or revoke a compromised key before an incident happens. Environment variables are a common development interface, not automatically a complete production secret-management system. [Chapter 28](../infrastructure/configuration.md) owns configuration and secrets; consult the [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html).

Use HTTPS for production API endpoints. Security headers such as HSTS and content security policy can reduce browser risk, but their configuration belongs with the adapter and deployment layers. Nest's current `app.useSecurityHeaders()` is introduced in [Chapter 15](../nestjs/middleware.md). Do not copy a policy without understanding which web pages and clients it affects.

## Rotate secrets without downtime

**Secret rotation** is replacing a credential with a new one and retiring the old one. You rotate because a
value leaked, because a person left, or because a policy says so. Rotation is a procedure, not a click, and
it must be rehearsed before an incident.

A signing key that signs tokens is the hardest case, because tokens already issued with the old key must
keep working until they expire. Accept both keys for that window.

```ts title="src/config/jwt.config.ts (excerpt)"
export const jwtKeys = {
  current: process.env.JWT_KEY_CURRENT!,
  previous: process.env.JWT_KEY_PREVIOUS,
};
```

```ts title="src/auth/token.service.ts (excerpt)"
verify(token: string) {
  try {
    return this.jwt.verify(token, { key: jwtKeys.current });
  } catch (error) {
    if (!jwtKeys.previous) throw error;
    return this.jwt.verify(token, { key: jwtKeys.previous });
  }
}
```

The order matters. Sign with the current key only, verify with the current key first, then the previous
one. After the longest token lifetime has passed, remove the previous key.

A database password is easier because connections can be recreated:

1. Create a second database user with the same permissions.
2. Deploy the new password to the application.
3. Confirm the old user has no active connections.
4. Remove the old user.

A leaked secret is not a rotation; it is an incident. Rotate immediately, then read the access logs for the
period the secret was exposed. Deleting the old value from the environment does not remove it from shell
history, CI logs, crash dumps or a container image layer.

## Check the software supply chain

The **software supply chain** is everything between the source you wrote and the process that runs in
production: the packages you install, the packages those packages install, the registry that serves them,
the lockfile that pins them, the build image, and the container image you deploy. An attacker does not need
to break your code if they can publish a malicious version of something your code imports.

Four checks cover most of the risk.

### 1. Commit the lockfile and install from it

`package-lock.json` records the exact version and integrity hash of every installed package. `npm install`
may update it; `npm ci` installs exactly what it records and fails if the two disagree, which is what CI
should run.

```bash
npm ci
```

```text
added 412 packages, and audited 413 packages in 4s
```

A lockfile is only useful if it is reviewed. A pull request that changes hundreds of resolved versions is
a supply-chain change, not a formatting change.

### 2. Audit production dependencies in CI

`npm audit` compares installed versions against a vulnerability database and reports advisories.

```bash
npm audit --omit=dev --audit-level=high
```

```text
found 0 vulnerabilities
```

`--omit=dev` skips test and build tools, which do not ship. `--audit-level=high` makes the command exit
non-zero only for high and critical findings, so a low-severity advisory in a transitive package does not
block every build. That is a policy choice; some teams fail on moderate too.

An audit finding is a prompt to investigate, not proof of exploitability. Read the advisory, check whether
the vulnerable function is reachable from your code, and upgrade when a fixed version exists. Do not add a
blanket `npm audit fix --force`, which can move a major version and break the build.

```bash
npm audit signatures
```

```text
verified 412 packages with 1 attestation
```

`npm audit signatures` checks that downloaded packages match the registry's published signatures and
provenance where available. It complements the integrity hashes in the lockfile: the hash proves the file
is what the registry served, the signature ties the registry's claim to the publisher.

### 3. Let a bot open the upgrade pull requests

A dependency you never update is a vulnerability you never fix. A tool such as Dependabot or Renovate
opens a pull request when a new version exists. Group patch updates, keep major updates separate, and let
the test suite decide.

```yaml title=".github/dependabot.yml"
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
    open-pull-requests-limit: 5
    groups:
      patch-updates:
        update-types: ['patch']
```

A bot does not replace review. It moves the decision from "someday" to a pull request with a diff.

### 4. Scan the image you deploy

The application image contains the operating system packages and the Node runtime, which the audit above
does not see. A scanner reads the image layers and reports known vulnerabilities.

```bash
docker build -t orders-api:local .
trivy image --severity HIGH,CRITICAL --exit-code 1 orders-api:local
```

```text
orders-api:local (alpine 3.21.3)
Total: 0 (HIGH: 0, CRITICAL: 0)
```

Run the same scan in CI before the image is pushed. Base image choice matters: a slim or distroless image
has fewer packages, so it usually has fewer findings. Pin the base image by digest if you need the build to
be reproducible.

| Check | Question it answers | Runs in |
|---|---|---|
| Lockfile | Are we installing the versions we reviewed? | Every CI run |
| `npm audit` | Do our dependencies have known advisories? | Every CI run, scheduled too |
| `npm audit signatures` | Did the registry serve the package the publisher signed? | Release job |
| Dependabot or Renovate | Are upgrades arriving as reviewable changes? | Weekly |
| Image scan | Does the runtime image contain known vulnerable packages? | Build and release |

No single row is enough. A clean audit with an unscanned base image still ships an old OpenSSL. A scanned
image built from an unlocked dependency tree changes between builds.

When you add a dependency, ask three questions: does the project need it, is it maintained, and how much
of the tree does it bring? A small utility that pulls in forty packages is a supply-chain decision, not a
convenience.

## Delete personal data

**Personal data** is any value that identifies a person or can be linked to one: a name, an email, a phone
number, an address, an IP address kept for audit, a profile photo. A deletion request asks you to remove it.

Deletion is harder than `DELETE FROM users` because the data is in more places than the users table: order
rows, audit logs, email provider lists, backups, search indexes, analytics, and a support tool someone
bought last year.

| Step | What to do |
|---|---|
| Find it | Map every store and column that holds the person's data |
| Decide | Delete what has no legal or operational need; anonymise the rest |
| Delete | Remove or replace the values, in one transaction where possible |
| Keep the record that matters | Keep the order total, drop the name and address |
| Propagate | Delete from search, caches, queues, exports and third parties |
| Confirm | Write an audit entry with the request id and the time, not the deleted data |
| Answer | Tell the person what was deleted and what was kept, and why |

The usual compromise is **anonymisation**: replace the name with `deleted-user-8412` and keep the financial
record. An invoice may need to exist for tax reasons; it does not need the customer's email in a column the
support team can read.

```ts title="src/users/delete-user.service.ts (excerpt)"
await this.prisma.$transaction(async (tx) => {
  await tx.order.updateMany({
    where: { customerId: userId },
    data: { shippingName: null, shippingAddress: null, contactEmail: null },
  });

  await tx.user.update({
    where: { id: userId },
    data: {
      email: `deleted-${userId}@invalid.example`,
      passwordHash: null,
      deletedAt: new Date(),
    },
  });
});
```

Three parts are easy to forget. A queue may still hold a job with the old email, so delete or redact the job
payload, not only the row. A backup will still contain the data until it expires, so the retention policy is
part of the promise you make. A log line may contain the email, and logs are often the longest-lived copy.

Deletion is not the same as a soft delete flag. If `deletedAt` is set but the email is still there, the data
was not deleted. Decide which columns are actually erased, and test that a deleted user cannot sign in,
receive mail or appear in a search result.

## Fail safely and avoid leaking details

A failed authorization check must deny the operation. A timeout in a permission service must not fall back to "allow". If a database write succeeds but an external side effect fails, use a transaction, idempotency design or recovery workflow appropriate to that operation.

Return an error a client can act on without exposing stack traces, SQL, secret values, internal host names or policy implementation details. Use stable error shapes and appropriate HTTP statuses. [Chapter 14](../nestjs/error-handling.md) owns Nest exceptions and filters.

Avoid placing passwords, session cookies, access tokens, refresh tokens, reset URLs, encryption keys or full sensitive bodies in logs. Record the event type, account ID where appropriate, outcome, time, request correlation ID and safe source metadata. Escape or structure untrusted log fields so newline characters cannot forge extra log lines. Restrict log access and retention. [Chapter 49](../advanced/observability.md) owns logging, metrics and tracing.

## Security testing checklist

Security tests should prove that bad requests and hostile sequences fail safely, not only that a happy path returns `200`.

### Request and data tests

- Reject malformed, oversized and out-of-range request values.
- Confirm an unknown field cannot set `role`, `ownerId`, `isAdmin` or other protected columns.
- Confirm raw queries bind user values rather than concatenating them.
- Confirm HTML or URL input is rendered or fetched only under the intended policy.

### Identity and permission tests

- Test no credentials, invalid credentials, expired credentials and a revoked session.
- Test a signed-in user against another user's record, not only their own.
- Test every role and resource-state combination in the access matrix.
- Confirm missing permission metadata denies access where the global policy is deny-by-default.
- Confirm changing a role or ending a session has the intended effect on existing credentials.

### Abuse and failure tests

- Test sign-in and reset rate limits, including deployment behind the real proxy configuration.
- Test CSRF rejection from an untrusted origin and a permitted same-origin request.
- Test shared throttler and session storage across multiple application instances.
- Test an unavailable authorization dependency, mail service or database and verify that the application fails closed without exposing details.
- Test that logs contain no passwords, tokens, cookies, reset links or full sensitive request bodies.
- Test dependency updates and the production build in CI.

A test that only checks the visible interface is not a security test. Call the API directly in integration or end-to-end tests.

## Production checklist

Before release, verify these controls against the actual deployment rather than a local machine:

- HTTPS is enforced, and the proxy forwarding rules are explicit and trusted.
- Authentication state is persisted in shared storage, with expiry, rotation and revocation behavior documented.
- Protected routes have server-side authentication and resource-level authorization.
- Sign-in, account recovery and other abuse-prone operations have distributed rate limits.
- Cookies have intentional `Secure`, `HttpOnly` and `SameSite` settings; CSRF protection matches the client architecture.
- CORS lists known origins, methods and headers; it is not treated as an API firewall.
- Secrets are injected from an approved source, access is least-privilege, and rotation has been rehearsed.
- Errors are useful but do not expose internals; security events are logged without credentials.
- Dependencies are locked and reviewed, and CI checks run before release.
- Backups, security incident response and recovery of lost MFA devices are documented.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| A guard that checks a role but not the record | One user reads another user's data | Check ownership after loading the row |
| Validation treated as authorization | A valid id still reaches a forbidden record | Authorize the action separately |
| CORS used as an API firewall | Any non-browser client ignores it | Authenticate every route |
| `trust proxy` set to `true` | Clients forge their address and bypass IP limits | Set the exact proxy count |
| Sessions kept in process memory | A restart or a second replica loses the login | Use a shared session store |
| A permissive redirect allowlist | The API becomes an open redirect | List exact hosts and schemes |
| Errors that include SQL or stack traces | Internal structure reaches an attacker | Return a stable, safe error shape |
| Secrets in the image or repository | A registry or Git history leak | Inject at run time and rotate |
| Dependencies installed with `npm install` in CI | The tested tree differs from the deployed one | `npm ci` |
| A vulnerability scanner with no owner | Findings pile up and nobody fixes them | Assign an owner and a deadline |

## Practice

!!! example "Exercise 27.1: Break your own filter"

    Send a search value containing a quote and an `OR` condition to a local endpoint. Confirm that the
    parameterized version returns no extra rows, and that the unsafe version does.

!!! example "Exercise 27.2: Test CSRF from another origin"

    Send a `POST` with `Origin: https://evil.example` and then with your real frontend origin. Record
    both responses. Explain why a missing `Origin` header is treated differently.

!!! example "Exercise 27.3: Make a rate limit useful"

    Add an IP limit to sign-in and then an account limit. Describe an attack each limit catches and
    one legitimate user each limit could inconvenience.

!!! example "Exercise 27.4: Audit a log line"

    Take a request log from a sign-in endpoint. List every field that must be removed or redacted
    before the line is safe to keep, and rewrite it with only the fields an investigation needs.

## Summary

- Security begins with assets, trust boundaries and abuse cases, not with a package list.
- Validation, authentication, authorization and output encoding solve different problems, and they run in that order only partly: guards authenticate and authorize before pipes validate.
- Current NestJS offers built-in CSRF protection, while CORS and rate limiting have separate purposes.
- Use parameterized database access, narrow allowlists, safe URL fetching and deliberate upload handling.
- Hash passwords, encrypt values the server must recover, and store secrets separately from protected data.
- Rotate secrets with a plan, accepting the old key only for the token lifetime it must cover.
- Commit the lockfile, audit dependencies, verify signatures and scan the deployed image.
- Deleting personal data means every store, including queues, caches, logs and backups.
- Fail closed, expose safe errors, and never log credentials.
- Test direct API requests, denied records, concurrency, dependency failures and production proxy behavior.
- Use the OWASP Top 10 as an awareness map, not as a claim that every risk is covered.

## Related chapters

- Previous: [Authorization](authorization.md)
- Next: [Configuration](../infrastructure/configuration.md)
- [Validation](../nestjs/validation.md)
- [Error Handling](../nestjs/error-handling.md)
- [Middleware](../nestjs/middleware.md)
- [Databases](../databases/database-fundamentals.md)
- [Prisma](../databases/prisma.md)
- [Advanced Databases](../databases/advanced-database-engineering.md)
- [Passport Auth](nestjs-authentication.md)
