# Docker

An image is a packaged filesystem. A container is a process running from that filesystem. The package
carries the operating system libraries, the Node.js runtime and your compiled code, so the program
starts the same way on a laptop, in CI and on a server.

This chapter is mostly commands. You will build the book's API image, run it, read its logs, open a
shell inside it, run the whole stack with Compose and push the result to a registry.

## What you will learn

- The difference between an image and a container
- The commands you use every day: `build`, `run`, `ps`, `logs`, `exec`, `inspect`, `stop`, `rm`
- How to read a Dockerfile line by line
- How a multi-stage build keeps the production image small
- Where configuration belongs at runtime, not at build time
- The Compose commands that start, inspect and stop a whole stack
- How healthchecks and `depends_on` control startup order
- How to find and fix a container that exits immediately
- How to tag, push and pull an image

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Image** | A read-only package of files, built once and started many times. |
| **Container** | A running process with its own filesystem, network and limits. |
| **Dockerfile** | The recipe that builds an image, one instruction per line. |
| **Layer** | A cached step in an image. Changing one line rebuilds that layer and the ones after it. |
| **Build context** | The folder sent to the Docker daemon when you build. |
| **Registry** | A server that stores images, such as Docker Hub or GHCR. |
| **Tag** | A name for one version of an image, such as `book-api:1.0`. |
| **Volume** | Storage that outlives a container. |
| **Compose** | A tool that starts several containers from one YAML file. |
| **Healthcheck** | A command Docker runs to decide whether a container is ready. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Basics | Images, containers, layers and the daemon |
| Everyday use | Build, run, logs, exec, inspect, stop, remove |
| Images | Dockerfile instructions, multi-stage builds, `.dockerignore` |
| Configuration | Environment files, build arguments, secrets |
| Local stack | Compose services, healthchecks, volumes, commands |
| Operations | Exit codes, logs, disk usage, cleanup |
| Distribution | Tags, registries, `docker push`, `docker pull`, multi-arch |

## Run your first container

Check that the client can reach the daemon:

```bash
docker version
```

The output has two sections. `Client` is your command line. `Server` is the background daemon that
actually runs containers. If the server section is missing, Docker is not running.

Start a container from an image you have not used before:

```bash
docker run hello-world
```

Docker prints that it cannot find the image locally, pulls it from Docker Hub, then runs it. The
container prints a message and exits. That is a complete lifecycle: pull, create, start, run, exit.

List it:

```bash
docker ps -a
```

```text
CONTAINER ID   IMAGE         COMMAND    CREATED          STATUS                      NAMES
a1b2c3d4e5f6   hello-world   "/hello"   12 seconds ago   Exited (0) 11 seconds ago   keen_bardeen
```

`docker ps` alone shows only running containers. The `-a` flag adds the stopped ones, which is what you
need after a crash.

## The commands you will use every day

| Command | What it does |
|---|---|
| `docker build -t app:1.0 .` | Build an image from the Dockerfile in `.` |
| `docker run -d -p 3000:3000 app:1.0` | Start a container in the background and publish a port |
| `docker ps` | List running containers |
| `docker ps -a` | List all containers, including stopped ones |
| `docker logs -f app` | Follow a container's output |
| `docker exec -it app sh` | Open a shell inside a running container |
| `docker stop app` | Send `SIGTERM`, then `SIGKILL` after the timeout |
| `docker rm app` | Delete a stopped container |
| `docker images` | List local images |
| `docker inspect app` | Print the container's full JSON state |
| `docker stats` | Show live CPU, memory and network use |
| `docker system df` | Show how much disk images and containers use |

The short name at the end of `docker run` is the container name. Pass `--name app` to choose it; without
one, Docker invents a name such as `keen_bardeen`.

## Build an image

Create a file named `Dockerfile` in the project root:

```dockerfile title="Dockerfile"
# syntax=docker/dockerfile:1

FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine AS production
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
```

Build it:

```bash
docker build -t book-api:1.0 .
```

```text
[+] Building 41.2s (14/14) FINISHED
 => [build 2/5] WORKDIR /app
 => [build 3/5] COPY package*.json ./
 => [build 4/5] RUN npm ci
 => [build 5/5] RUN npm run build
 => [production 3/5] RUN npm ci --omit=dev
 => => naming to docker.io/library/book-api:1.0
```

The `-t` flag names the image `book-api` with the tag `1.0`. The final `.` is the build context, the
folder Docker sends to the daemon.

Confirm it exists:

```bash
docker images book-api
```

```text
REPOSITORY   TAG   IMAGE ID       CREATED         SIZE
book-api     1.0   9f2c1e7a4b3d   8 seconds ago   210MB
```

## Read the Dockerfile line by line

| Instruction | What it does |
|---|---|
| `# syntax=docker/dockerfile:1` | Pins the Dockerfile frontend, which enables current build features |
| `FROM node:24-alpine AS build` | Starts the build stage from a small Node.js 24 image |
| `WORKDIR /app` | Creates and enters `/app` for later instructions |
| `COPY package*.json ./` | Copies only the manifests, so the dependency layer is cached |
| `RUN npm ci` | Installs exactly the lockfile versions |
| `COPY . .` | Copies the rest of the source |
| `RUN npm run build` | Compiles TypeScript into `dist` |
| `FROM node:24-alpine AS production` | Starts a fresh, clean stage |
| `ENV NODE_ENV=production` | Sets the runtime mode |
| `RUN npm ci --omit=dev` | Installs production dependencies without build tools |
| `COPY --from=build /app/dist ./dist` | Copies the compiled output from the build stage |
| `USER node` | Drops root; the image ships a non-root `node` user |
| `EXPOSE 3000` | Documents the port; it does not publish it |
| `CMD ["node", "dist/main.js"]` | Starts the app in exec form, so signals reach Node.js |

Two details matter more than the rest. `COPY package*.json` before `COPY . .` means a source change
does not reinstall dependencies. The exec-form `CMD` means `docker stop` sends `SIGTERM` to Node.js
itself, which is what `enableShutdownHooks()` in [Chapter 28](configuration.md) needs.

`EXPOSE` is documentation for humans and tools. The port becomes reachable only with `-p`.

## Run the API container

You need a database reachable from inside the container. First check how the app reads its settings:

```bash title=".env.production"
DATABASE_URL=postgresql://book:book_dev_password@db:5432/book
PORT=3000
NODE_ENV=production
```

`db` is a service name, not `localhost`. Inside a container, `localhost` is the container itself.

Start the API:

```bash
docker run -d --name api -p 3000:3000 --env-file .env.production book-api:1.0
```

- `-d` runs it in the background and prints the container ID.
- `--name api` makes later commands readable.
- `-p 3000:3000` publishes host port 3000 to container port 3000.
- `--env-file` reads the file into the container's environment.

Check that it is running and healthy:

```bash
docker ps --filter name=api
docker logs -f api
curl http://localhost:3000/health
```

```json
{ "status": "ok" }
```

`docker logs -f` follows the output until you press `Ctrl+C`. Pressing it stops the follow, not the
container.

Open a shell inside the running container:

```bash
docker exec -it api sh
```

```text
/app $ ls
dist  node_modules  package.json
/app $ node -e "console.log(process.env.NODE_ENV)"
production
/app $ exit
```

`node:24-alpine` includes `sh`, not `bash`. `-it` gives an interactive terminal; `docker exec` needs a
running container.

Stop and remove it:

```bash
docker stop api
docker rm api
```

A stopped container still exists on disk until you remove it. `docker run --rm` removes it
automatically when it exits, which is useful for one-off commands.

## Inspect a container that misbehaves

Start with the status and the exit code:

```bash
docker ps -a --filter name=api
docker inspect --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}' api
```

```text
exited 137 true
```

Exit code 137 means the process was killed with `SIGKILL`, and `OOMKilled` is `true`. The container hit
its memory limit. Exit code 143 means it received `SIGTERM` and stopped normally.

| Exit code | Meaning | Where to look |
|---|---|---|
| `0` | The process finished successfully | Expected for a one-off job |
| `1` | The application threw and exited | `docker logs` |
| `137` | Killed with `SIGKILL`, often out of memory | `OOMKilled`, memory limit |
| `143` | Stopped with `SIGTERM` | Normal `docker stop` |

Read the last lines before the exit:

```bash
docker logs --tail 50 api
```

Check live resource use:

```bash
docker stats --no-stream api
```

```text
NAME   CPU %   MEM USAGE / LIMIT     MEM %   NET I/O
api    0.4%    118MiB / 512MiB       23.0%   1.2kB / 0B
```

`--no-stream` prints one snapshot and exits instead of refreshing a live table.

`docker history` shows the layers and their sizes, which is where a bloated image becomes obvious:

```bash
docker history book-api:1.0
```

## Build a small production image

The Dockerfile above already uses two stages. Build only the first one while debugging:

```bash
docker build --target build -t book-api:debug .
docker run --rm -it book-api:debug sh
```

`--target` stops at the named stage, so the debug image contains the source and the dev dependencies.

Compare the two sizes:

```bash
docker images book-api
docker image inspect book-api:1.0 --format '{{.Size}}'
```

```text
534773760
```

The number is bytes. A production image that carries TypeScript, the compiler and dev dependencies is
usually two to three times larger than the built output needs.

## Keep the build context small

Docker sends the context folder to the daemon before the build starts. A committed `node_modules` or
a `.git` folder can add hundreds of megabytes to every build.

```text title=".dockerignore"
node_modules
dist
.git
.github
coverage
*.log
.env
.env.*
Dockerfile
compose.yaml
```

Check the size before and after:

```bash
du -sh . 2>/dev/null
docker build -t book-api:1.0 .
```

The build output prints how much context it transferred. If it says hundreds of megabytes, a
`.dockerignore` entry is missing.

Never copy `.env` into an image. The next section explains why.

## Configuration at runtime, not build time

An image is built once and started in several environments. Values that differ between environments
belong in the environment, not in a layer.

Pass one value:

```bash
docker run --rm --env PORT=4000 book-api:1.0
```

Pass a file:

```bash
docker run --rm --env-file .env.staging book-api:1.0
```

`ENV` in a Dockerfile bakes a value into the image and every container built from it. That is fine for
`NODE_ENV=production` and wrong for a password.

Build arguments are different again:

```bash
docker build --build-arg NPM_TOKEN=secret -t book-api:1.0 .
```

`ARG` values are visible in the image history and in `docker history`. Do not pass secrets this way.
Use BuildKit secrets or supply the value at runtime.

## Run the whole stack with Compose

Compose starts several containers from one file and puts them on one network.

```yaml title="compose.yaml"
services:
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: book
      POSTGRES_PASSWORD: book_dev_password
      POSTGRES_DB: book
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - book_pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 10

  api:
    build: .
    env_file: .env.production
    ports:
      - "3000:3000"
    depends_on:
      db:
        condition: service_healthy

volumes:
  book_pg_data:
```

Start it:

```bash
docker compose up -d --build
```

```text
 ✔ Network book_default      Created
 ✔ Container book-db-1       Healthy
 ✔ Container book-api-1      Started
```

The everyday commands:

| Command | What it does |
|---|---|
| `docker compose up -d` | Create and start every service in the background |
| `docker compose up -d --build` | Rebuild images first |
| `docker compose up --wait` | Start and wait until every service is healthy |
| `docker compose ps` | Show the services and their state |
| `docker compose logs -f api` | Follow one service's logs |
| `docker compose exec api sh` | Open a shell in a running service |
| `docker compose run --rm api npm run seed` | Run a one-off command in a new container |
| `docker compose down` | Stop and remove containers and the network |
| `docker compose down -v` | Also remove named volumes, which deletes the database |
| `docker compose config` | Print the resolved file, with variables substituted |

`docker compose config` is the fastest way to find a typo. It fails on invalid YAML or a missing
variable and prints exactly what Compose would use.

### Service names are host names

Compose puts every service on one network and registers its name. A container reaches Postgres at
`db:5432`, not `localhost:5432`:

```bash title=".env.production"
DATABASE_URL=postgresql://book:book_dev_password@db:5432/book
```

The `db` part is the service key in `compose.yaml`. Rename the service and every connection string must
change with it.

### `depends_on` controls start order, not readiness

Without a condition, `depends_on` waits only until the container is running. Postgres accepts
connections a moment later, and the API crashes in between.

```yaml title="compose.yaml (excerpt)"
depends_on:
  db:
    condition: service_healthy
```

`service_healthy` waits for the healthcheck to pass. The other conditions are `service_started` and
`service_completed_successfully`, which is what a migration job needs.

`$${POSTGRES_USER}` uses a double dollar sign so Compose passes `$POSTGRES_USER` to the container
instead of substituting it itself. The single-dollar form would be replaced from your shell and could
arrive empty.

### Volumes keep data, containers do not

Deleting a container deletes its filesystem. A named volume survives:

```bash
docker volume ls
docker compose down
docker compose up -d
docker compose exec db psql -U book -d book -c 'select count(*) from "Order";'
```

The count is still there, because the volume was not removed. `docker compose down -v` removes it and
the data is gone.

A bind mount points at a folder on the host instead:

```yaml title="compose.yaml (excerpt)"
    volumes:
      - ./uploads:/app/uploads
```

Use a bind mount for files you edit on the host. Use a named volume for database data. On Windows and
macOS, bind mounts are slower than named volumes.

## Publish and pull an image

Tag the local image with the registry path:

```bash
docker tag book-api:1.0 ghcr.io/your-name/book-api:1.0
docker login ghcr.io
docker push ghcr.io/your-name/book-api:1.0
```

The tag's first part must match the registry and repository, or the push is rejected. After the push,
any machine with access can pull it:

```bash
docker pull ghcr.io/your-name/book-api:1.0
docker run --rm ghcr.io/your-name/book-api:1.0
```

Pin a digest when the deployment must not change under you:

```bash
docker image inspect ghcr.io/your-name/book-api:1.0 --format '{{index .RepoDigests 0}}'
```

```text
ghcr.io/your-name/book-api@sha256:5a1f...c9
```

A tag can be moved to another image. A digest cannot.

For a server with a different CPU architecture, build for both:

```bash
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t ghcr.io/your-name/book-api:1.0 \
  --push .
```

`--push` is required for a multi-platform build, because the result is a manifest list, not one image
loaded into your local daemon.

## Clean up disk space

Images and build cache accumulate quickly.

```bash
docker system df
```

```text
TYPE            TOTAL     ACTIVE    SIZE      RECLAIMABLE
Images          14        3         6.2GB     4.8GB (77%)
Containers      5         2         120MB     80MB
Build Cache     61        0         1.4GB     1.4GB
```

Remove what is not in use:

```bash
docker container prune
docker image prune -a
docker builder prune
```

`docker system prune -af` does all three at once and also removes unused networks. It does not remove
volumes unless you add `--volumes`. That flag deletes database data, so read it twice before running
it on a machine that matters.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Copying `node_modules` into the context | Every build uploads hundreds of megabytes | Add `.dockerignore` |
| `COPY . .` before installing dependencies | Every source edit reinstalls packages | Copy `package*.json` first |
| Running as root | A compromised process owns the container | `USER node` |
| Shell-form `CMD node dist/main.js` | `SIGTERM` goes to the shell, not Node.js | Use exec form |
| Baking secrets with `ENV` or `ARG` | Secrets stay in image history | Pass them at runtime |
| Using `localhost` for another service | The API connects to itself | Use the service name |
| `depends_on` without a condition | The API starts before Postgres is ready | `condition: service_healthy` |
| Publishing the database port to the world | The database is reachable from the network | Bind to `127.0.0.1` |
| `docker compose down -v` on production | The volume and its data are deleted | Use `down` without `-v` |
| Debugging with `docker logs` only | A crash before logging leaves no clue | Check the exit code and `OOMKilled` |

## Practice

!!! example "Exercise 33.1: Read the state"

    Start the API container, then print its status, exit code and memory limit with `docker inspect`.
    Stop it with `docker stop` and confirm the exit code is 143. Kill it with `docker kill` and confirm
    it is 137. Explain the difference in one sentence each.

!!! example "Exercise 33.2: Shrink the image"

    Build the image, record its size with `docker images`, then add a `.dockerignore`, move the
    dependency install before `COPY . .`, and build again. Record the new size and the time saved on a
    second build with no changes.

!!! example "Exercise 33.3: Break the startup order"

    Remove `condition: service_healthy` from `depends_on`, run `docker compose down -v` and then
    `docker compose up`. Read the API logs and find the connection error. Restore the condition and
    confirm the error disappears.

!!! example "Exercise 33.4: Keep the data"

    Insert one row through `docker compose exec db psql`, run `docker compose down`, start the stack
    again and count the rows. Then repeat with `down -v` and explain where the data went.

## Summary

- An image is a package; a container is a process started from it.
- `docker build -t name:tag .` builds from the Dockerfile in the current folder.
- `docker run -d -p host:container --env-file` starts a container with configuration.
- `docker ps -a`, `docker logs`, `docker exec` and `docker inspect` are the debugging set.
- Exit code 137 usually means out of memory; 143 means a normal `SIGTERM` stop.
- Copy manifests before source so the dependency layer is cached.
- A multi-stage build keeps compilers and dev dependencies out of production.
- `.dockerignore` shrinks the context that every build uploads.
- Configuration comes from the environment; secrets never go into `ENV` or `ARG`.
- Compose service names are host names, and `depends_on` needs a condition for readiness.
- Named volumes survive `down`; `down -v` deletes them.
- A digest pins the exact image; a tag can be moved.

## Related chapters

- Previous: [Events](../messaging/events.md)
- Next: [WebSockets](../realtime/websockets.md)
- [Databases](../databases/database-fundamentals.md)
- [Configuration](configuration.md)
- [Redis Caching](redis-caching.md)
- [RabbitMQ](../messaging/rabbitmq.md)
