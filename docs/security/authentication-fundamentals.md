# Authentication Basics

A web application must answer two questions before it shows private data or changes an account. Who is
making this request? What may that person do? The first question is **authentication**. The second is
**authorization**, taught in [Chapter 26](authorization.md).

The questions are related, but they are not interchangeable. A signed-in customer is not automatically
allowed to read another customer's order. This chapter explains the ideas behind sign-in: credentials,
password hashes, sessions, cookies, tokens, refresh tokens, recovery and multi-factor authentication.

## What you will learn

- The difference between authentication and authorization
- What a credential, verifier, session, token and claim are
- How password sign-in works without storing the password
- How a browser session differs from a bearer token
- What a JSON Web Token proves, and what it does not prove
- How refresh token rotation and revocation work
- How email verification, password recovery and MFA fit in
- When OpenID Connect is a better choice than building a login protocol
- Which failures are common, and how to test the flow

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Identity** | The account the application is talking about, for example user 42. |
| **Credential** | Evidence presented to prove an identity, such as a password or a key. |
| **Verifier** | The server-side value or process that checks a credential. A password hash is a verifier. |
| **Principal** | The trusted identity attached to a request after authentication succeeds. |
| **Factor** | A kind of evidence: something known, possessed or part of the person. |
| **Session** | Server-side state that records an authenticated period. |
| **Session identifier** | A random secret that lets a browser refer to its session. |
| **Bearer token** | A credential that grants access to whoever presents it. |
| **Claim** | A statement inside a token, such as subject, issuer or expiry. |
| **Expiry** | The time after which a credential must not be accepted. |
| **Revocation** | Invalidating a credential before its normal expiry. |
| **Replay** | Reusing a captured credential or one-time code. |

A user ID is an identity label, not a credential. If an API trusts `?userId=42` as proof that the
caller is user 42, anyone can change the number:

```http
GET /orders?userId=42 HTTP/1.1
Host: shop.example.com
```

That request contains no proof at all. The server can only treat it as an anonymous request, or reject
it. It must never treat the number as a signed-in user.

## Feature map

Authentication is a category, not one library call. This table is the inventory for the rest of the
page.

| Area | What this chapter covers |
|---|---|
| Identity | Accounts, principals and the difference from a user-supplied ID |
| Passwords | Hashing, salts, verification and hash upgrades |
| Browser state | Cookies, server-side sessions, rotation and logout |
| Tokens | Bearer tokens, JWT parts, claims, expiry and verification |
| Long sessions | Refresh tokens, rotation, reuse detection and revocation |
| Account lifecycle | Email verification and password recovery |
| Stronger sign-in | Multi-factor authentication and step-up checks |
| Federation | OAuth 2.0 and OpenID Connect |
| Failure modes | Enumeration, replay, fixation, unsafe storage and logging |
| Testing | Accepted, rejected, expired and revoked cases |

## Authentication is not authorization

Suppose Alice owns order 17 and Bob owns order 18. Both can sign in. Alice may read her own order. She
must not read Bob's order. A support agent may read both. Only a finance manager may refund a paid
order.

```mermaid
flowchart LR
    A[Alice signs in] --> B[Authentication succeeds]
    B --> C[GET /orders/18 as Alice]
    C --> D[Authorization fails: 403 Forbidden]
    E[GET /orders/17 without a cookie] --> F[Authentication fails: 401 Unauthorized]
```

A **401 Unauthorized** response means the request did not establish an acceptable identity. A **403
Forbidden** response means the caller is known but may not perform the action. The word
"Unauthorized" in the 401 name is historical; it describes missing or invalid authentication.

## The sign-in flow

The following diagram shows a common password flow. The exact mechanism can be a session, a token or
a passkey; the shape of the questions stays similar.

```mermaid
flowchart TD
    A[Sign-in request] --> B[Check credential proof]
    B -->|Invalid| C[401 Unauthorized]
    B -->|Valid| D[Create a session or issue a token]
    D --> E[Later request presents the proof]
    E --> F[Verify the proof and load the current account]
    F -->|Invalid or expired| C
    F --> G[Authorization checks the action and the resource]
```

The account is loaded again on later requests. A deleted or disabled account must lose access before
its session would otherwise expire.

## Passwords: store a verifier, never the password

A password is a secret a person knows. The server must check it at sign-in, but it should not be able
to read it afterward.

A **hash** is a one-way transformation. A **salt** is a unique random value used for one password
hash. The salt prevents two people with the same password from having the same stored value, and it
defeats precomputed lookup tables. A password hashing function is deliberately slow so that guessing
millions of passwords after a database theft is expensive.

The following small script shows the shape. It is a learning example, not a password library to ship:
a real application should use a maintained implementation such as the current NestJS `PasswordHasher`,
shown in [Chapter 25](nestjs-authentication.md).

```js title="scripts/password-demo.mjs"
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const PARAMS = { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, PARAMS);

  return [
    'scrypt',
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString('base64'),
    hash.toString('base64'),
  ].join('$');
}

function verifyPassword(password, stored) {
  const [scheme, n, r, p, saltText, hashText] = stored.split('$');
  if (scheme !== 'scrypt') return false;

  const salt = Buffer.from(saltText, 'base64');
  const expected = Buffer.from(hashText, 'base64');
  const actual = scryptSync(password, salt, expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: PARAMS.maxmem,
  });

  return timingSafeEqual(actual, expected);
}

const first = hashPassword('correct horse battery staple');
const second = hashPassword('correct horse battery staple');

console.log(first);
console.log(first === second);
console.log(verifyPassword('correct horse battery staple', first));
console.log(verifyPassword('wrong password', first));
```

Run it and expect output similar to this. The hash values differ on every run because the salt is
random.

```text
scrypt$32768$8$1$k3J...$9pQ...
false
true
false
```

The stored string contains the scheme, the cost parameters, the salt and the derived hash. That is why
the verify function can read an old hash without a separate column for each value. `timingSafeEqual`
compares two buffers without stopping at the first different byte, which avoids leaking information
through response time.

Do not use a fast general hash such as SHA-256 directly for passwords. It is designed to be fast, which
helps an attacker test guesses quickly. Do not encrypt passwords either: encryption is reversible, so
a stolen key exposes every password.

In a real project, the registration service stores only the hash:

```ts title="src/users/users.service.ts (fragment)"
async register(email: string, password: string) {
  const passwordHash = await this.passwords.hash(password);
  return this.users.create({ email, passwordHash });
}
```

The public user object returned to the client never includes `passwordHash`. Verification looks up the
account, verifies the submitted password against the stored hash, and uses one generic error for an
unknown email and a wrong password:

```ts title="src/auth/auth.service.ts (fragment)"
const user = await this.users.findByEmail(email);
const valid = await this.passwords.verify(password, user?.passwordHash);

if (!valid) {
  throw new UnauthorizedException('Invalid email or password');
}
```

Useful safeguards include a minimum length, a generous maximum input size, a rate limit on sign-in,
HTTPS in production, and a hash upgrade after a successful sign-in when the cost parameters changed.
A password hash does not stop online guessing, because each guess is checked by the server.

## Cookies and server-side sessions

A **cookie** is a small value a browser stores and sends to the matching site. A **server-side
session** is the record behind the cookie. On successful sign-in the server creates a random session
identifier, saves a session record and sends the identifier in a cookie.

```http
HTTP/1.1 200 OK
Set-Cookie: __Host-sid=8f3c...c21; Path=/; Secure; HttpOnly; SameSite=Lax
```

The browser stores that value. The next request carries it automatically:

```http
GET /me HTTP/1.1
Host: shop.example.com
Cookie: __Host-sid=8f3c...c21
```

The server looks up a session row. A simplified table helps explain what is stored:

| Column | Example | Why |
|---|---|---|
| `id` | `sha256:91ab...` | The hash of the cookie token, not the token itself |
| `user_id` | `42` | The account this session belongs to |
| `created_at` | `2026-12-01T09:00:00Z` | When the session began |
| `expires_at` | `2026-12-15T09:00:00Z` | The absolute end of the session |
| `last_seen_at` | `2026-12-01T10:12:00Z` | Used for an idle timeout |

Store only a hash of the cookie value, so a leaked session table cannot be replayed as cookies. The
cookie itself holds only a random secret, not a password, profile or permission list.

Set `Secure`, `HttpOnly` and an explicit `SameSite` policy. `Secure` sends the cookie only over HTTPS.
`HttpOnly` prevents page JavaScript from reading it, but does not stop injected JavaScript from making
requests as the user. `SameSite` limits some cross-site sends but is not a complete defence against **cross-site request forgery (CSRF)**, where another website makes the browser send a request the user did not intend. [Chapter 27](application-security.md) covers the request-forgery policy.

Rotate the session identifier after sign-in and after a privilege change. This prevents **session
fixation**, where an attacker chooses a session value before the victim signs in. On sign-out, delete
the session row and clear the cookie. Clearing only the browser cookie leaves a copied cookie valid.

When several server instances run, sessions must live in shared storage. An in-memory session
disappears on restart and is invisible to the other instance. The current NestJS authentication
package refuses to start in production without a registered store; [Chapter 25](nestjs-authentication.md) covers that contract.

## Bearer tokens and JWTs

A **bearer token** grants authority to whoever presents it. A **JSON Web Token**, or JWT, is a standard
token format that carries claims and a signature. A signed JWT has three dot-separated parts: header,
payload and signature.

Here is a decoded example payload:

```json
{
  "sub": "42",
  "iss": "https://auth.example.com",
  "aud": "shop-api",
  "exp": 1796116800,
  "roles": ["customer"]
}
```

`sub` is the subject, the account the token is about. `iss` is the issuer, the service that created it.
`aud` is the audience, the service that should accept it. `exp` is the expiry time in Unix seconds.

The payload is not secret. Anyone holding the token can decode it:

```js title="scripts/read-jwt.mjs"
const token = process.argv[2];
const payload = token.split('.')[1];
console.log(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
```

```bash
node scripts/read-jwt.mjs "eyJhbGciOi...c2lnbmF0dXJl"
```

```text
{ sub: '42', iss: 'https://auth.example.com', aud: 'shop-api', exp: 1796116800, roles: [ 'customer' ] }
```

The signature protects the claims from undetected edits. It does not hide them, so never put a
password, private profile data or a secret in a JWT. A verifier must check the signature with its own
trusted key, allow only the expected algorithm, and check `exp`, `iss` and `aud`. Never choose a
verification key just because the untrusted token header names one.

Keep access tokens short-lived. A mobile app can send one in an `Authorization` header:

```http
GET /orders HTTP/1.1
Authorization: Bearer eyJhbGciOi...
```

A browser app should not keep a long-lived token in `localStorage`, because any cross-site scripting
bug can read it. Prefer an `HttpOnly` cookie with CSRF protection, or a backend that holds the token
and gives the browser a session cookie.

### Refresh tokens

A **refresh token** is a longer-lived credential used only to obtain a new access token. It lets access
tokens stay short-lived without asking for the password every few minutes.

Rotation means each use produces a successor and invalidates the old token:

| Request | Sends | Server result |
|---|---|---|
| 1 | refresh `A` | New access token, refresh `B`; `A` is invalid |
| 2 | refresh `B` | New access token, refresh `C`; `B` is invalid |
| 3 | refresh `A` again | Reuse detected; revoke the whole family |
| 4 | refresh `C` | Rejected, because the family is revoked |

Step 3 is the important one. Reuse of an already rotated token may mean a copy was stolen, so the safe
response is to revoke every token in that family and require a new sign-in. Set an absolute lifetime
for the family; rotation must not create a credential that lives forever.

A JWT is not automatically stateless in a useful security sense. If users must be signed out before
expiry, the application needs revocation state, short expiry or another invalidation mechanism.

## Choosing a mechanism

This table answers where the proof lives and what the server needs in order to stop accepting it.

| Mechanism | Where the proof is checked | Useful for | Main trade-off |
|---|---|---|---|
| Server-side session | A session record in shared storage | Browser applications | Easy revocation, but a store must be operated |
| Signed access token | Signature and claims | Mobile apps and service APIs | Fast verification, but early revocation needs design |
| API key | Stored key verifier and permissions | A named integration | Easy to revoke, but a leaked key acts as its owner |
| OpenID Connect | A trusted provider's signed response | Company or consumer identity provider | No provider password to manage, but callback logic is subtle |
| Passkey | A challenge signed by the user's authenticator | Phishing-resistant sign-in | Strong, but enrollment and recovery need care |

A small browser shop can start with server-side sessions. A mobile client calling a separate API may
use short-lived access tokens with rotating refresh tokens. A company tool may delegate sign-in to its
identity provider. Avoid choosing JWT merely because it is popular.

## Email verification and password recovery

An email address typed into a form is not proof that the person owns the mailbox. **Email
verification** sends a one-time link and marks the address verified only after the recipient completes
the flow.

A recovery link is a temporary credential:

```text
https://app.example.com/reset-password?token=7Kx2...Qp
```

Generate the token with a cryptographically secure random generator, store only its hash, bind it to
one account, expire it and consume it once. In the database:

| Column | Example |
|---|---|
| `token_hash` | `sha256:44be...` |
| `user_id` | `42` |
| `expires_at` | `2026-12-01T10:30:00Z` |
| `used_at` | `null` |

The request endpoint returns the same message whether the account exists or not:

```json
{ "message": "If that address is registered, a reset link has been sent." }
```

After a password reset, notify the account owner and revoke existing sessions or refresh tokens
according to policy. Do not send a new password by email. Build links from a configured trusted
origin, not from an unchecked `Host` header.

## Multi-factor authentication

**Multi-factor authentication (MFA)** asks for evidence from at least two independent categories:

- something the person knows, such as a password
- something the person has, such as an authenticator app or security key
- something the person is, such as a biometric check performed by a device

A password plus a PIN is still one category. A password plus an authenticator code is two.

Enrollment produces a shared seed. The server shows it once, usually as a QR code:

```text
otpauth://totp/Shop:alice@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Shop
```

The person scans it, and the next sign-in asks for a code:

```json
{ "code": "492183" }
```

Store the seed encrypted, because the server must read it to check a code. A code expires quickly,
is accepted once, and has strict attempt limits. Recovery codes are shown once and stored as verifiers.
Require a fresh factor before changing the recovery email, adding an authenticator or changing payment
details. This is **step-up authentication**.

## OAuth and OpenID Connect are not the same

**OAuth 2.0** is an authorization framework. It lets a client receive limited permission to call a
resource API. **OpenID Connect (OIDC)** adds an identity layer on top of OAuth 2.0 and defines a signed
ID token with identity claims.

Use OIDC for federated sign-in. Do not treat an arbitrary OAuth access token as proof of a user's
identity. When linking an account, prefer the provider's stable subject identifier:

```text
(provider, subject) = ("google", "10769150350006150715113082367")
```

An email address can change, so it is a weak linking key. Link by email only when both the provider and
your account have verified that address. Check the token signature, issuer, audience, expiry and the
transaction state of the login attempt.

## Common mistakes

| Failure | Why it is dangerous | Safer direction |
|---|---|---|
| Saving plaintext passwords | A database leak exposes every password | Use a password hasher built to be slow, such as scrypt |
| Different errors for unknown and wrong passwords | An attacker learns which accounts exist | Use one generic response |
| Putting a token in a URL | URLs reach history, logs and analytics | Use a header or protected cookie |
| Trusting a decoded JWT | A client can edit the claims | Verify the signature and required claims |
| Treating a JWT as secret | The payload is readable | Put only minimum, non-secret claims in it |
| Long-lived credentials with no revocation | A stolen credential stays useful | Use expiry, rotation and revocation |
| Cookie auth without CSRF thought | Browsers attach cookies automatically | Set cookie attributes and add CSRF protection |
| Client-only role checks | A caller can bypass browser code | Enforce every rule on the server |
| Logging passwords or reset links | Logs become a second credential store | Log event metadata, never the secret |

## Practice

!!! example "Exercise 24.1: Find the missing proof"

    A route reads `GET /invoices/:id?userId=42` and returns the invoice for `userId`. Explain why the
    query value is not authentication, and write the two checks the route actually needs.

!!! example "Exercise 24.2: Compare one stored password"

    Run the password script twice with the same password. Explain why the two stored strings differ,
    and why a login still succeeds.

!!! example "Exercise 24.3: Design sign-out everywhere"

    A customer signs in on a laptop and a phone. Design what happens to both sessions when the
    customer chooses "sign out everywhere". Which records change, and what does each device receive
    on its next request?

!!! example "Exercise 24.4: Choose a mechanism"

    A browser shop, an iOS app and a staff dashboard share one API. Choose a credential mechanism for
    each client and list one revocation problem you must solve for each choice.

## Summary

- Authentication proves who the caller is; authorization decides what that caller may do.
- An identity label is not a credential.
- Passwords are stored as slow, salted verifiers, never as plaintext or reversible encryption.
- A session keeps server-side state and uses a random cookie secret to find it.
- A signed JWT protects claims from undetected edits but does not make them secret.
- Refresh tokens need rotation, reuse detection, expiry and revocation.
- Recovery links are one-use credentials, and recovery must not reveal account existence.
- MFA needs independent factors, safe recovery and a fresh factor for sensitive actions.
- OAuth authorizes API access. OIDC adds a standard way to authenticate a user.
- Prefer a simple, revocable design over adding tokens or protocols without a need.

## Related chapters

- Next: [Passport Auth](nestjs-authentication.md)
- [Validation](../nestjs/validation.md)
- [Error Handling](../nestjs/error-handling.md)
- [Guards](../nestjs/guards.md)
- [Authorization](authorization.md)
- [Security](application-security.md)
- [Configuration](../infrastructure/configuration.md)
- Observability and safe logging: [Observability](../advanced/observability.md)
