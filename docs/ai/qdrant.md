# Qdrant

The help centre has 40,000 articles. A customer types "I want my money back" and the keyword search
returns nothing, because the refund article says "reimbursement" and never uses the word "money". The
support agent finds it by hand, again.

A vector database stores the meaning of each article as numbers and finds the closest meanings to a
question. Qdrant is one such database: it keeps vectors next to JSON payloads, filters on those
payloads, and combines several search methods in one request.

## What you will learn

- What a collection, a point, a vector and a payload are
- How to run Qdrant locally and inspect it
- How to create a collection with the right size and distance metric
- How to insert, update and delete points
- How to search by vector and read the score
- How to filter by tenant, language, date or status
- How to index payload fields so filters stay fast
- How to scroll through a collection for re-indexing
- How to combine dense and sparse search with reciprocal rank fusion
- How quantization and HNSW settings trade memory for recall
- How to keep one collection safe for many tenants
- How to connect Qdrant to a NestJS service
- How to back up and restore a collection

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Collection** | A named group of points that share one vector configuration, like a table. |
| **Point** | One stored record: an id, one or more vectors and an optional payload. |
| **Payload** | JSON data attached to a point, used for filters and for display. |
| **Named vector** | One of several vectors on the same point, each with its own name and size. |
| **Dense vector** | A vector where almost every number is non-zero, such as an embedding. |
| **Sparse vector** | A vector that stores only the positions that have a value, used for keyword weights. |
| **Distance metric** | The rule that decides how close two vectors are: Cosine, Dot, Euclid or Manhattan. |
| **Score** | The number Qdrant returns for a match; higher usually means closer. |
| **Filter** | A condition on payload fields that removes points from the result. |
| **Payload index** | A lookup structure that makes a payload filter fast. |
| **HNSW** | The graph index Qdrant uses for approximate nearest-neighbour search. |
| **Recall** | The share of truly relevant results that a search actually returns. |
| **Quantization** | Storing vectors in fewer bits to save memory, at a small cost in accuracy. |
| **RRF** | Reciprocal rank fusion: combining ranked lists by adding `1 / (k + rank)`. |
| **Snapshot** | A backup file of a collection or of the whole instance. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Runtime | Docker image, ports, dashboard, health check |
| Schema | Collections, vector size, distance, named and sparse vectors |
| Writes | Upsert, set payload, delete by id, delete by filter |
| Reads | Query, score threshold, `with_payload`, `with_vector` |
| Filters | `must`, `should`, `must_not`, match, range, geo, full text |
| Indexes | Payload indexes and why they change filter speed |
| Paging | Scroll with an offset for exports and re-indexing |
| Hybrid | Dense and sparse prefetch, RRF fusion |
| Memory | HNSW parameters, quantization, on-disk vectors |
| Tenancy | Payload filters, separate collections, access rules |
| Operations | Snapshots, restore, collection info, deletion |
| NestJS | Client provider, module, typed service methods |

## Run Qdrant locally

The official image exposes REST on port 6333 and gRPC on port 6334:

```bash
docker run -d --name qdrant \
  -p 6333:6333 \
  -p 6334:6334 \
  -v qdrant_storage:/qdrant/storage \
  qdrant/qdrant
```

```bash
docker ps --filter name=qdrant --format '{{.Status}} {{.Ports}}'
```

```text
Up 12 seconds 0.0.0.0:6333-6334->6333-6334/tcp
```

The volume keeps data when the container is removed. Without it, every `docker rm` erases the
collection with the container, which is the same problem [Chapter 33](../infrastructure/docker.md) described for any stateful service.

Check that the HTTP API answers:

```bash
curl -s http://localhost:6333/healthz
```

```text
healthz check passed
```

Open `http://localhost:6333/dashboard` for the web UI. It shows collections, points and a console where
you can run the same requests as `curl`. The dashboard is a development tool; do not expose it to the
internet.

### Add it to Compose

```yaml title="docker-compose.yml (excerpt)"
services:
  qdrant:
    image: qdrant/qdrant
    ports:
      - "6333:6333"
    volumes:
      - qdrant_storage:/qdrant/storage

volumes:
  qdrant_storage:
```

The API service reaches it at `http://qdrant:6333`, using the Compose service name as the host, exactly
as [Chapter 33](../infrastructure/docker.md) explained for PostgreSQL.

## The data model

A collection is the closest thing Qdrant has to a table. It fixes the vector size and distance metric
for every point inside it, so two collections with different embedding models stay separate.

```text
collection: help_articles
  point: 6f1c2a7e-...
    vector:  [0.012, -0.044, 0.981, ...]       1536 numbers
    payload: { article_id: 42, title: "Refunds",
               section: "payments", locale: "en",
               published: true, updated_at: "2026-11-02" }
```

A **point** has three parts:

| Part | Required | Purpose |
|---|---|---|
| `id` | Yes | Unsigned integer or UUID; identifies the point |
| `vector` | Yes | One vector, or one per named vector |
| `payload` | No | JSON fields for filtering and display |

The id is not generated for you in the way a database sequence is. Choose it yourself, and choose one
that you can recompute: a UUID derived from the article id and chunk number makes re-ingestion
idempotent. Upserting the same id twice overwrites the point instead of duplicating it.

### Pick the size and the metric

```bash
curl -s -X PUT http://localhost:6333/collections/help_articles \
  -H 'Content-Type: application/json' \
  -d '{
    "vectors": { "size": 1536, "distance": "Cosine" }
  }'
```

```json
{ "result": true, "status": "ok", "time": 0.002 }
```

`size` must match the embedding model: 1536 for `text-embedding-3-small` at its default, 3072 for
`text-embedding-3-large`. `distance` decides how scores are computed.

| Distance | Score meaning | Use it for |
|---|---|---|
| `Cosine` | Higher is closer, range -1 to 1 | Text embeddings, the usual default |
| `Dot` | Higher is closer, unbounded | Models trained for dot product, recommendations |
| `Euclid` | Lower is closer | Geometric data, some image models |
| `Manhattan` | Lower is closer | Rare; check the model's documentation |

`Cosine` normalises stored vectors, so the comparison ignores length. If your model documentation says
to use dot product, follow the model, not the default in a tutorial.

Inspect the result:

```bash
curl -s http://localhost:6333/collections/help_articles | jq '.result.config.params'
```

```json
{ "vectors": { "size": 1536, "distance": "Cosine" } }
```

`jq` is a command-line JSON viewer, not part of Qdrant. If it is not installed, drop the pipe and read
the raw response.

## Insert points

Install the official REST client for application code:

```bash
npm install @qdrant/js-client-rest
```

```ts title="src/search/qdrant.client.ts"
import { QdrantClient } from '@qdrant/js-client-rest';

export const qdrant = new QdrantClient({
  url: process.env.QDRANT_URL ?? 'http://localhost:6333',
  apiKey: process.env.QDRANT_API_KEY,
});
```

```bash
curl -s -X PUT 'http://localhost:6333/collections/help_articles/points?wait=true' \
  -H 'Content-Type: application/json' \
  -d '{
    "points": [
      {
        "id": "0b6f3a1e-8f2d-5c41-9b7a-2d1e4c5f6a70",
        "vector": [0.012, -0.044, 0.981],
        "payload": {
          "article_id": 42,
          "title": "Getting your money back",
          "section": "payments",
          "locale": "en",
          "published": true,
          "tenant_id": "shop-a"
        }
      }
    ]
  }'
```

```json
{ "result": { "operation_id": 0, "status": "completed" }, "status": "ok", "time": 0.004 }
```

The example vector is shortened to three numbers so the request stays readable. A real insert sends all
1536 values, or Qdrant rejects it with a dimension error. The same error appears when you change the
embedding model and forget to recreate the collection.

`wait=true` makes the request return after the write is applied. Without it the write is acknowledged
before it is durable, which is fine for bulk ingestion but confusing in a first experiment.

The same insert through the client:

```ts title="src/search/articles.repository.ts"
await qdrant.upsert('help_articles', {
  wait: true,
  points: [
    {
      id: pointId,
      vector: embedding,
      payload: {
        articleId: 42,
        title: 'Getting your money back',
        section: 'payments',
        locale: 'en',
        published: true,
        tenantId: 'shop-a',
      },
    },
  ],
});
```

Send many points in one request during ingestion. A single point per HTTP call turns a ten-minute job
into an hour of network round trips.

```ts title="src/search/articles.repository.ts (excerpt)"
await qdrant.upsert('help_articles', {
  wait: true,
  points: chunks.map((chunk) => ({
    id: chunk.id,
    vector: chunk.embedding,
    payload: { articleId: chunk.articleId, text: chunk.text, locale: chunk.locale },
  })),
});
```

Keep batches in the low hundreds. The right size depends on vector dimensions and the server's memory;
measure a batch of 100 and a batch of 1000 before choosing.

## Search by vector

```bash
curl -s -X POST http://localhost:6333/collections/help_articles/points/query \
  -H 'Content-Type: application/json' \
  -d '{
    "query": [0.011, -0.040, 0.977],
    "limit": 3,
    "with_payload": true
  }'
```

```json
{
  "result": {
    "points": [
      {
        "id": "0b6f3a1e-8f2d-5c41-9b7a-2d1e4c5f6a70",
        "score": 0.912,
        "payload": { "title": "Getting your money back", "section": "payments" }
      }
    ]
  },
  "status": "ok"
}
```

The endpoint is `/points/query`, not `/points/search`. Qdrant replaced the older search endpoints with
the universal query API, and the JS client version that matches Qdrant 1.19 removed `search()` in
favour of `query()`. If a tutorial still calls `client.search()`, it is written for an older release.

```ts title="src/search/articles.repository.ts (excerpt)"
const result = await qdrant.query('help_articles', {
  query: embedding,
  limit: 5,
  with_payload: true,
});

return result.points.map((point) => ({
  score: point.score,
  title: point.payload?.title,
  text: point.payload?.text,
}));
```

The client returns `{ points: [...] }`, not a bare array. Each point carries `id`, `score` and the
payload fields you asked for.

| Option | Default | Effect |
|---|---|---|
| `limit` | 10 | Maximum number of points returned |
| `with_payload` | `true` | Include the payload, or list the fields you need |
| `with_vector` | `false` | Include the stored vector in the response |
| `score_threshold` | none | Drop points below (or above) a score |
| `offset` | 0 | Skip the first N results of the main query |
| `using` | default vector | Which named vector to search |

Ask for `with_payload: ['title', 'url', 'text']` instead of `true` when points carry large payloads.
Returning a 4000-character article body for 20 results sends 80 KB the caller may never read.

### Set a score threshold

A search always returns the closest points, even when nothing is close. A threshold turns "closest" into
"close enough".

```ts title="src/search/articles.repository.ts (excerpt)"
const result = await qdrant.query('help_articles', {
  query: embedding,
  limit: 5,
  score_threshold: 0.72,
  with_payload: ['title', 'url'],
});
```

```text
Question: "Can I cancel after dispatch?"
scores:    0.81  0.78  0.61
returned:  two points
```

The threshold value depends on the model and the data. Measure it: take 30 real questions, record the
scores of the correct article, and choose a value below the weakest correct match. A threshold copied
from a blog post will either hide good answers or let bad ones through.

When nothing passes, return an empty result and let the caller offer a human handoff. That is a better
outcome than an answer built from three unrelated articles.

## Filter by payload

A tenant must never see another tenant's articles. A locale must return articles in the customer's
language. A draft must never appear in search. These are payload filters, and they run inside the same
query.

```ts title="src/search/articles.repository.ts (excerpt)"
const result = await qdrant.query('help_articles', {
  query: embedding,
  limit: 5,
  with_payload: ['title', 'url'],
  filter: {
    must: [
      { key: 'tenantId', match: { value: 'shop-a' } },
      { key: 'locale', match: { value: 'en' } },
      { key: 'published', match: { value: true } },
    ],
  },
});
```

```bash
curl -s -X POST http://localhost:6333/collections/help_articles/points/query \
  -H 'Content-Type: application/json' \
  -d '{
    "query": [0.011, -0.040, 0.977],
    "limit": 5,
    "filter": {
      "must": [
        { "key": "tenant_id", "match": { "value": "shop-a" } },
        { "key": "locale", "match": { "value": "en" } }
      ],
      "must_not": [
        { "key": "status", "match": { "value": "draft" } }
      ]
    }
  }'
```

`must` requires every condition. `should` requires at least one unless `minimum_should` says otherwise.
`must_not` excludes matches. A filter without a vector still works; it becomes a filtered list ordered
by id.

| Condition | Example | Matches |
|---|---|---|
| `match` | `{ key: 'locale', match: { value: 'en' } }` | Exact value |
| `match.any` | `{ key: 'locale', match: { any: ['en', 'de'] } }` | One of several values |
| `range` | `{ key: 'price', range: { gte: 10, lte: 50 } }` | Numbers and dates |
| `values_count` | `{ key: 'tags', values_count: { gte: 2 } }` | Arrays with a length |
| `is_empty` | `{ is_empty: { key: 'deleted_at' } }` | Missing or null field |
| `has_id` | `{ has_id: [1, 2, 3] }` | Specific point ids |

Dates need care. Store them as ISO 8601 strings or as Unix timestamps, consistently. Qdrant can compare
either, but a collection that mixes both produces filters that silently match nothing.

### Index the fields you filter

An unindexed payload filter reads every candidate point. On 40,000 articles that is tolerable; on
40 million it is not.

```bash
curl -s -X PUT 'http://localhost:6333/collections/help_articles/index?wait=true' \
  -H 'Content-Type: application/json' \
  -d '{ "field_name": "tenant_id", "field_schema": "keyword" }'
```

```json
{ "result": { "operation_id": 1, "status": "completed" }, "status": "ok" }
```

```ts title="src/search/articles.repository.ts (excerpt)"
await qdrant.createPayloadIndex('help_articles', {
  field_name: 'tenantId',
  field_schema: 'keyword',
  wait: true,
});
```

| Field schema | Use it for |
|---|---|
| `keyword` | Exact strings: tenant id, locale, status, category |
| `integer` | Whole numbers: article id, stock count |
| `float` | Decimal numbers: price, rating |
| `bool` | True or false flags |
| `datetime` | ISO 8601 timestamps with range filters |
| `geo` | Latitude and longitude with radius filters |
| `text` | Full-text search with tokenisation |
| `uuid` | UUID strings |

Create the index before the collection grows large. Adding one later still works, but the build reads
every point and takes time on a big collection.

### Full-text search inside a filter

A `text` index enables word matching on a payload field. This is the keyword half of a hybrid search.

```bash
curl -s -X PUT 'http://localhost:6333/collections/help_articles/index?wait=true' \
  -H 'Content-Type: application/json' \
  -d '{ "field_name": "title", "field_schema": "text" }'
```

```ts title="src/search/articles.repository.ts (excerpt)"
filter: {
  must: [
    { key: 'title', match: { text: 'refund policy' } },
    { key: 'locale', match: { value: 'en' } },
  ],
}
```

The `text` match applies the index's tokenizer and lowercasing rules. For phrase matching, pass
`match: { phrase: 'refund policy' }` instead. Check the tokenizer settings on the field index if
compound words or accents behave unexpectedly.

## Update and delete

Change one field without replacing the vector:

```bash
curl -s -X POST 'http://localhost:6333/collections/help_articles/points/payload?wait=true' \
  -H 'Content-Type: application/json' \
  -d '{
    "payload": { "published": false },
    "points": ["0b6f3a1e-8f2d-5c41-9b7a-2d1e4c5f6a70"]
  }'
```

```ts title="src/search/articles.repository.ts (excerpt)"
await qdrant.setPayload('help_articles', {
  payload: { published: false },
  points: [pointId],
  wait: true,
});
```

Delete by id, or by filter when an article is removed:

```ts title="src/search/articles.repository.ts (excerpt)"
await qdrant.delete('help_articles', {
  wait: true,
  filter: {
    must: [{ key: 'articleId', match: { value: 42 } }],
  },
});
```

```bash
curl -s -X POST 'http://localhost:6333/collections/help_articles/points/delete?wait=true' \
  -H 'Content-Type: application/json' \
  -d '{ "filter": { "must": [ { "key": "article_id", "match": { "value": 42 } } ] } }'
```

Deleting by filter is how re-ingestion stays clean: delete every chunk of an article, then insert the
new chunks. Do it in that order, not the reverse, or old and new chunks both appear in search.

Count what is left:

```bash
curl -s -X POST http://localhost:6333/collections/help_articles/points/count \
  -H 'Content-Type: application/json' \
  -d '{ "exact": true }'
```

```json
{ "result": { "count": 1284 }, "status": "ok", "time": 0.001 }
```

`exact: true` counts every point. Without it Qdrant may return an approximation, which is faster and
fine for a dashboard.

## Scroll for exports and re-indexing

A query needs a vector. When you need to walk the collection, use scroll.

```ts title="scripts/reindex.ts"
let offset: string | number | undefined;

do {
  const page = await qdrant.scroll('help_articles', {
    limit: 100,
    with_payload: true,
    with_vector: false,
    offset,
  });

  for (const point of page.points) {
    await reindex(point);
  }

  offset = page.next_page_offset ?? undefined;
} while (offset !== undefined);
```

Scroll returns `points` and `next_page_offset`. When the offset is `null` or `undefined`, the collection
is finished. Keep the page size modest: a large page holds many payloads in memory at once.

This is the loop for a model migration. Embed every chunk with the new model, write it to a new
collection, verify the counts, then switch the application's collection name. Never rewrite vectors in
place while the old model is still serving queries.

## Hybrid search

A dense embedding understands meaning. A sparse vector understands exact words, product codes and
names. Hybrid search runs both and merges the ranked lists.

First, a collection with two named vectors:

```bash
curl -s -X PUT http://localhost:6333/collections/help_articles_hybrid \
  -H 'Content-Type: application/json' \
  -d '{
    "vectors": {
      "dense": { "size": 1536, "distance": "Cosine" }
    },
    "sparse_vectors": {
      "text": { "modifier": "idf" }
    }
  }'
```

`idf` means inverse document frequency: rare words get more weight than common ones. The sparse vector
itself is a pair of lists, `indices` and `values`, produced by a sparse embedding model such as BM25 or
SPLADE.

A point then carries both:

```json
{
  "id": "0b6f3a1e-8f2d-5c41-9b7a-2d1e4c5f6a70",
  "vector": {
    "dense": [0.012, -0.044, 0.981],
    "text": { "indices": [12, 480, 913], "values": [0.71, 0.42, 0.18] }
  },
  "payload": { "title": "Getting your money back" }
}
```

The query sends one prefetch per method, then a fusion step:

```bash
curl -s -X POST http://localhost:6333/collections/help_articles_hybrid/points/query \
  -H 'Content-Type: application/json' \
  -d '{
    "prefetch": [
      { "query": [0.011, -0.040, 0.977], "using": "dense", "limit": 50 },
      { "query": { "indices": [12, 480], "values": [0.71, 0.42] },
        "using": "text", "limit": 50 }
    ],
    "query": { "fusion": "rrf" },
    "limit": 10,
    "with_payload": true
  }'
```

```ts title="src/search/articles.repository.ts (excerpt)"
const result = await qdrant.query('help_articles_hybrid', {
  prefetch: [
    { query: denseVector, using: 'dense', limit: 50 },
    { query: sparseVector, using: 'text', limit: 50 },
  ],
  query: { fusion: 'rrf' },
  limit: 10,
  with_payload: ['title', 'url'],
});
```

Each prefetch produces its own ranked list. `rrf` combines them by adding `1 / (60 + rank)` for every
list a point appears in, so a point ranked high by both methods wins.

| Step | What it does | Why it matters |
|---|---|---|
| Prefetch limit | Candidates from each method | Must be at least the final limit plus offset |
| Fusion | Merges the ranked lists | No score normalisation needed |
| Final limit | Results returned | Applied after fusion |

The prefetch limit is not a suggestion. If the main query asks for 10 results with an offset of 20,
each prefetch needs at least 30 candidates, or the final page can be empty.

Hybrid search earns its complexity when users type codes, names and short keyword queries. For pure
natural-language questions, dense search alone is often enough. Measure both on your own questions.

## Memory, speed and recall

Every vector costs memory. At 1536 dimensions and 4 bytes per number, one vector is about 6 KB before
index overhead. Ten million points need roughly 60 GB of raw vectors.

```text
1536 x 4 bytes = 6,144 bytes per vector
10,000,000 x 6,144 = 61.4 GB
```

Three settings reduce that cost: a smaller dimension, quantization, and on-disk storage.

```ts title="src/search/collections.ts (excerpt)"
await qdrant.createCollection('help_articles', {
  vectors: { size: 1536, distance: 'Cosine' },
  quantization_config: {
    scalar: { type: 'int8', quantile: 0.99, always_ram: true },
  },
  hnsw_config: { m: 16, ef_construct: 100 },
});
```

Scalar int8 quantization stores each number in one byte instead of four, cutting vector memory by about
75 percent. `quantile: 0.99` clips extreme values before conversion. `always_ram: true` keeps the
compressed vectors in memory and leaves the originals on disk.

| Setting | Lower value | Higher value |
|---|---|---|
| `m` (HNSW links) | Less memory, lower recall | More memory, better recall |
| `ef_construct` | Faster build, lower quality graph | Slower build, better graph |
| `hnsw_ef` at query time | Faster search, may miss neighbours | Slower search, better recall |
| `quantile` | More compression, more error | Less compression, less error |

Query-time effort is a per-request option:

```ts title="src/search/articles.repository.ts (excerpt)"
const result = await qdrant.query('help_articles', {
  query: embedding,
  limit: 10,
  params: { hnsw_ef: 128, exact: false },
});
```

`exact: true` scans every vector and returns the true nearest neighbours. Use it for an evaluation run
or a small collection, not for production traffic.

Change settings without recreating the collection:

```bash
curl -s -X PATCH http://localhost:6333/collections/help_articles \
  -H 'Content-Type: application/json' \
  -d '{ "optimizers_config": { "default_segment_number": 4 } }'
```

Read the current numbers before guessing:

```bash
curl -s http://localhost:6333/collections/help_articles | jq '.result'
```

The response includes `points_count`, `indexed_vectors_count`, `segments_count` and the optimizer status.
If `indexed_vectors_count` is much lower than `points_count`, the index is still building.

## One collection, many tenants

There are three common layouts:

| Layout | Isolation | Cost | When to use |
|---|---|---|---|
| One collection, `tenant_id` filter | Logical | Lowest | Thousands of small tenants |
| One collection per tenant | Stronger | Higher, more overhead | A few large tenants |
| One instance per tenant | Strongest | Highest | Regulated customers |

For the first layout, the filter must be mandatory in every query. A missing filter is a data leak, and
it will not look like one in code review because the query still returns results.

```ts title="src/search/articles.repository.ts (excerpt)"
export async function searchForTenant(input: {
  tenantId: string;
  embedding: number[];
  limit: number;
}) {
  if (!input.tenantId) {
    throw new Error('tenantId is required');
  }

  const result = await qdrant.query('help_articles', {
    query: input.embedding,
    limit: input.limit,
    filter: {
      must: [
        { key: 'tenantId', match: { value: input.tenantId } },
        { key: 'published', match: { value: true } },
      ],
    },
  });

  return result.points;
}
```

Put the tenant filter in one repository function and never build a query without it. A shared helper
with a required `tenantId` argument turns a forgotten filter into a compile error.

Also restrict the API key. Qdrant supports granular access control on Qdrant Cloud; a read-only key for
search and a separate write key for ingestion limits what a stolen credential can do. The local Docker
image has no authentication by default, which is another reason not to expose port 6333 publicly.

## Back up a collection

A snapshot is a file that can restore a collection elsewhere:

```bash
curl -s -X POST http://localhost:6333/collections/help_articles/snapshots
```

```json
{
  "result": { "name": "help_articles-2026-12-01-09-15-00.snapshot", "creation_time": "..." },
  "status": "ok"
}
```

Download it:

```bash
curl -s -o help_articles.snapshot \
  http://localhost:6333/collections/help_articles/snapshots/help_articles-2026-12-01-09-15-00.snapshot
```

Upload it to a new collection with the same vector configuration. Vectors can always be rebuilt from
the source text, so a snapshot is a convenience, not the only backup. Keep the source documents and the
ingestion script; those are the real recovery plan.

## Use it from NestJS

Wrap the client in a provider so the rest of the application does not construct connections:

```ts title="src/search/qdrant.module.ts"
import { Global, Module } from '@nestjs/common';
import { QdrantClient } from '@qdrant/js-client-rest';

export const QDRANT = Symbol('QDRANT');

@Global()
@Module({
  providers: [
    {
      provide: QDRANT,
      useFactory: () =>
        new QdrantClient({
          url: process.env.QDRANT_URL ?? 'http://localhost:6333',
          apiKey: process.env.QDRANT_API_KEY,
        }),
    },
  ],
  exports: [QDRANT],
})
export class QdrantModule {}
```

```ts title="src/search/articles.service.ts"
import { Inject, Injectable } from '@nestjs/common';
import { QdrantClient } from '@qdrant/js-client-rest';
import { QDRANT } from './qdrant.module';

@Injectable()
export class ArticlesService {
  constructor(@Inject(QDRANT) private readonly qdrant: QdrantClient) {}

  async search(tenantId: string, embedding: number[]) {
    const result = await this.qdrant.query('help_articles', {
      query: embedding,
      limit: 5,
      with_payload: ['title', 'url'],
      filter: {
        must: [
          { key: 'tenantId', match: { value: tenantId } },
          { key: 'published', match: { value: true } },
        ],
      },
    });

    return result.points;
  }
}
```

Start the application after Qdrant, or make the first failed call retry. A `fetch failed` error on
startup usually means the URL or the container is wrong, not that the query is invalid.

Check connectivity once at boot:

```ts title="src/search/qdrant.health.ts"
async onModuleInit() {
  const collections = await this.qdrant.getCollections();
  this.logger.log(`Qdrant connected, ${collections.collections.length} collections`);
}
```

Do not create the collection in `onModuleInit` on every replica. Two replicas starting together can
race, and one receives "collection already exists". Create collections in a migration or a one-off
setup script instead.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Vector size does not match the model | Insert fails with a dimension error | Recreate the collection with the model's size |
| Mixing models in one collection | Results are meaningless | One collection per model and dimension |
| Integer id sent as a string | The point is stored under a different id | Use a number or a UUID, never a numeric string |
| `search()` from an old tutorial | Method missing in the current client | Use `query()` |
| No payload index on a filtered field | Filtered search slows as the collection grows | Create the index |
| Forgetting the tenant filter | One customer sees another's data | Require it in the repository function |
| `with_payload: true` on large payloads | Huge responses and slow serialisation | List the fields you need |
| Threshold copied from a blog | Good answers hidden or bad ones returned | Measure scores on your own questions |
| Rewriting vectors in place during a model change | Mixed old and new vectors serve traffic | Build a new collection and switch |
| Snapshot treated as the only backup | Source documents are lost | Keep the text and the ingestion script |

## Practice

!!! example "Exercise 38.1: Create and inspect a collection"

    Create a collection with 1536 dimensions and `Cosine` distance. Insert three points with different
    payloads. Run `GET /collections/help_articles` and identify `points_count`, `indexed_vectors_count`
    and the vector configuration.

!!! example "Exercise 38.2: Make a filter matter"

    Insert two articles with the same vector but different `tenantId` values. Query without a filter,
    then with each tenant. Confirm that the tenant filter returns only its own point, and create the
    payload index before repeating the query.

!!! example "Exercise 38.3: Break the dimension"

    Send a vector with 100 numbers to a 1536-dimension collection. Record the error message. Then send
    a point whose id is `"42"` and another whose id is `42`, and check how many points exist.

!!! example "Exercise 38.4: Compare dense and hybrid"

    Build a small hybrid collection with a dense and a sparse vector. Query the phrase `SKU-4412` with
    dense search, sparse search and RRF. Explain why one method wins for an exact code and the other
    wins for a natural-language question.

## Summary

- A collection fixes the vector size and distance metric for every point inside it.
- A point has an id, one or more vectors and a JSON payload.
- Use `Cosine` for text embeddings unless the model documentation says otherwise.
- Upsert is idempotent: the same id overwrites the point.
- Query with `/points/query` and read `result.points`, not a bare array.
- Payload filters apply inside the search, and an index keeps them fast.
- A score threshold separates "closest" from "close enough".
- Scroll walks the collection; query needs a vector.
- Hybrid search runs dense and sparse prefetch, then fuses with RRF.
- Quantization cuts memory; HNSW settings trade recall for speed.
- A tenant filter must be impossible to forget, or it becomes a data leak.
- Keep the source text and the ingestion script, not only a snapshot.

## Related chapters

- Previous: [AI Integration](ai-integration.md)
- Next: [AI Backends](ai-backends.md)
- Containers and Compose: [Docker](../infrastructure/docker.md)
- Configuration and secrets: [Configuration](../infrastructure/configuration.md)
- Testing a repository: [Jest Testing](../testing/jest-nestjs.md)
