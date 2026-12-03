# CLI Reference

Most of the work in a NestJS project happens in three tools: the Nest CLI generates and builds, npm installs
and runs, and Prisma or Docker manage the parts around the application. This page is a lookup for the
commands you will type repeatedly, with the dangerous ones marked.

Commands are shown for bash. On Windows, run them in Git Bash or WSL, not `cmd.exe`.

## How to read the tables

| Column | Meaning |
|---|---|
| **Command** | What to type |
| **Does** | The effect |
| **Note** | A caveat, or a safer alternative |

A command marked **destructive** deletes or rewrites data. Read the note before running it.

## Nest CLI: create a project

```bash
npm install -g @nestjs/cli
nest new orders-api
cd orders-api
npm run start:dev
```

`nest new` asks for a package manager and, in the current CLI, whether to use ESM with Vitest or CommonJS
with Jest. The answer changes the generated `package.json` and test setup, so choose deliberately.

| Command | Does | Note |
|---|---|---|
| `nest new <name>` | Creates a project in a new folder | Prompts for package manager and module system |
| `nest new <name> --package-manager npm` | Skips the package manager prompt | Use in scripts |
| `nest new <name> --strict` | Enables strict TypeScript | Recommended for new projects |
| `nest new <name> --skip-git` | Does not initialise a repository | Useful inside a monorepo |
| `nest new <name> --dry-run` | Shows what would be created | No files written |

```bash
nest new orders-api --package-manager npm --strict
```

The CLI is usually a local dev dependency rather than a global install. A local version keeps every
developer on the same generator and build behaviour.

```bash
npx nest new orders-api
npx nest --version
```

## Nest CLI: generate code

| Command | Generates |
|---|---|
| `nest generate module orders` | `orders.module.ts` |
| `nest generate controller orders` | `orders.controller.ts` and a spec |
| `nest generate service orders` | `orders.service.ts` and a spec |
| `nest generate resource orders` | Module, controller, service, DTOs and entity |
| `nest generate guard auth` | `auth.guard.ts` and a spec |
| `nest generate interceptor logging` | `logging.interceptor.ts` |
| `nest generate pipe parse-id` | `parse-id.pipe.ts` |
| `nest generate filter http-exception` | `http-exception.filter.ts` |
| `nest generate middleware logger` | `logger.middleware.ts` |
| `nest generate gateway chat` | `chat.gateway.ts` |
| `nest generate decorator current-user` | `current-user.decorator.ts` |
| `nest generate class user` | A plain class |
| `nest generate interface user` | A TypeScript interface |
| `nest generate enum role` | A TypeScript enum |

```bash
nest generate resource orders
```

```text
? What kind of resource is this? (Use arrow keys)
  REST API
  GraphQL (code first)
  GraphQL (schema first)
  Microservice (non-HTTP)
  WebSockets
```

`nest generate resource` asks for the transport and whether to generate CRUD entry points. The REST option
creates a controller with `findAll`, `findOne`, `create`, `update` and `remove`, plus DTOs.

`g` is an alias for `generate`, so `nest g s orders` creates a service.

| Option | Effect |
|---|---|
| `--dry-run` | Prints the files without writing them |
| `--flat` | Does not create a folder for the file |
| `--no-spec` | Skips the `.spec.ts` file |
| `--path <path>` | Writes into a specific folder |
| `--project <name>` | Targets a project in a monorepo |
| `--type <type>` | Narrows the schematic, such as `rest` |

```bash
nest g service orders --no-spec --flat
nest g resource billing --type rest --dry-run
```

Run `--dry-run` first when the destination is not empty. The generator does not overwrite an existing file
silently; it reports a conflict, but a dry run makes the conflict obvious before you answer prompts.

## Nest CLI: build and run

| Command | Does | Note |
|---|---|---|
| `nest build` | Compiles to `dist` | Uses `tsconfig.build.json` |
| `nest build --watch` | Rebuilds on change | Does not restart the process |
| `nest start` | Builds and runs once | Not for production |
| `nest start --watch` | Rebuilds and restarts | The usual development loop |
| `nest start --debug --watch` | Starts with the Node inspector | Attach a debugger on port 9229 |
| `nest start --exec "node dist/main"` | Runs a custom command | Use for a different entry file |
| `nest info` | Prints versions of Node, npm and Nest | Useful in a bug report |

```bash
npm run start:dev
```

```json title="package.json (generated scripts)"
{
  "scripts": {
    "build": "nest build",
    "start": "nest start",
    "start:dev": "nest start --watch",
    "start:debug": "nest start --debug --watch",
    "start:prod": "node dist/main",
    "lint": "oxlint",
    "format": "prettier --write \"src/**/*.ts\" \"test/**/*.ts\"",
    "test": "jest",
    "test:e2e": "jest --config ./test/jest-e2e.json"
  }
}
```

In production, run the built JavaScript directly with `node dist/main.js`. `nest start` compiles first and
keeps development tooling in the process; it is not the production start command.

## Nest CLI: monorepo

| Command | Does |
|---|---|
| `nest generate app admin` | Adds an application to the monorepo |
| `nest generate library shared` | Adds a library |
| `nest build orders-api` | Builds one project |
| `nest start admin --watch` | Runs one application |
| `nest generate module billing --project orders-api` | Generates inside one project |

```bash
nest g app admin
nest g lib shared
nest build admin
```

A monorepo puts applications in `apps/` and libraries in `libs/`. The `nest-cli.json` file records the
projects. Run `nest build <project>` in CI, not a bare `nest build`, when several applications share the
repository.

## npm and npx

| Command | Does | Note |
|---|---|---|
| `npm init -y` | Creates a `package.json` with defaults | Review the name and license |
| `npm install <pkg>` | Adds a runtime dependency | Updates the lockfile |
| `npm install -D <pkg>` | Adds a dev dependency | Types, test tools, linters |
| `npm ci` | Installs exactly the lockfile | Use in CI and images |
| `npm uninstall <pkg>` | Removes a dependency | Also updates the lockfile |
| `npm run <script>` | Runs a script from `package.json` | `npm run` alone lists them |
| `npm outdated` | Lists newer versions | Read before upgrading |
| `npm update` | Updates within the semver range | Does not cross a major |
| `npm ls <pkg>` | Shows the installed tree | Finds duplicate versions |
| `npm explain <pkg>` | Explains why a package is installed | Finds an indirect dependency |
| `npm audit` | Reports known vulnerabilities | Read the advisory |
| `npm audit fix` | Applies compatible fixes | Does not force majors |
| `npm view <pkg>` | Prints registry metadata | Version, peers, engines |
| `npx <pkg>` | Runs a package binary | Downloads if absent |

```bash
npm ci
npm run build
npm test -- --runInBand
```

`npm ci` deletes `node_modules` and installs from the lockfile. It fails when `package.json` and the lockfile
disagree, which is exactly what you want in CI.

```bash
npm ls @nestjs/core
npm explain @nestjs/core
```

Two versions of `@nestjs/core` in one tree cause subtle injection failures. `npm ls` shows the duplicates and
`npm explain` shows which package pulled the second copy.

## Prisma

| Command | Does | Note |
|---|---|---|
| `npx prisma init` | Creates `schema.prisma` and `.env` | Review the generated URL |
| `npx prisma generate` | Regenerates the client | Run after a schema change |
| `npx prisma validate` | Checks the schema | Fast, no database needed |
| `npx prisma format` | Formats the schema | Safe |
| `npx prisma migrate dev --name add_orders` | Creates and applies a migration | Development only |
| `npx prisma migrate deploy` | Applies pending migrations | Use in a release job |
| `npx prisma migrate status` | Shows applied and pending | Safe to run in production |
| `npx prisma migrate reset` | Drops and recreates the database | **Destructive** |
| `npx prisma db push` | Pushes the schema without a migration | Prototyping only |
| `npx prisma db pull` | Introspects an existing database | Creates a schema from it |
| `npx prisma studio` | Opens a browser data editor | Do not expose it publicly |
| `npx prisma db seed` | Runs the seed script | Configure it in `package.json` |

```bash
npx prisma migrate dev --name add_order_status
npx prisma generate
```

```bash
# Release job
npx prisma migrate deploy
npx prisma generate
```

`migrate dev` can reset the database when it detects drift. Never run it against production. `migrate deploy`
only applies existing migrations and refuses nothing silently, so check `migrate status` first.

`db push` does not create a migration history. It is fine for a throwaway prototype and wrong for a shared
environment, because there is no record of how the schema got there.

## Docker

| Command | Does |
|---|---|
| `docker build -t orders-api:1.0.0 .` | Builds an image from the Dockerfile |
| `docker run --rm -p 3000:3000 orders-api:1.0.0` | Runs a container and maps the port |
| `docker run --env-file .env orders-api:1.0.0` | Passes environment variables |
| `docker ps` | Lists running containers |
| `docker ps -a` | Lists all containers, including stopped |
| `docker logs -f <container>` | Follows logs |
| `docker exec -it <container> sh` | Opens a shell inside |
| `docker compose up -d` | Starts the services in the background |
| `docker compose down` | Stops and removes the containers |
| `docker compose logs -f api` | Follows one service's logs |
| `docker compose build api` | Rebuilds one service |
| `docker compose exec api sh` | Shell inside a running service |

```bash
docker build -t orders-api:1.0.0 .
docker run --rm -p 3000:3000 --env-file .env orders-api:1.0.0
```

```bash
docker compose up -d
docker compose ps
docker compose logs -f api
```

`docker compose down` keeps named volumes by default. `docker compose down -v` also deletes them, which
erases the database. Use `-v` only when you intend to start from an empty database.

```bash
# Destructive: removes unused images, containers and networks
docker system prune
```

Add `-a` to remove all unused images and `--volumes` to remove unused volumes. Read the confirmation prompt
before typing `y`; on a shared machine, another project's containers may be included.

## Git

| Command | Does | Note |
|---|---|---|
| `git status` | Shows changed and staged files | Start here |
| `git add <path>` | Stages a file | Prefer explicit paths to `-A` |
| `git commit -m "..."` | Commits staged changes | Write a message about why |
| `git switch -c feature/orders` | Creates and switches to a branch | `checkout -b` is the older form |
| `git switch main` | Switches branches | |
| `git pull --rebase` | Fetches and replays your commits | Keeps history linear |
| `git push -u origin feature/orders` | Pushes and sets upstream | |
| `git log --oneline --graph --decorate` | Shows history | Add `-n 20` to limit |
| `git diff` | Shows unstaged changes | `--staged` for staged |
| `git stash` | Shelves uncommitted work | `git stash pop` restores |
| `git restore <path>` | Discards working-tree changes | **Destructive** |
| `git revert <commit>` | Creates a commit that undoes another | Safe on shared branches |
| `git bisect` | Finds the commit that introduced a bug | Uses a good and a bad commit |
| `git tag -a v1.0.0 -m "..."` | Creates an annotated tag | Push with `--tags` |

```bash
git switch -c fix/order-total
git add src/orders/order.entity.ts
git commit -m "Round order totals to whole cents"
git push -u origin fix/order-total
```

```bash
# Find the commit that broke a test
git bisect start
git bisect bad
git bisect good v1.2.0
# run the test at each step, then: git bisect good or git bisect bad
git bisect reset
```

`git reset --hard` discards commits and working changes. `git revert` is the safe way to undo a commit that
others may have pulled. If a secret was committed, rotate it first; rewriting history does not remove copies
from forks, caches or CI logs.

## Diagnostics

| Command | Shows |
|---|---|
| `node --version` | The Node.js version |
| `npm --version` | The npm version |
| `npx nest info` | Nest, Node and npm versions |
| `npx tsc --noEmit` | Type errors without emitting files |
| `npx tsc --noEmit --extendedDiagnostics` | Type-check timing and instantiation counts |
| `curl -i <url>` | Response status and headers |
| `curl -fsS <url>` | Fails on an HTTP error, prints the body |
| `curl -w '%{http_code} %{time_total}\n' -o /dev/null -s <url>` | Status and total time |
| `openssl rand -base64 32` | A random secret |
| `lsof -i :3000` | The process using port 3000 |
| `psql <url> -c "select 1"` | Tests a PostgreSQL connection |

```bash
curl -i http://localhost:3000/health/ready
```

```bash
curl -fsS -X POST http://localhost:3000/orders \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $TOKEN" \
  -d '{"customerId":1,"items":[{"productId":2,"quantity":1}]}'
```

On Windows Git Bash, `lsof` may not be available. Use `netstat -ano | grep :3000` and then `taskkill //PID
<pid> //F`, or stop the process from Task Manager.

## A daily sequence

```bash
git switch -c feature/billing
npm ci
npx prisma migrate dev --name add_invoices
nest g resource invoices
npm run start:dev
```

```bash
npm test
npm run lint
npm run build
git add src prisma
git commit -m "Add invoice resource"
git push -u origin feature/billing
```

The order matters: install from the lockfile, migrate, generate, then code. Committing `dist` or
`node_modules` is a mistake; both belong in `.gitignore`.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Running `nest start` in production | Development tooling stays in the process | `node dist/main.js` |
| Running `migrate dev` against production | It can reset the database | `migrate deploy` |
| Using `db push` on a shared database | No migration history | `migrate dev` locally, `migrate deploy` in release |
| `npm install` in CI | The lockfile can drift | `npm ci` |
| `docker compose down -v` by habit | The database volume is deleted | Omit `-v` unless intended |
| `git add -A` with unrelated changes | Secrets or build output get committed | Stage explicit paths |
| `git reset --hard` on a shared branch | Other people's commits disappear | `git revert` |
| Forgetting `prisma generate` after a schema change | Types and client are stale | Run it, and add it to the build |
| Exposing Prisma Studio | An unauthenticated data editor is public | Keep it local |
| Ignoring `npm ls` duplicates | Two NestJS cores break injection | Align versions |

## Related pages

- Project setup: [Environment Setup](../getting-started/development-environment.md)
- The generated project: [NestJS Intro](../nestjs/introduction.md)
- Prisma: [Prisma](../databases/prisma.md)
- Docker: [Docker](../infrastructure/docker.md)
- Deployment: [Deployment](../advanced/production-deployment.md)
- Package list: [Package Reference](packages.md)
