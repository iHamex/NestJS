# Deployment

The application works on a laptop and is deployed on a Friday. The new container starts before the
database migration runs, three replicas try to migrate at once, one wins, two crash, and the load balancer
sends traffic to a process that is still booting. By the time the team notices, the error rate is 40
percent and the rollback needs a migration reversal nobody wrote.

Deployment is a sequence with an order: build once, migrate compatibly, start healthy replicas, move
traffic, verify, and keep a way back. This chapter covers that sequence for a NestJS application.

## What you will learn

- What a production build contains, and what it must not contain
- How to run the built application with the right Node.js settings
- Why configuration and secrets are injected, not baked into the image
- How to run migrations without races or downtime
- How a reverse proxy handles TLS and forwarded headers
- How readiness and rolling updates produce zero-downtime deploys
- How to size containers and set a Node.js heap limit
- How a CI/CD pipeline is staged
- How blue-green and canary releases differ
- How to back up and restore a database
- How to verify a deploy and roll back safely
- What belongs in a runbook

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Build artifact** | The files produced by a build, deployed as one unit. |
| **Image** | A packaged filesystem and start command for a container. |
| **Registry** | A store for versioned images. |
| **Release** | One deployable version of the application. |
| **Migration** | A versioned change to the database schema. |
| **Reverse proxy** | A server in front of the app that terminates TLS and forwards requests. |
| **Rolling update** | Replacing replicas one at a time. |
| **Blue-green** | Two environments, switch traffic from old to new. |
| **Canary** | Send a small share of traffic to the new version first. |
| **Readiness** | Whether a replica should receive traffic. |
| **Grace period** | Time between a stop signal and a forced kill. |
| **PITR** | Point-in-time recovery from database backups. |
| **Runbook** | Written steps for operating and recovering the system. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Build | `nest build`, output, dependencies, image |
| Configure | Injected environment, secrets, Node.js runtime flags |
| Migrate | Release job, expand and contract, rollback safety |
| Serve | Nginx, TLS, forwarded headers, compression |
| Roll out | Replicas, probes, rolling update, grace period |
| Scale | Resources, heap limit, horizontal scaling |
| Automate | CI stages, image tags, deploy gates |
| Recover | Backups, restore test, verification, rollback |
| Operate | Runbook and on-call ownership |

## Build once

The build turns TypeScript into JavaScript. It should happen once, in CI, and the same artifact should go
to every environment.

```bash
npm ci
npm run build
node dist/main.js
```

```text
dist/
  main.js
  app.module.js
  orders/
    orders.controller.js
    orders.service.js
```

`nest build` uses the `tsconfig.build.json` file and writes to `dist` by default. The start command runs
plain JavaScript, so TypeScript and the Nest CLI are not needed in production.

```json title="package.json (excerpt)"
{
  "scripts": {
    "build": "nest build",
    "start:prod": "node dist/main.js"
  },
  "engines": {
    "node": ">=24"
  }
}
```

| Included in the image | Excluded |
|---|---|
| `dist` | `src` |
| Production dependencies | Dev dependencies |
| `package.json` and lockfile | Tests and fixtures |
| Prisma schema and migrations | `.env` files |
| Static assets the app serves | Git history and editor files |

Install production dependencies with the lockfile and without dev packages:

```bash
npm ci --omit=dev
```

`npm ci` installs exactly what the lockfile records and fails if the lockfile and `package.json` disagree.
`npm install` may update the lockfile, which makes the image differ from what CI tested.

The Dockerfile itself is in [Chapter 33](../infrastructure/docker.md). It builds in one stage, copies only
the build output and production dependencies into a second stage, and runs as the non-root `node` user.

```dockerfile title="Dockerfile"
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY prisma ./prisma
RUN npx prisma generate
COPY . .
RUN npm run build

FROM node:24-alpine AS production
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY prisma ./prisma
RUN npx prisma generate
COPY --from=build /app/dist ./dist
USER node
CMD ["node", "dist/main.js"]
```

Two lines are easy to forget. `prisma generate` creates the typed client from `schema.prisma`, and the app
fails at startup without it, even though the build succeeded. `COPY prisma ./prisma` makes the schema and
the migration files available to that step.

`prisma generate` needs the Prisma CLI, so `prisma` must be a production dependency (`dependencies`, not
`devDependencies`) when the image generates the client or runs migrations. That is a deliberate exception
to "no build tools in the image": the migration job uses it.

Run migrations with the same image as a one-off command, not through `CMD`, so the application and the
schema come from one artifact:

```bash
docker run --rm --env-file .env.production orders-api:1.24.0 npx prisma migrate deploy
```

```text
4 migrations found in prisma/migrations
Applying migration `20261120120000_add_order_status_new`
All migrations have been successfully applied.
```

Do not copy `.env` into the image. The platform injects configuration at run time, and an image is copied
to registries, caches and other environments.

## Configure the runtime

Production differs from development in more than the database URL. Set these deliberately.

```text title="production environment (names only)"
NODE_ENV=production
PORT=3000
DATABASE_URL=postgresql://...
REDIS_URL=redis://...
JWT_SECRET=...
LOG_LEVEL=info
OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318
```

```ts title="src/main.ts (excerpt)"
async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  app.getHttpAdapter().getInstance().disable('x-powered-by');

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
```

`0.0.0.0` makes the server listen on every interface. The default, `localhost`, is reachable only from
inside the container and looks like a broken port mapping.

| Setting | Production value | Why |
|---|---|---|
| `NODE_ENV` | `production` | Libraries disable debug behavior and enable optimizations |
| `LOG_LEVEL` | `info` | Debug logs are too expensive at volume |
| `PORT` | Injected | The platform may choose it |
| `TZ` | `UTC` | Consistent timestamps across replicas |
| `NODE_OPTIONS` | `--max-old-space-size=384` | Keep the heap below the container limit |

Node.js does not read the container memory limit for its default heap size in every configuration. Set
`--max-old-space-size` below the container limit so garbage collection starts before the kernel kills the
process.

```text
Container limit: 512 MiB
Node heap:       384 MiB
Room for:        buffers, native memory, stack
```

## Migrate before the new code

A **migration** changes the database schema. It must run once per release, before the new replicas serve
traffic, and it must be compatible with the old code that is still running.

```bash
npx prisma migrate deploy
```

Run this in a release job, not in `main.ts`. Three replicas starting at once would each try to migrate;
one succeeds and the others fail or wait on a lock. A separate job also gives the migration its own logs
and timeout.

```text
1. Build and test the image
2. Run migrations against the production database
3. Start the new replicas
4. Wait for readiness
5. Move traffic
6. Verify
```

### Expand, then contract

A migration that drops or renames a column breaks the old code that is still serving requests. Use two
releases.

```sql title="release 1: expand"
ALTER TABLE orders ADD COLUMN status_new text;

CREATE INDEX orders_status_new_idx ON orders (status_new);
```

On a large table, build the index with `CREATE INDEX CONCURRENTLY` outside the migration, because Prisma runs
migrations inside a transaction and `CONCURRENTLY` cannot run inside one. A plain `CREATE INDEX` blocks writes
while it builds.

Release 1 only adds a nullable column. It does not backfill. Deploy code that writes both columns and still
reads the old one:

```ts title="src/orders/orders.repository.ts (excerpt)"
await this.prisma.order.update({
  where: { id },
  data: {
    status: nextStatus,
    statusNew: nextStatus,
  },
});
```

**Dual write comes before the backfill**, because rows written during the backfill must land in both columns.
A backfill that runs before the new code is deployed misses every row written between the backfill and the
deploy, and the new column silently drifts.

Backfill old rows in batches, in a separate job, while both versions are running:

```ts title="scripts/backfill-status.ts"
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const batchSize = 1_000;

async function main() {
  for (;;) {
    const updated = await prisma.$executeRaw`
      WITH batch AS (
        SELECT id FROM orders
        WHERE status_new IS NULL
        ORDER BY id
        LIMIT ${batchSize}
      )
      UPDATE orders o
      SET status_new = o.status
      FROM batch
      WHERE o.id = batch.id`;

    console.log(`updated ${updated} rows`);
    if (updated === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

void main().finally(() => prisma.$disconnect());
```

```bash
npx ts-node scripts/backfill-status.ts
```

```text
updated 1000 rows
updated 1000 rows
updated 137 rows
updated 0 rows
```

One large `UPDATE` holds locks and grows the write-ahead log for minutes. Batches keep each transaction short
and let production traffic through between them.

After the backfill finishes, change reads to the new column and stop writing the old one. Release 2 then
tightens the constraint and drops the old column.

```sql title="release 2: contract"
ALTER TABLE orders ALTER COLUMN status_new SET NOT NULL;
ALTER TABLE orders DROP COLUMN status;
ALTER TABLE orders RENAME COLUMN status_new TO status;
```

`SET NOT NULL` scans the table and takes a lock. On a large table, add a validated check first, then set the
constraint, which needs only a short lock:

```sql
ALTER TABLE orders
  ADD CONSTRAINT orders_status_new_not_null CHECK (status_new IS NOT NULL) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_status_new_not_null;
ALTER TABLE orders ALTER COLUMN status_new SET NOT NULL;
```

| Change | Safe in one release? |
|---|---|
| Add a nullable column | Yes |
| Add an index concurrently | Yes, with `CREATE INDEX CONCURRENTLY` |
| Add a `NOT NULL` column without a default | No, use expand and contract |
| Rename a column | No, the old code breaks |
| Drop a column | No, wait until no code reads it |
| Change a type | Rarely, and never on a large table without a plan |

A large backfill should run in batches, not one transaction that locks the table for minutes. [Chapter 23](../databases/advanced-database-engineering.md)
covers batching and lock behavior.

## Choose a target platform

The rest of this chapter uses Kubernetes, because its vocabulary appears in most job descriptions and its
probes make the deployment rules concrete. It is not the only honest option.

| Platform | What you operate | Good fit | Cost |
|---|---|---|---|
| Single VM with Docker Compose | The VM, the proxy, the containers | A small team, predictable traffic | You patch the OS |
| Managed container platform | The container, not the machine | A team without an operations rota | Less control over networking |
| Kubernetes | The cluster, or a managed cluster | Many services, autoscaling, a platform team | The highest complexity |
| Serverless functions | One handler at a time | Spiky, stateless endpoints | Cold starts, connection limits |

A Compose deployment is a real deployment when it has a health check, a restart policy and a proxy:

```yaml title="docker-compose.production.yml"
services:
  api:
    image: registry.example.com/orders-api:1.24.0
    restart: unless-stopped
    env_file: .env.production
    expose:
      - '3000'
    healthcheck:
      test: ['CMD', 'node', '-e', "fetch('http://127.0.0.1:3000/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 10s
      timeout: 3s
      retries: 3

  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports:
      - '80:80'
      - '443:443'
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data

volumes:
  caddy-data:
```

```text title="Caddyfile"
api.example.com {
  reverse_proxy api:3000
}
```

Caddy obtains and renews the TLS certificate. `restart: unless-stopped` restarts a crashed container, and the
health check gives the proxy a signal. What this setup does not give you is a rolling update: replacing the
container has a short gap. For zero downtime on one machine, run two API services behind the proxy and
replace them one at a time.

Kubernetes is worth its cost when you need scheduling across machines, autoscaling and a platform team. It
is not a requirement for a production NestJS API.

## The Kubernetes words

| Word | Plain-English meaning |
|---|---|
| **Pod** | One running copy of your container, with its own IP. |
| **Deployment** | The desired number of pods and how to replace them. |
| **Service** | A stable name and IP that forwards to the current pods. |
| **Ingress** | The HTTP entry point that routes a host name to a Service. |
| **Probe** | A check Kubernetes runs against a pod to decide health. |
| **ConfigMap** | Non-secret configuration mounted into a pod. |
| **Secret** | A namespaced object for sensitive values, encoded rather than encrypted by itself. |
| **HPA** | Horizontal Pod Autoscaler: adds or removes pods from a metric. |
| **Namespace** | A named group of objects, used for separation and access control. |
| **Manifest** | A YAML file that describes one or more objects. |

A Secret is base64-encoded, not encrypted. Anyone with read access to the namespace can decode it, so enable
encryption at rest and restrict `get secrets` with RBAC. [Security](../security/application-security.md) owns
the secret-management policy.

## Put TLS in front

A **reverse proxy** terminates TLS, forwards requests to the application and adds headers the application
needs to know the original request.

```nginx title="/etc/nginx/conf.d/api.conf"
server {
    listen 80;
    server_name api.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name api.example.com;

    ssl_certificate     /etc/letsencrypt/live/api.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.example.com/privkey.pem;

    client_max_body_size 10m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 30s;
    }
}
```

```ts title="src/main.ts (excerpt)"
const server = app.getHttpAdapter().getInstance();
server.set('trust proxy', 1);
```

`trust proxy` tells Express to read the client address from `X-Forwarded-For`. Without it, every request
appears to come from the proxy, and rate limits, logs and audit trails use the wrong address.

Set it to the number of trusted proxies, not `true`. `true` trusts any `X-Forwarded-For` header, which a
client can forge when it reaches the application directly.

| Header | Used for |
|---|---|
| `X-Forwarded-For` | The original client address |
| `X-Forwarded-Proto` | Whether the original request used HTTPS |
| `Host` | Generating absolute URLs and redirects |
| `X-Request-Id` | Correlating logs across the proxy and the app |

TLS ends at the proxy, so the connection from the proxy to the application is plain HTTP. Keep that leg on
a private network or a loopback address. Do not expose the application port publicly.

## Roll out without dropping requests

A **rolling update** replaces replicas one or two at a time. It is zero-downtime only when three things
are true: a new replica becomes ready before it receives traffic, an old replica stops receiving traffic
before it exits, and it finishes in-flight requests before exiting.

```yaml title="k8s/deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders-api
spec:
  replicas: 3
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 0
      maxSurge: 1
  selector:
    matchLabels:
      app: orders-api
  template:
    metadata:
      labels:
        app: orders-api
    spec:
      terminationGracePeriodSeconds: 40
      containers:
        - name: api
          image: registry.example.com/orders-api:1.24.0
          ports:
            - containerPort: 3000
          envFrom:
            - secretRef:
                name: orders-api-secrets
          readinessProbe:
            httpGet:
              path: /health/ready
              port: 3000
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 2
          livenessProbe:
            httpGet:
              path: /health/live
              port: 3000
            periodSeconds: 10
            timeoutSeconds: 2
            failureThreshold: 3
          resources:
            requests:
              cpu: 100m
              memory: 256Mi
            limits:
              cpu: 500m
              memory: 512Mi
```

`maxUnavailable: 0` means Kubernetes starts a new pod before stopping an old one, so capacity never drops
below three. `maxSurge: 1` allows one extra pod during the update.

| Setting | Effect if too low | Effect if too high |
|---|---|---|
| `initialDelaySeconds` | Probe fails before the app starts | Slow rollout |
| `periodSeconds` | Slow detection of a bad replica | Probe load |
| `failureThreshold` | One blip removes a healthy pod | A broken pod stays in rotation |
| `terminationGracePeriodSeconds` | In-flight requests are killed | Slow deploys |

The grace period must be longer than the application's shutdown. If the app needs 10 seconds to drain,
40 seconds leaves room for the proxy to notice and for the connection to close.

```yaml title="k8s/service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: orders-api
spec:
  selector:
    app: orders-api
  ports:
    - port: 80
      targetPort: 3000
```

```yaml title="k8s/hpa.yaml"
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: orders-api
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: orders-api
  minReplicas: 3
  maxReplicas: 12
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 65
```

CPU is a rough scaling signal. If the workload is I/O-bound, scale on requests per second or queue depth
instead. Scale up before the pool or the database is saturated, not after.

`minReplicas: 3` keeps one replica available during a node failure and one during a rolling update.

## Stage the pipeline

A CI pipeline turns a commit into a tested image and a verified release.

```yaml title=".github/workflows/deploy.yml"
name: deploy

on:
  push:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run build
      - run: npm test -- --runInBand

  image:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: docker build -t registry.example.com/orders-api:${{ github.sha }} .
      - run: docker push registry.example.com/orders-api:${{ github.sha }}

  migrate:
    needs: image
    runs-on: ubuntu-latest
    environment: production
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: npx prisma migrate deploy
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}

  deploy:
    needs: migrate
    runs-on: ubuntu-latest
    environment: production
    steps:
      - run: kubectl set image deployment/orders-api api=registry.example.com/orders-api:${{ github.sha }}
      - run: kubectl rollout status deployment/orders-api --timeout=5m
```

The workflow above is a sketch for a Kubernetes target. The important properties are more general:

- Tests gate the image build.
- The image is tagged with the commit, never `latest`.
- Migrations run once, in a job with production credentials.
- The deploy waits for rollout status and fails if it does not become healthy.
- The production environment requires approval if the team wants a human gate.

| Stage | Fails when | Should block deploy |
|---|---|---|
| Lint | A rule is violated | Yes |
| Unit tests | A test fails | Yes |
| Build | TypeScript does not compile | Yes |
| Image scan | A critical vulnerability is found | Usually yes |
| Migration | The schema change fails | Yes |
| Rollout | Probes never become ready | Yes |
| Smoke test | A critical endpoint fails | Yes, and roll back |

Do not put `latest` in a production manifest. A rollback needs a known previous tag, and two deploys of
`latest` are indistinguishable.

## Choose a release strategy

| Strategy | How it works | Cost | Best for |
|---|---|---|---|
| Recreate | Stop all old, start all new | Downtime | Internal tools |
| Rolling | Replace replicas gradually | Two versions briefly | Most web APIs |
| Blue-green | Run two full environments, switch traffic | Double capacity briefly | Fast rollback needs |
| Canary | Send a small share to the new version | Routing complexity | High-risk changes |

A rolling update runs two versions at once. That is why migrations must be compatible with both. A
blue-green deploy switches a router or DNS record; a rollback is a switch back, as long as the database
change is backward compatible.

A canary needs a way to route by header or percentage and a way to compare error rate and latency between
versions. Without that comparison, a canary is just a slow rolling update.

## Set reliability targets

A target turns "the API should be reliable" into a number you can measure and spend.

| Term | Plain-English meaning | Example |
|---|---|---|
| **SLI** | The measurement you take | The share of requests that return a non-5xx response |
| **SLO** | The target for that measurement | 99.9 percent of requests succeed over 30 days |
| **SLA** | A contract with a customer, usually weaker than the SLO | 99.5 percent, with service credits |
| **Error budget** | The failure the SLO allows | 0.1 percent of 30 days is about 43 minutes |
| **RPO** | Recovery point objective: how much data you can lose, measured in time | 5 minutes |
| **RTO** | Recovery time objective: how long recovery may take | 1 hour |

RPO decides the backup design. A nightly dump gives an RPO of up to 24 hours. Write-ahead log archiving
reduces it to minutes. RTO decides the restore design: a dump that takes six hours to restore cannot meet a
one-hour RTO, no matter how often it runs.

```text
SLO:   99.9% of requests succeed over 30 days
Budget: 43 minutes of full failure per 30 days
RPO:   5 minutes  -> WAL archiving, not only a nightly dump
RTO:   1 hour     -> a restore that has been timed, not assumed
```

An SLO is not a promise that nothing fails. It is a budget that tells you when to stop shipping features and
fix reliability. [Observability](observability.md) covers the error-ratio query that measures it, and
[Reliability](reliability.md) covers the burn-rate alert.

## Back up and restore

A backup that has never been restored is a hope. Test the restore on a schedule.

```bash
# Compressed custom-format dump
pg_dump -Fc -h db.example.com -U app -d orders > orders-2026-03-14.dump

# Restore into a fresh database
createdb -h db.example.com -U app orders_restore
pg_restore -h db.example.com -U app -d orders_restore orders-2026-03-14.dump
```

```bash
# Verify row counts after a restore
psql -h db.example.com -U app -d orders_restore -c \
  "select count(*) from orders;"
```

| Requirement | Why |
|---|---|
| Automated daily backups | Human schedules fail |
| Backups in another region | A regional outage takes both copies |
| Encryption at rest | A dump contains customer data |
| Retention policy | Compliance and cost |
| Point-in-time recovery | Restore to just before a bad migration |
| A restore test | Proves the backup is usable |
| A recorded restore time | Sets the recovery objective |

For point-in-time recovery, the database must keep write-ahead log segments. A daily dump loses up to a
day of writes; WAL archiving reduces that to minutes.

## Disaster recovery

**Disaster recovery** is the plan for losing a whole environment, not one process. A bad deploy is not a
disaster; a deleted database, a lost region or a compromised cloud account is.

The plan answers four questions before the incident:

| Question | Why it must be written down |
|---|---|
| What can we lose? | That number is the RPO and it sets the backup design. |
| How long may recovery take? | That number is the RTO and it rules out slow restore paths. |
| Who can start recovery? | At 3 a.m. the on-call must not need to find a password. |
| How do we know it worked? | A restore without a check is not a recovery. |

```text
Scenario: the primary database is deleted at 14:02.
14:03  Alert fires on failed readiness and database errors.
14:05  On-call declares an incident and stops deploys.
14:10  Restore the latest snapshot into a new instance.
14:25  Replay WAL to 14:01:30 (the last good point).
14:35  Point DATABASE_URL at the new instance and restart the API.
14:40  Verify a known order, a known customer and the row counts.
14:50  Re-enable writes and tell support what was lost.
```

Recovery order matters. Restore the data first, then the application, then traffic. Pointing the app at a
half-restored database makes the incident worse and corrupts the evidence.

| Loss | Recovery path | Warning |
|---|---|---|
| One container | The orchestrator restarts it | No data loss if the database is separate |
| One availability zone | The platform moves the workload | The database must also be multi-zone |
| The primary database | Promote a replica or restore a snapshot | Replica promotion may lose the last writes |
| A whole region | Restore in another region and change DNS | The RTO includes DNS TTL and certificate time |
| A cloud account | Restore from a separate account or provider | Backups in the same account are not backups |

The last row is the one teams skip. If the backups live in the account that was compromised, the attacker
deletes the backups too. Keep at least one copy in a different account, with different credentials.

A **failover** is switching to a standby that is already running. A **restore** is rebuilding from a backup.
Failover is fast and only covers the failure it was designed for. Restore is slow and covers everything, so
test it. [Distributed Systems](distributed-systems.md) covers replication lag and what promotion can lose.

## Verify and roll back

A deploy is not finished when the rollout reports success. Check the behaviour that matters.

```bash
curl -fsS https://api.example.com/health/ready
curl -fsS -o /dev/null -w '%{http_code}\n' https://api.example.com/orders
```

```text
1. Readiness returns 200 on every replica
2. Error rate is at or below the pre-deploy level
3. p95 latency is within the SLO
4. A critical write succeeds end to end
5. No new error group appears in the tracker
```

Rollback order matters. If the release included a backward-compatible migration, rolling back the image is
enough. If it included a destructive migration, the old image may no longer work.

```bash
kubectl rollout undo deployment/orders-api
kubectl rollout status deployment/orders-api
```

| Change | Rollback |
|---|---|
| Code only | Deploy the previous image |
| Additive migration | Deploy the previous image; the new column stays |
| Destructive migration | Restore the database, then the image |
| Data backfill | Reverse it only if the old code can read the new shape |

This is why expand and contract is worth the extra release: it keeps the rollback to a single image change.

## Write the runbook

A **runbook** is the page someone opens at 2 a.m. It should be short, specific and tested.

```markdown title="docs/runbook.md (excerpt)"
# Orders API runbook

## Deploy
1. Merge to main; CI builds and tests.
2. Approve the production migration job.
3. Watch the rollout: kubectl rollout status deployment/orders-api
4. Check /health/ready, error rate and p95 for 10 minutes.

## Rollback
1. kubectl rollout undo deployment/orders-api
2. If the release had a destructive migration, restore the database first.

## Database is down
1. Check the provider status page.
2. Confirm the pool is not exhausted: SELECT count(*) FROM pg_stat_activity;
3. Fail over to the replica only with the on-call lead.

## Queue is backing up
1. Check consumer count and prefetch.
2. Check the dead-letter queue.
3. Scale consumers only if the database has headroom.
```

| Section | Content |
|---|---|
| Deploy | The exact commands and the verification |
| Rollback | The image command and the database condition |
| Dependencies | Status pages and contact paths |
| Common failures | Symptom, check, action |
| Escalation | Who to call and when |

Keep secrets out of the runbook. Link to the secret store, not the value.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Building in production | The artifact differs from what was tested | Build once in CI |
| `npm install` in the image | The lockfile drifts | `npm ci` |
| Dev dependencies in the image | Larger image and more vulnerabilities | `--omit=dev` |
| `.env` copied into the image | Secrets leak through the registry | Inject at run time |
| Migrating on app startup | Replicas race and crash | A separate release job |
| Dropping a column in one release | Old replicas fail during rollout | Expand and contract |
| `trust proxy` set to `true` | Clients can forge their address | Set the proxy count |
| No readiness probe | Traffic reaches a booting replica | Add `/health/ready` |
| Grace period shorter than drain | In-flight requests fail | Align the timers |
| `latest` image tag | Rollback target is unknown | Tag with the commit |
| Untested backups | The restore fails when needed | Restore on a schedule |
| No verification after deploy | A broken release is discovered by users | Smoke test and watch metrics |
| Backfill before dual write | Rows written during the backfill are missed | Deploy dual writes first, then backfill |
| No RPO or RTO | The backup cannot meet a recovery promise | Write the numbers before choosing the tool |
| Kubernetes for one small API | Complexity with no platform team | Compose behind a proxy is a valid deployment |

## Practice

!!! example "Exercise 50.1: Build and run the artifact"

    Run `npm run build`, then `node dist/main.js` with production environment variables. Confirm the app
    starts without TypeScript or the Nest CLI installed. Check that `/health/ready` returns 200.

!!! example "Exercise 50.2: Break a rolling update"

    Set the readiness path to a route that does not exist and run a rollout. Watch it stall. Restore the
    path and confirm the rollout completes.

!!! example "Exercise 50.3: Expand and contract"

    Rename a column in two releases. In release 1, add the new column and write both. In release 2, stop
    writing the old column, then drop it. Confirm the old image still works after release 1.

!!! example "Exercise 50.4: Restore a backup"

    Dump a development database, restore it into a new database and compare row counts. Record how long
    the restore took.

## Summary

- Build once in CI and deploy the same artifact to every environment.
- Install with `npm ci --omit=dev`, run as a non-root user and keep secrets out of the image.
- Set `NODE_ENV`, `TZ`, the port and a heap limit below the container limit.
- Run migrations in a release job before the new code serves traffic.
- Expand, dual write, backfill in batches, then contract so old and new replicas can run at once.
- Generate the Prisma client in the image; the build can succeed while startup fails without it.
- Kubernetes is one platform, not the definition of production; a proxy and Compose can be enough.
- Write the SLO, RPO and RTO before choosing backups or a platform.
- A disaster plan covers a lost region or account, and its restore is tested, not assumed.
- Terminate TLS at a reverse proxy and set `trust proxy` to the real proxy count.
- Readiness, `maxUnavailable: 0` and a grace period longer than the drain give zero-downtime rollouts.
- Tag images with the commit and gate deploys on tests and a successful rollout.
- Back up, and test the restore.
- Verify error rate and latency after deploy, and keep a rollback that matches the migration.
- A short, tested runbook is part of the deployment.

## Related chapters

- Previous: [Observability](observability.md)
- Next: [Distributed Systems](distributed-systems.md)
- Docker and images: [Docker](../infrastructure/docker.md)
- Configuration and secrets: [Configuration](../infrastructure/configuration.md)
- Health probes and shutdown: [Reliability](reliability.md)
- Metrics and alerts: [Observability](observability.md)
