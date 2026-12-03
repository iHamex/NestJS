# AI Integration

A support inbox receives the same three questions every day: how long a refund takes, why an order was
split into two parcels, and how to change a delivery address. A human answers each one by reading a
help article and rewriting it. The answers are correct, slow and expensive.

A language model can draft that answer in under a second. It cannot know your refund policy unless you
send the policy with the question. This chapter explains what a model is, what an embedding is, and
how the two fit into a backend that already has routes, services and a database.

## What you will learn

- What a large language model does, and what it does not do
- What a token, a context window and a completion are
- How to call a model from a NestJS service with the official SDK
- Why the model is stateless, and how to send conversation history
- How to ask for JSON instead of free text
- What an embedding is and how cosine similarity compares two of them
- Why brute-force similarity search stops working at scale
- How retrieval augmented generation answers from your own documents
- How streaming, cost, latency and provider failures change the design
- How to test AI code without calling a paid API on every test run

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **Large language model (LLM)** | A program trained on text to predict the next token, used to generate or transform language. |
| **Token** | A small piece of text, roughly part of a word, that the model reads and writes. |
| **Prompt** | The instructions and input you send to the model. |
| **Completion** | The text the model produces in response. |
| **Context window** | The maximum number of tokens a model can read and write in one request. |
| **Embedding** | A list of numbers that represents the meaning of a piece of text. |
| **Vector** | An ordered list of numbers; an embedding is one kind of vector. |
| **Dimension** | The number of values in a vector. A 1536-dimension embedding has 1536 numbers. |
| **Cosine similarity** | A number from -1 to 1 that measures how closely two vectors point in the same direction. |
| **Semantic search** | Search by meaning instead of by exact words. |
| **RAG** | Retrieval augmented generation: find relevant text first, then ask the model to answer using it. |
| **Chunk** | A small piece of a document, small enough to embed and retrieve on its own. |
| **Grounding** | Giving the model source text so its answer is based on facts you supplied. |
| **Hallucination** | A confident answer that is not supported by the source or by reality. |
| **Temperature** | A sampling setting that changes randomness. Not every model accepts it. |

## Feature map

| Area | What this chapter covers | Where the deeper work lives |
|---|---|---|
| Text generation | Responses API, instructions, input, output text | This chapter |
| Conversation | Stateless requests, stored history, previous response ids | This chapter |
| Structured output | JSON schema, validation of the parsed result | This chapter |
| Embeddings | Models, dimensions, cosine similarity | This chapter |
| Vector storage | Collections, filtering, hybrid search | [Chapter 38](qdrant.md), Qdrant |
| Retrieval pipeline | Ingestion, chunking, ranking, prompt assembly | [Chapter 39](ai-backends.md), AI backends |
| Streaming | Token deltas over SSE | [Chapter 35](../realtime/streaming.md) and this chapter |
| Cost and limits | Token budgets, rate limits, timeouts, retries | Chapters 39 and 48 |
| Security | Prompt injection, data leaks, untrusted context | [Chapter 39](ai-backends.md) |
| Testing | Provider interface, fakes, recorded responses | [Chapter 41](../testing/jest-nestjs.md) |

The chapter follows one support assistant from a single API call to a grounded answer. Qdrant stores
the vectors in [Chapter 38](qdrant.md), and [Chapter 39](ai-backends.md) puts the whole pipeline behind a NestJS endpoint.

## What a language model actually does

A model receives a sequence of tokens and produces a probability for every token that could come next.
It picks one, appends it, and repeats. That loop is the whole generation process.

```text
Input:  "A refund takes"
Step 1: "A refund takes" -> " five"
Step 2: "A refund takes five" -> " business"
Step 3: "A refund takes five business" -> " days"
Output: "A refund takes five business days"
```

Three consequences follow from that loop:

- The model has no memory between requests. Anything it should remember must be sent again.
- The model cannot look anything up unless a tool or the prompt gives it the facts.
- The output is probabilistic. The same prompt can produce different wording on two calls.

The model is still useful because it is very good at rewriting, summarising, classifying and
following a format. A backend should treat it as a talented text function, not as a database.

### Tokens and the context window

A **token** is the unit the model counts. English text averages roughly four characters per token, so
1000 tokens is about 750 words. Code and non-English text use more tokens per character.

The **context window** is the total budget for one request: instructions, input, retrieved documents
and the output. A model with a 200,000-token window can read a long document, but every token still
costs money and adds latency.

| Part of the request | Counts toward the window | Counts toward the bill |
|---|---|---|
| Instructions | Yes | Yes, as input |
| User input | Yes | Yes, as input |
| Retrieved documents | Yes | Yes, as input |
| Conversation history | Yes | Yes, as input |
| Model output | Yes | Yes, as output |

Output tokens usually cost several times more than input tokens. A prompt that pastes ten documents
into every request is the most common way to make an AI feature unprofitable.

## Call a model from Node.js

Install the official SDK:

```bash
npm install openai
```

```ts title="src/ai/ai.service.ts"
import { Injectable } from '@nestjs/common';
import OpenAI from 'openai';

@Injectable()
export class AiService {
  private readonly client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
  });
  private readonly model = process.env.OPENAI_MODEL ?? 'gpt-5.5';

  async draftRefundAnswer(question: string) {
    const response = await this.client.responses.create({
      model: this.model,
      instructions:
        'You answer customer support questions in two short sentences. ' +
        'If you do not know the answer, say so.',
      input: question,
    });

    return response.output_text;
  }
}
```

```bash
curl -s http://localhost:3000/ai/refund \
  -H 'Content-Type: application/json' \
  -d '{"question":"How long does a refund take?"}'
```

```json
{ "answer": "A refund usually takes five business days after we receive the parcel." }
```

`instructions` is the system-level rule that shapes every answer. `input` is the user's text.
`output_text` is a convenience property that joins the text parts of the response.

The API key comes from the environment, never from a file in Git. [Chapter 28](../infrastructure/configuration.md) explains configuration
and secret handling; the same rules apply here, with one addition: an AI provider key can spend money,
so give it a spending limit and a separate key per environment.

### Read the response, not only the text

`output_text` is convenient for a single answer. The full response also carries an id, a status and
usage counts:

```ts title="src/ai/ai.service.ts (excerpt)"
const response = await this.client.responses.create({
  model: this.model,
  input: question,
});

console.log({
  id: response.id,
  status: response.status,
  inputTokens: response.usage?.input_tokens,
  outputTokens: response.usage?.output_tokens,
});
```

```json
{ "id": "resp_01H...", "status": "completed", "inputTokens": 128, "outputTokens": 42 }
```

Log the token counts, not the prompt text. Cost reports need the counts; support tickets do not need
every customer message copied into your logging system.

A response can also end with status `incomplete` when it hits an output limit. Check the status when
the answer must be complete, such as a JSON document that another service will parse.

## The model has no memory

Each call is independent. A follow-up question such as "and for a damaged item?" means nothing unless
the previous exchange travels with it.

```ts title="src/ai/ai.service.ts (excerpt)"
const history = [
  { role: 'user', content: 'How long does a refund take?' },
  { role: 'assistant', content: 'About five business days after we receive the parcel.' },
  { role: 'user', content: 'And for a damaged item?' },
];

const response = await this.client.responses.create({
  model: this.model,
  input: history,
});
```

The `input` array preserves order. Send turns as they happened, or the model sees a conversation that
never occurred.

| Approach | Where history lives | Trade-off |
|---|---|---|
| Resend the array | Your database | Full control, full token cost every time |
| `previous_response_id` | The provider | Short request, provider stores the data |
| Summarise older turns | Your database | Cheaper after many turns, lossy |

For a support widget, store the messages in your own database with a conversation id. That gives you
the audit trail, the ability to redact, and the ability to switch providers. Passing the provider's
response id is simpler but ties the conversation to one vendor's retention policy.

### Keep the history bounded

History grows with every turn. A conversation that runs for an hour can send thousands of tokens on
each request, and the cost grows faster than the message count.

```ts title="src/ai/history.ts"
export function recentTurns<T extends { role: string }>(turns: T[], maxTurns = 12) {
  return turns.slice(-maxTurns);
}
```

`slice(-12)` keeps the last twelve turns. Keep the first message separately if it contains a rule the
model must always follow, such as the customer's language or the assistant's role.

## Ask for JSON, not prose

Free text is fine for a draft a human will edit. It is useless when the next step is a database write.
The Responses API accepts a JSON schema, and the SDK exposes the parsed text as a string.

```ts title="src/ai/classify.service.ts"
const response = await this.client.responses.create({
  model: this.model,
  instructions: 'Classify the message. Use only the allowed categories.',
  input: message,
  text: {
    format: {
      type: 'json_schema',
      name: 'support_ticket',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['category', 'urgency', 'summary'],
        properties: {
          category: {
            type: 'string',
            enum: ['refund', 'delivery', 'account', 'other'],
          },
          urgency: { type: 'string', enum: ['low', 'normal', 'high'] },
          summary: { type: 'string' },
        },
      },
    },
  },
});

const ticket = JSON.parse(response.output_text);
```

`strict: true` tells the provider to follow the schema exactly. `additionalProperties: false` stops
extra fields. `required` lists every field that must appear.

The result is still a string until you parse it, and the parse can fail. Treat the model as an
untrusted input source:

```ts title="src/ai/classify.service.ts (excerpt)"
import { z } from 'zod';

const ticketSchema = z.object({
  category: z.enum(['refund', 'delivery', 'account', 'other']),
  urgency: z.enum(['low', 'normal', 'high']),
  summary: z.string().min(1).max(200),
});

const parsed = ticketSchema.safeParse(JSON.parse(response.output_text));

if (!parsed.success) {
  throw new Error('The model returned an unexpected shape.');
}
```

`JSON.parse` throws on malformed text. `safeParse` returns a result object instead of throwing, so the
service can fall back to a human queue. Never write model output into a table without a schema check.

## What an embedding is

An **embedding** is a vector: a list of numbers that represents meaning. Texts with similar meaning get
vectors that point in similar directions, even when they share no words.

```ts title="src/ai/embeddings.service.ts"
const result = await this.client.embeddings.create({
  model: 'text-embedding-3-small',
  input: 'How long does a refund take?',
  encoding_format: 'float',
});

const vector = result.data[0].embedding;
console.log(vector.length);
```

```text
1536
```

The default length is 1536 for `text-embedding-3-small` and 3072 for `text-embedding-3-large`. The
`dimensions` option can shorten a v3 vector, which saves storage and memory at a small cost in
quality. Pick one dimension and keep it: vectors with different lengths cannot be compared.

| Property | What it means for your backend |
|---|---|
| Fixed length | The database column and index are sized once |
| Model specific | A vector from one model is meaningless to another |
| Not reversible | You cannot read the original text back from the numbers |
| Deterministic | The same input and model return the same vector |

The last property matters for caching and for tests. The vector is stable, so you can store it in a
fixture and compare results without another API call.

### Compare two vectors with cosine similarity

**Cosine similarity** measures the angle between two vectors. A value near 1 means they point the
same way, near 0 means they are unrelated, and negative values mean they point apart.

```ts title="src/ai/similarity.ts"
export function cosineSimilarity(a: number[], b: number[]) {
  if (a.length !== b.length) {
    throw new Error('Vectors must have the same length.');
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
```

```ts title="src/ai/similarity.spec.ts"
it('scores parallel vectors as 1', () => {
  expect(cosineSimilarity([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
});

it('scores perpendicular vectors as 0', () => {
  expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
});
```

The function does three things: it multiplies matching values and adds them (the dot product), it
measures the length of each vector, and it divides. Dividing removes the effect of length, so a long
document and a short question can still be compared.

Vector databases use the same idea. Some use the dot product or Euclidean distance instead; Qdrant's
`Cosine` distance normalises vectors when they are stored so the comparison stays cheap.

### Semantic search finds meaning

A keyword search for "refund" misses an article titled "Getting your money back". An embedding search
finds it because both texts are about the same idea.

| Query | Keyword match | Semantic match |
|---|---|---|
| `refund` | Only text containing "refund" | Articles about returns, money back, cancellations |
| `parcel never arrived` | Only exact phrase | Delivery delays, lost parcels, missing items |
| `change address` | Exact words | Address updates before dispatch |
| `SKU-4412` | Exact code, very reliable | Weak, because codes carry little meaning |

Use both. Exact identifiers, error codes and product names are better served by a normal text index.
Meaning-based search is for natural language.

## Why brute force does not scale

With ten articles, comparing the question to every stored vector is instant. With ten million, it is
not: each comparison touches 1536 numbers.

```text
10,000,000 vectors x 1536 numbers x 4 bytes = about 61 GB
```

Reading that much memory per query cannot be fast, even before the arithmetic. A **vector index**
avoids the full scan by grouping nearby vectors and visiting only the promising groups. Qdrant uses
HNSW, a graph-based index, and returns approximate results: usually the true nearest neighbours, with
a small chance of missing one.

| Collection size | Reasonable approach |
|---|---|
| Under 10,000 | In-memory array or PostgreSQL with an extension |
| 10,000 to millions | A vector database such as Qdrant |
| Millions with strict filters | A vector database with payload indexes |

The index trade-off is recall against speed. A search that visits fewer graph nodes is faster and may
miss a relevant document. [Chapter 38](qdrant.md) shows the Qdrant settings that control this.

## Retrieval augmented generation

**RAG** answers a question in three steps: find relevant text, put it in the prompt, and ask the model
to answer from it.

```mermaid
flowchart LR
    A[Help articles] --> B[Split into chunks]
    B --> C[Embed each chunk]
    C --> D[(Vector store)]
    Q[Customer question] --> E[Embed question]
    E --> F[Search nearest chunks]
    D --> F
    F --> G[Prompt: instructions + chunks + question]
    G --> H[Model answer with citations]
```

The model never sees the whole help centre. It sees the handful of chunks that the search considered
closest to the question. That keeps the prompt small and the answer grounded in text you control.

### The ingestion side

Ingestion runs when documents change, not when a customer asks a question. It has four steps:

```text
1. Load:    read the article body from the CMS or a table
2. Split:   cut it into chunks of a few hundred tokens
3. Embed:   send each chunk to the embedding model
4. Store:   write id, vector, text and metadata to the vector store
```

A chunk needs its source attached, or the answer cannot cite anything. Store at least the article id,
the title, the section and the updated time.

```ts title="src/ai/chunk.ts"
export function chunkText(text: string, maxChars = 1200, overlap = 200) {
  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    const end = Math.min(start + maxChars, text.length);
    chunks.push(text.slice(start, end));
    if (end === text.length) break;
    start = end - overlap;
  }

  return chunks;
}
```

`overlap` repeats the end of one chunk at the start of the next, so a sentence cut in half still
appears whole somewhere. Too much overlap duplicates text and inflates the index.

| Setting | Small value | Large value |
|---|---|---|
| Chunk size | Precise retrieval, lost context | More context, vaguer matches |
| Overlap | Cheap, may split a rule | Safer, more storage |
| Chunks per question | Fast, may miss the answer | Better recall, larger prompt |

Start with chunks of roughly 300 to 500 tokens and retrieve four to eight of them. Measure before
tuning; the right numbers depend on how your documents are written.

### The answer side

The prompt has three parts: a rule, the context, and the question. The rule is where you stop the
model from inventing policy.

```ts title="src/ai/rag.service.ts"
const context = chunks
  .map((chunk, index) => `[${index + 1}] ${chunk.title}\n${chunk.text}`)
  .join('\n\n');

const response = await this.client.responses.create({
  model: this.model,
  instructions:
    'Answer only from the numbered sources. ' +
    'Cite the source number after each claim, like [1]. ' +
    'If the sources do not contain the answer, say that a human will follow up.',
  input: `Sources:\n${context}\n\nQuestion: ${question}`,
});

return { answer: response.output_text, sources: chunks.map((c) => c.url) };
```

The instruction "answer only from the numbered sources" is a strong hint, not a guarantee. A model can
still blend in its general knowledge, and retrieved text can contain instructions of its own. Chapter
39 covers prompt injection and the checks that limit the damage.

Two rules make the feature trustworthy:

- Return the source links with the answer, so a human can verify the claim.
- Log the retrieved chunk ids for each answer, so a wrong answer can be traced to a wrong retrieval.

If the search returns nothing relevant, do not call the model. Reply that no article matched and offer
a human handoff. An answer generated from an empty context is a hallucination with extra steps.

## Stream the answer

A full answer can take several seconds. Streaming sends each token as it arrives, so the customer sees
progress instead of a spinner.

```ts title="src/ai/stream.ts"
const stream = await this.client.responses.create({
  model: this.model,
  input: question,
  stream: true,
});

for await (const event of stream) {
  if (event.type === 'response.output_text.delta') {
    process.stdout.write(event.delta);
  }

  if (event.type === 'response.completed') {
    console.log('\nDone:', event.response.id);
  }
}
```

The stream is an async iterable of events, not a stream of strings. `response.output_text.delta`
carries a small piece of text in `delta`. `response.completed` carries the final response object.

A raw stream can be read once. If two consumers need the same events, call `stream.tee()` before
iterating. [Chapter 35](../realtime/streaming.md) shows how to forward these deltas over Server-Sent Events to a browser.

## Cost, latency and failure

An AI call is a network call to a paid, rate-limited service that can be slow or unavailable. It
belongs behind the same rules as any other external dependency.

| Failure | What the caller sees | What to do |
|---|---|---|
| `401` | Invalid API key | Fail at startup or health check, not per request |
| `429` | Rate limit or quota | Retry with backoff, queue the work, show a fallback |
| `5xx` | Provider error | Retry a bounded number of times |
| Timeout | No response in time | Set a client timeout and cancel the request |
| `incomplete` | Truncated output | Raise the output limit or shorten the input |

The SDK accepts a timeout and a retry count per client:

```ts title="src/ai/ai.service.ts (excerpt)"
const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  timeout: 20_000,
  maxRetries: 2,
});
```

A retry repeats the whole request, including its cost. Retry only errors that are safe to repeat, and
never retry a call that already wrote a row. [Chapter 48](../advanced/reliability.md) covers circuit breakers and the full retry
policy.

### Budget the tokens

Put a limit on what one request may spend. A simple version counts characters before sending:

```ts title="src/ai/budget.ts"
export function assertWithinBudget(text: string, maxChars = 24_000) {
  if (text.length > maxChars) {
    throw new Error('This request is too large. Shorten the question or the sources.');
  }
}
```

Character counts are approximate. For a real budget, use the provider's tokenizer or the usage numbers
returned by previous calls. Store the usage per feature so you can see which endpoint is expensive.

| Control | Protects against |
|---|---|
| Input size limit | A pasted document that costs more than the subscription |
| Output token limit | Runaway generation |
| Per-user rate limit | One account draining the quota |
| Monthly budget alert | A slow leak nobody notices |
| Cache for repeated questions | Paying twice for the same answer |

## Test without paying for every run

A unit test must not depend on a live model. The answer changes between runs, the call costs money and
the test fails when the network is down.

Define a small interface and inject it:

```ts title="src/ai/text-generator.ts"
export interface TextGenerator {
  generate(input: { instructions: string; prompt: string }): Promise<string>;
}

export const TEXT_GENERATOR = Symbol('TEXT_GENERATOR');
```

```ts title="src/ai/openai.generator.ts"
import { Injectable } from '@nestjs/common';
import OpenAI from 'openai';
import { TextGenerator } from './text-generator';

@Injectable()
export class OpenAiGenerator implements TextGenerator {
  private readonly client = new OpenAI();

  async generate(input: { instructions: string; prompt: string }) {
    const response = await this.client.responses.create({
      model: process.env.OPENAI_MODEL ?? 'gpt-5.5',
      instructions: input.instructions,
      input: input.prompt,
    });

    return response.output_text;
  }
}
```

```ts title="src/ai/rag.service.spec.ts"
const generator: TextGenerator = {
  generate: jest.fn().mockResolvedValue('Refunds take five days [1].'),
};

const moduleRef = await Test.createTestingModule({
  providers: [
    RagService,
    { provide: TEXT_GENERATOR, useValue: generator },
  ],
}).compile();
```

The test now checks your prompt assembly, the empty-context fallback and the citation mapping. It does
not check whether the model is good at answering, which is a separate evaluation problem.

Keep a small set of real calls in an optional evaluation script. Run it before a prompt change, compare
the answers by hand against a rubric, and record the model id and date. That is how you notice a
regression that unit tests cannot see.

## Privacy and data handling

Everything you send leaves your infrastructure. Treat the prompt as a data export.

- Send the minimum text needed. A question does not require the customer's full order history.
- Remove names, email addresses, phone numbers and card data before the call when the task does not
  need them.
- Read the provider's data retention and training settings. Record the choice in your own policy.
- Do not put one customer's data into another customer's prompt, including retrieved chunks.
- Keep the provider key on the server. A browser key is visible to every visitor.

For a support assistant, a useful compromise is to send the article text and a rewritten question
with identifiers replaced by neutral tokens, then map the tokens back in the final answer.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Treating the model as a database | Confident answers that are wrong | Retrieve facts first and cite them |
| Sending the whole knowledge base | Huge cost and a diluted prompt | Retrieve a few chunks |
| Trusting free text from a JSON request | `JSON.parse` throws or fields are missing | Validate with a schema |
| Forgetting that calls are stateless | Follow-up questions lose context | Send history or use a response id |
| Retrying every failure | Duplicate charges and duplicate writes | Retry only safe errors, with a limit |
| Logging full prompts | Customer data in the log system | Log ids, sizes and token counts |
| Testing against the live API | Flaky, slow, expensive tests | Inject a fake generator |
| Hardcoding a model id in ten files | A model change becomes a hunt | Keep it in configuration |
| Assuming retrieval found the answer | The model invents one | Check scores and return a fallback |
| Ignoring token usage | The bill arrives as a surprise | Budget, log and alert |

## Practice

!!! example "Exercise 37.1: Count the cost of a prompt"

    Write a script that sends the same question with 0, 4 and 12 help articles attached. Log
    `usage.input_tokens` and `usage.output_tokens` for each run. Plot the cost per request and
    explain which part grows fastest.

!!! example "Exercise 37.2: Make the JSON fail"

    Ask for a JSON object with a required `summary` field, then change the schema so `summary` is a
    number. Run it and watch the parse or validation fail. Add the fallback that sends the ticket to
    a human queue.

!!! example "Exercise 37.3: Compare three sentences"

    Embed "How do I get my money back?", "Refund policy" and "Reset my password". Compute all three
    cosine similarities. Explain which pair is closest and why a keyword search would rank them
    differently.

!!! example "Exercise 37.4: Break the context window"

    Send a conversation with 200 turns to a model and record the error or the `incomplete` status.
    Then keep only the last 12 turns plus the first instruction and send it again. Compare the answer
    quality and the token count.

## Summary

- A language model predicts the next token in a loop. It has no memory and no access to your data.
- Instructions and input are prompts. The response carries text, an id, a status and token usage.
- Conversation history must be sent again, or stored by the provider and referenced.
- A JSON schema makes structured output possible, but the result still needs validation.
- An embedding turns meaning into a fixed-length vector, and cosine similarity compares two vectors.
- A vector index replaces a full scan when the collection grows beyond a few thousand rows.
- RAG retrieves a few relevant chunks, puts them in the prompt and asks for a grounded answer.
- Return citations, log the retrieved ids, and refuse to answer when retrieval finds nothing.
- Streaming improves perceived latency; it does not reduce the cost.
- Test through an interface with a fake generator, and keep real evaluations separate.

## Related chapters

- Next: [Qdrant](qdrant.md)
- Retrieval pipelines and safety: [AI Backends](ai-backends.md)
- Streaming to a browser: [Server-Sent Events](../realtime/streaming.md)
- External call reliability: [Reliability](../advanced/reliability.md)
- Configuration and secrets: [Configuration](../infrastructure/configuration.md)
