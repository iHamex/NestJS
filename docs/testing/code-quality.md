# Code Quality

A pull request adds a feature in 900 lines. The reviewer reads the first 200, approves, and the bug ships
in the part nobody read. Six weeks later the same file has three ways to format a date, two `any` types
and a helper that is copied in four modules.

Code quality is not a style preference. It is the set of checks that let a team change code without
fear: a linter that catches mistakes, a formatter that ends arguments, a compiler that refuses unsafe
types, and a review process that keeps changes small enough to read.

## What you will learn

- What a linter, a formatter and a type checker each catch
- How oxlint is configured and run in a NestJS project
- How Prettier removes formatting from code review
- Which TypeScript strict flags are worth enabling
- How to add a typecheck script that CI can run
- How to structure a pipeline that fails on real problems
- How to keep functions, files and pull requests small
- How to review a change for correctness rather than taste
- How to manage dependencies and lockfiles
- How to adopt stricter rules without stopping the team

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Linter** | A tool that reads code and reports likely mistakes or banned patterns. |
| **Formatter** | A tool that rewrites code into one consistent layout. |
| **Type checker** | The TypeScript compiler, which reports type errors without running the code. |
| **Rule** | One check inside a linter, such as "no unused variables". |
| **Severity** | Whether a rule is off, a warning or an error. |
| **Strict mode** | A set of TypeScript checks that turn unsafe assumptions into errors. |
| **Baseline** | The current set of known problems, so new ones can fail the build. |
| **Pre-commit hook** | A script that runs before Git records a commit. |
| **Lockfile** | The file that records the exact installed dependency versions. |
| **Technical debt** | A shortcut that makes future changes more expensive. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Linting | oxlint config, categories, rules, overrides, autofix |
| Formatting | Prettier config, `--check` in CI, editor integration |
| Types | `strict`, indexed access, unused checks, `noEmit` |
| Pipeline | Install, lint, format check, typecheck, test, build |
| Structure | Function size, file size, naming, duplication |
| Review | Change size, description, checklist, comments |
| Dependencies | Lockfile, audits, upgrades, unused packages |
| Adoption | Ratchets, baselines, gradual rule changes |

## Three tools, three jobs

A linter finds suspicious patterns. A formatter decides where lines break and which quotes to use. A type
checker proves that values match the types the code declares.

```text
oxlint      -> "this variable is unused", "this await is missing"
prettier    -> "this line is 140 characters, break it here"
tsc         -> "string is not assignable to number"
```

They overlap a little and replace each other never. Running only the formatter leaves real bugs. Running
only the type checker leaves unused code and dangerous patterns that TypeScript accepts.

| Tool | Catches | Does not catch |
|---|---|---|
| oxlint | Unused code, suspicious conditions, bad promises | Type mismatches across files |
| Prettier | Layout and quoting | Anything about behaviour |
| `tsc --noEmit` | Type errors, missing properties, wrong arguments | Logic errors, runtime data |

## Lint with oxlint

The current Nest CLI generates an oxlint configuration and two scripts:

```json title="package.json (excerpt)"
{
  "scripts": {
    "lint": "oxlint",
    "format": "prettier --write \"src/**/*.ts\" \"test/**/*.ts\""
  }
}
```

```bash
npm run lint
```

```text
Found 0 warnings and 0 errors.
Finished in 18ms on 24 files with 92 rules.
```

Oxlint is written in Rust, so it finishes before a TypeScript-based linter has started. That speed is why
it can run on every save and every commit.

### Configure the rules

The configuration file is `.oxlintrc.json`. It supports comments, and the schema gives editor completion.

```json title=".oxlintrc.json"
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["typescript", "unicorn", "oxc"],
  "categories": {
    "correctness": "error",
    "suspicious": "warn",
    "perf": "warn"
  },
  "rules": {
    "eslint/no-console": "warn",
    "typescript/no-explicit-any": "error",
    "typescript/no-floating-promises": "error"
  },
  "overrides": [
    {
      "files": ["test/**/*.ts", "**/*.spec.ts"],
      "rules": { "typescript/no-explicit-any": "off" }
    }
  ]
}
```

| Field | What it does |
|---|---|
| `plugins` | Enables rule sets; setting it replaces the default list |
| `categories` | Turns on a whole group at one severity |
| `rules` | Sets one rule, with `off`, `warn` or `error` |
| `overrides` | Applies different rules to matching files |
| `ignorePatterns` | Skips generated or vendored files |

`correctness` rules catch code that is definitely wrong. `suspicious` rules catch code that is probably
wrong, which is why they start as warnings. Turning every category to `error` on day one produces a wall
of failures that nobody fixes.

Start with correctness at `error` and suspicious at `warn`. Promote a warning to an error once the
existing violations are fixed.

### Autofix

```bash
npx oxlint --fix
```

`--fix` applies the safe fixes the rule provides, such as removing an unused import. Read the diff before
committing. Some fixes change behaviour in edge cases, and the tool cannot know your intent.

```bash
npx oxlint --deny-warnings
```

`--deny-warnings` fails when any warning exists. CI uses it so a warning cannot live in the repository
forever. Locally, plain `oxlint` is friendlier.

### The rules that earn their place

| Rule | Why it matters in a NestJS project |
|---|---|
| `typescript/no-floating-promises` | A forgotten `await` becomes an unhandled rejection |
| `typescript/no-explicit-any` | `any` disables every check on the value |
| `eslint/no-unused-vars` | Dead code hides a missing call |
| `eslint/no-console` | Logs bypass the Nest logger's context and redaction |
| `eslint/eqeqeq` | `==` converts types in surprising ways |
| `typescript/no-misused-promises` | An async callback where a boolean is expected |
| `oxc/no-async-endpoint-handlers` | A framework-specific rule that catches a wrong handler shape |

The last rule is an example: check the oxlint rule reference for the framework rules available in your
version. Do not copy a list from a blog post without reading what each rule does.

## Format with Prettier

Prettier removes formatting decisions from review. Nobody discusses tabs, quote style or line length,
because the tool decides once.

```json title=".prettierrc"
{
  "singleQuote": true,
  "trailingComma": "all",
  "printWidth": 100
}
```

| Option | Effect |
|---|---|
| `singleQuote` | Uses `'text'` instead of `"text"` in TypeScript |
| `trailingComma` | Adds a comma after the last property or argument |
| `printWidth` | Breaks a line when it passes this width |
| `semi` | Adds or removes semicolons |

```bash
npx prettier --check "src/**/*.ts" "test/**/*.ts"
```

```text
Checking formatting...
All matched files use Prettier code style!
```

`--check` exits with a non-zero status when a file is not formatted. That is the form CI runs. `--write`
changes the files, which is what a developer runs locally.

Do not mix formatter and linter policy. If Prettier decides line breaks, disable stylistic lint rules
that disagree. Two tools fighting over the same line produce a diff on every save and a commit that only
changes whitespace.

## Make TypeScript strict

`strict: true` turns on a group of checks. It is the single most valuable line in `tsconfig.json`.

```json title="tsconfig.json (excerpt)"
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true
  }
}
```

| Flag | What it prevents |
|---|---|
| `strict` | `null` and `undefined` flowing into code that assumes a value |
| `noUncheckedIndexedAccess` | `array[0]` being treated as always present |
| `noImplicitOverride` | A subclass method silently replacing a parent method |
| `noFallthroughCasesInSwitch` | A `case` that runs into the next one by accident |
| `noUnusedLocals` | Variables that are declared and never read |
| `noUnusedParameters` | Parameters that suggest work the function does not do |

`noUncheckedIndexedAccess` is the one that changes the most code. It makes `users[0]` a `User | undefined`,
which is honest: an empty array has no first element.

```ts title="src/users/first.ts"
export function firstEmail(users: User[]): string | undefined {
  return users[0]?.email;
}
```

Without the flag, the function returns `string` and crashes at runtime when the list is empty. With it,
the compiler forces the `?.` and the caller handles the `undefined`.

### A typecheck script

`nest build` compiles, but it also writes output. A typecheck should not produce files.

```json title="package.json (excerpt)"
{
  "scripts": {
    "typecheck": "tsc --noEmit -p tsconfig.json"
  }
}
```

```bash
npm run typecheck
```

```text
src/orders/orders.service.ts:42:18 - error TS2345:
Argument of type 'string' is not assignable to parameter of type 'number'.
```

The error names the file, the line and the mismatch. Fix the type, do not cast it away. A cast such as
`as unknown as number` silences the compiler and keeps the runtime bug.

### Do not weaken the compiler to pass a build

| Shortcut | What it hides | Better fix |
|---|---|---|
| `as any` | Every type error on the value | Model the real shape |
| `@ts-ignore` | The error on the next line | `@ts-expect-error` with a reason, or fix it |
| `strict: false` | Null handling across the project | Fix the few places that break |
| `skipLibCheck` everywhere | Errors inside dependencies | Keep it for speed, but know what it skips |
| `!` non-null assertion | A value that may really be null | Check it and return early |

`@ts-expect-error` is better than `@ts-ignore` because it fails when the error disappears. That turns a
forgotten suppression into a build failure.

## One pipeline

Every check should be one command locally and the same command in CI.

```json title="package.json (excerpt)"
{
  "scripts": {
    "lint": "oxlint --deny-warnings",
    "format:check": "prettier --check \"src/**/*.ts\" \"test/**/*.ts\"",
    "typecheck": "tsc --noEmit",
    "test": "jest",
    "test:e2e": "jest --config ./test/jest-e2e.json",
    "verify": "npm run lint && npm run format:check && npm run typecheck && npm test"
  }
}
```

```bash
npm run verify
```

`verify` runs the fast checks in the order that fails cheapest first. A lint error takes a second; a test
failure takes a minute. Put the cheapest first so the developer gets the answer quickly.

| Stage | Typical time | What it protects |
|---|---|---|
| Lint | Under a second | Suspicious code |
| Format check | One second | Review noise |
| Typecheck | A few seconds | Type contracts |
| Unit tests | Seconds to a minute | Behaviour |
| E2E tests | A minute or more | Integration |
| Build | Under a minute | The deployable artifact |

Run the whole pipeline before a push. Run it again in CI on a clean checkout, because a local cache can
hide a missing dependency.

### A pre-commit hook

A hook catches a problem before it enters history. Keep it fast: lint and format the staged files only.

```bash
npm install --save-dev husky lint-staged
npx husky init
```

```json title="package.json (excerpt)"
{
  "lint-staged": {
    "*.ts": ["oxlint --fix", "prettier --write"]
  }
}
```

```bash title=".husky/pre-commit"
npx lint-staged
```

`lint-staged` passes only the staged files to each command, so the hook stays under a second on a large
repository. Do not run the full test suite in a pre-commit hook; developers will disable it.

## Keep units small

A function that fits on one screen is easier to test and review. That is a guideline, not a law, but the
signals are reliable.

| Signal | What it usually means |
|---|---|
| More than four parameters | The function does several jobs; pass an object or split it |
| More than three levels of nesting | Early returns would flatten it |
| A comment explaining a block | The block wants a name |
| A name with "and" | Two functions |
| A file over 400 lines | Several responsibilities |
| The same five lines in three places | A missing helper |

```ts title="src/orders/orders.service.ts (before)"
async handle(orderId: number, user: User) {
  const order = await this.orders.findOne(orderId);

  if (!order) throw new NotFoundException();
  if (order.status === 'cancelled') throw new ConflictException();
  if (order.customerId !== user.id && user.role !== 'admin') throw new ForbiddenException();

  order.status = 'cancelled';
  await this.orders.save(order);
  await this.mailer.sendCancellation(order);
  await this.audit.record('order.cancelled', order.id, user.id);

  return order;
}
```

```ts title="src/orders/orders.service.ts (after)"
async cancel(orderId: number, user: User) {
  const order = await this.loadCancellableOrder(orderId);
  this.assertCanCancel(order, user);

  const cancelled = await this.orders.markCancelled(order.id);
  await this.afterCancellation(cancelled, user);

  return cancelled;
}
```

The second version reads as three steps with names. Each helper can be tested and reused, and the main
method shows the order of operations without the details.

Do not split a function just to make it shorter. A helper that takes eight arguments and is called once
adds indirection without clarity. Split when a piece has a name, a rule or a second caller.

## Review for correctness

A review answers three questions: does this change do what it claims, is it safe, and will the next person
understand it?

| Check | Question |
|---|---|
| Scope | Does the diff contain only the work described? |
| Behaviour | What happens on the error path and the empty case? |
| Data | Is every query filtered by tenant or owner? |
| Input | Is user input validated at the boundary? |
| Secrets | Is anything sensitive logged or committed? |
| Tests | Does a test fail if the main behaviour breaks? |
| Migration | Can this deploy while the old version still runs? |
| Rollback | What happens if it must be reverted? |

Keep pull requests small. A 200-line change gets a real review; a 1200-line change gets an approval and a
hope. If a feature is large, split it into a schema change, a service, a route and a test, each in its own
change.

Write the description for the reviewer, not for the author. State the problem, the chosen approach and
what was deliberately left out. A diff without context forces the reviewer to reconstruct the intent.

Comments should point at a problem, not a preference. "This runs a query inside a loop" is reviewable.
"I would have named this differently" is a conversation that the formatter cannot settle.

## Manage dependencies

Every dependency is code you did not write, running with your permissions.

```bash
npm outdated
npm audit
```

```text
Package     Current  Wanted  Latest
@nestjs/core  11.0.1  11.0.4  11.0.4
```

| Command | What it reports |
|---|---|
| `npm outdated` | Installed, allowed and newest versions |
| `npm audit` | Known vulnerabilities in the installed tree |
| `npm ls <package>` | Why a package is installed |
| `npm ci` | Installs exactly the lockfile, deleting `node_modules` first |

Commit `package-lock.json`. Without it, two machines can install different versions of the same
dependency, and a bug that appears only in CI becomes impossible to reproduce.

Remove packages that are no longer imported. An unused dependency still ships in the image, still needs
security updates and still expands the attack surface.

Pin the Node.js major version in `.nvmrc` or `package.json` engines, and use the same version in CI and
production. A test suite that runs on Node.js 24 while production runs Node.js 22 is testing a different
runtime.

## Adopt stricter rules gradually

Turning on every rule at once on an existing codebase produces thousands of errors. Nobody fixes them,
and the team disables the linter.

A **ratchet** is the alternative. Start with the rules that pass, then add one rule per week and fix the
violations in the same change.

```text
Week 1: correctness category at error, 0 violations
Week 2: no-floating-promises at error, 4 violations fixed
Week 3: no-explicit-any at warn, 61 warnings
Week 4: no-explicit-any at error, 61 occurrences replaced with real types
```

For rules that cannot be fixed immediately, use an override limited to the legacy folder instead of
turning the rule off everywhere. That keeps new code strict while the old code is migrated.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Linter and formatter disagree | Every save produces a diff | Disable stylistic lint rules |
| Warnings allowed in CI | They accumulate until nobody reads them | `--deny-warnings` |
| `as any` to pass the build | The runtime bug stays | Model the type |
| `@ts-ignore` without a reason | A future error disappears silently | `@ts-expect-error` with a comment |
| Full test suite in pre-commit | The hook is disabled | Lint and format staged files only |
| Huge pull requests | Nothing is really reviewed | Split by layer or step |
| No lockfile | Different versions per machine | Commit the lockfile, use `npm ci` |
| Unused dependencies | Larger image, more vulnerabilities | Remove them |
| Strict mode enabled without fixing errors | The flag is reverted | Ratchet one rule at a time |
| Reviewing only the happy path | The error branch ships broken | Ask about empty and failure cases |

## Practice

!!! example "Exercise 42.1: Find a real lint error"

    Write a function that calls an async repository method without `await`. Run `npm run lint` and read
    the message. Add the `await` and run it again. Then explain why TypeScript alone did not catch it.

!!! example "Exercise 42.2: Turn on one strict flag"

    Add `noUncheckedIndexedAccess` to `tsconfig.json` and run `npm run typecheck`. Count the errors. Fix
    three of them with early returns or optional chaining, and explain why the others can wait.

!!! example "Exercise 42.3: Shrink a function"

    Take a service method with more than 40 lines and three levels of nesting. Extract two named helpers.
    Run the tests before and after. Confirm the behaviour did not change and the main method is readable.

!!! example "Exercise 42.4: Review a real diff"

    Open the last merged pull request in a project you use. Check it against the review table: scope,
    error path, tenant filter, input validation, tests and rollback. Write three comments you would have
    left.

## Summary

- A linter finds suspicious code, a formatter fixes layout and a type checker enforces types.
- The current Nest CLI uses oxlint and Prettier; both have scripts in `package.json`.
- Start with correctness rules at error, suspicious rules at warn and promote them over time.
- Prettier owns formatting; disable lint rules that fight it.
- `strict` is the most valuable TypeScript flag, and `noUncheckedIndexedAccess` removes a common crash.
- Add `tsc --noEmit` as a typecheck script and run it in CI.
- Run the cheapest checks first in one `verify` command used locally and in CI.
- Keep functions, files and pull requests small enough to review properly.
- Review the error path, the empty case, tenant filters and rollback.
- Commit the lockfile, use `npm ci`, and remove dependencies nobody imports.
- Adopt stricter rules as a ratchet, not as one large breaking change.

## Related chapters

- Previous: [Jest Testing](jest-nestjs.md)
- Next: [Architecture Basics](../architecture/software-architecture.md)
- TypeScript strictness: [TypeScript](../typescript/from-zero.md)
- Error handling: [Error Handling](../nestjs/error-handling.md)
- CI and deployment: [Deployment](../advanced/production-deployment.md)
