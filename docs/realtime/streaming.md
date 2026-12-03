# Server-Sent Events

Most push features only need one direction: the server sends, the client listens. **Server-Sent Events** do exactly that over plain HTTP.

An SSE response never ends. It stays open and sends small text blocks called events. The browser's
`EventSource` reconnects on its own, remembers the last event ID and resumes. This chapter builds a
live order feed, then streams an AI answer word by word.

## What you will learn

- When SSE is a better fit than a WebSocket or polling
- How `@Sse()` returns an `Observable<MessageEvent>`
- What the `data`, `id`, `type`, `retry` and `comment` fields become on the wire
- How to push events from a service with a `Subject`
- How a client resumes after a reconnect with `Last-Event-ID`
- Why a proxy can make a stream look broken
- How Nest handles a slow client
- How to release resources when the client disconnects
- How to authenticate a stream when `EventSource` cannot send headers
- How to test a stream without a browser

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **SSE** | A one-way stream of text events over one long HTTP response. |
| **Event** | One block in the stream, with optional `id`, `event` and `data` lines. |
| **`EventSource`** | The browser API that reads an SSE stream and reconnects automatically. |
| **Heartbeat** | A comment line sent on a timer to keep the connection open. |
| **Backpressure** | What happens when the producer is faster than the client can read. |
| **`Observable`** | The RxJS stream type that `@Sse()` returns. |
| **`Subject`** | An `Observable` you can push values into from other code. |
| **`Last-Event-ID`** | The header a reconnecting client sends with the last ID it saw. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Fit | SSE, WebSocket, polling and long polling |
| Route | `@Sse()`, `Observable<MessageEvent>`, headers and status |
| Events | `data`, `id`, `type`, `retry`, `comment` |
| Sources | `interval`, `Subject`, database cursors, upstream HTTP |
| Resume | Event IDs and the `Last-Event-ID` header |
| Operations | Heartbeats, proxy buffering, slow clients |
| Cleanup | `finalize()`, `@SseSignal()` and `AbortSignal` |
| Security | Cookies, tokens and per-user filtering |
| Testing | `curl -N` and an automated stream test |

## When SSE fits

| Need | Best tool | Why |
|---|---|---|
| Server pushes updates, client only listens | SSE | Plain HTTP, automatic reconnect |
| Both sides send often | WebSocket | One connection, two directions |
| Occasional update, simple client | Polling | No long connection to maintain |
| Binary or high-frequency data | WebSocket | Text-only protocol overhead |

SSE sends text. Each event is UTF-8 and the format is line based, so binary data needs base64, which
adds a third to its size. For a progress bar, a notification or a token stream it is the simplest tool
that works.

## Watch a stream with curl

`curl` shows the raw protocol, which is the fastest way to debug it:

```bash
curl -N http://localhost:3000/orders/stream
```

```text
id: 1
data: {"orderId":17,"status":"paid"}

id: 2
event: shipped
data: {"orderId":17,"status":"shipped"}

: keep-alive
```

- `-N` turns off curl's output buffering. Without it, events appear in bursts.
- A blank line ends one event.
- `data:` holds the payload. Nest serializes an object to JSON.
- `event:` is the event type, which the client subscribes to by name.
- `:` at the start of a line is a comment. `EventSource` ignores it, so it works as a heartbeat.
- `id:` is the resume point.

Press `Ctrl+C` to close the stream. That is the same as a browser tab closing, and Nest unsubscribes
from the handler's `Observable`.

## The smallest SSE route

```ts title="src/orders/orders.controller.ts"
import { Controller, MessageEvent, Sse } from '@nestjs/common';
import { interval, map, Observable } from 'rxjs';

@Controller('orders')
export class OrdersController {
  @Sse('stream')
  stream(): Observable<MessageEvent> {
    return interval(1000).pipe(
      map((n) => ({
        data: { tick: n, at: new Date().toISOString() },
      })),
    );
  }
}
```

```bash
curl -N http://localhost:3000/orders/stream
```

```text
data: {"tick":0,"at":"2026-12-01T09:00:00.000Z"}

data: {"tick":1,"at":"2026-12-01T09:00:01.000Z"}
```

`@Sse()` sends the `Content-Type: text/event-stream` header and keeps the response open. The handler
must return an `Observable`, or a `Promise` that resolves to one. A plain object is a type error, not
an empty stream.

`@Sse()` and `MessageEvent` come from `@nestjs/common`. `Observable`, `interval` and `map` come from
`rxjs`.

## The fields of one event

```ts
export interface MessageEvent {
  data?: string | object;
  id?: string;
  type?: string;
  retry?: number;
  comment?: string;
}
```

| Field | Becomes | Use for |
|---|---|---|
| `data` | One `data:` line | The payload; objects are JSON |
| `id` | `id:` line | The resume point after a reconnect |
| `type` | `event:` line | A named event the client subscribes to |
| `retry` | `retry:` line | Reconnect delay in milliseconds |
| `comment` | `:` line | A heartbeat the client ignores |

If you omit `id`, Nest assigns an incrementing number. That is convenient, but it is not a resume point
unless the client can ask for what it missed.

```ts title="src/orders/orders.controller.ts (excerpt)"
return this.events.forOrder(17).pipe(
  map((event) => ({
    id: String(event.sequence),
    type: event.kind,
    data: event.payload,
  })),
);
```

## Push events from a service

An `interval` is a demo. Real events come from application code, so the controller subscribes to a
`Subject` that the service pushes into.

```ts title="src/orders/order-events.service.ts"
import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

export type OrderEvent = {
  sequence: number;
  kind: 'paid' | 'shipped';
  orderId: number;
};

@Injectable()
export class OrderEventsService {
  private readonly events = new Subject<OrderEvent>();

  readonly stream = this.events.asObservable();

  publish(event: Omit<OrderEvent, 'sequence'>) {
    this.events.next({ ...event, sequence: ++this.sequence });
  }

  private sequence = 0;
}
```

```ts title="src/orders/orders.controller.ts (excerpt)"
@Sse('stream')
stream(): Observable<MessageEvent> {
  return this.events.stream.pipe(
    map((event) => ({
      id: String(event.sequence),
      type: event.kind,
      data: { orderId: event.orderId },
    })),
  );
}
```

`asObservable()` hides `next()`, so only the service can publish. Push into it from the place that
changes the order:

```ts title="src/orders/orders.service.ts (excerpt)"
await this.orders.markPaid(id);
this.events.publish({ kind: 'paid', orderId: id });
```

A `Subject` is in memory and per instance. With three API instances, a client connected to instance A
never sees an event published on B. Use Redis pub/sub on the same channel for every instance to
subscribe to, as [Chapter 30](../infrastructure/redis-caching.md) describes.

## One stream per client

A single shared stream sends every event to every client. That is a data leak as soon as events are
private.

```ts title="src/orders/orders.controller.ts (excerpt)"
@Sse('stream')
stream(@CurrentUser() user: User): Observable<MessageEvent> {
  return this.events.stream.pipe(
    filter((event) => event.customerId === user.customerId),
    map((event) => ({ data: event })),
  );
}
```

Filter on the server, before anything is written. Filtering in the browser means the private event
was already delivered.

[Chapter 26](../security/authorization.md) applies here: a signed-in user may still not be allowed to watch another customer's orders.

## Resume after a reconnect

`EventSource` reconnects by itself. It sends the last ID it received in the `Last-Event-ID` header, and
the server can send what the client missed.

```ts title="src/orders/orders.controller.ts (excerpt)"
@Sse('stream')
stream(@Headers('last-event-id') lastId?: string): Observable<MessageEvent> {
  const from = Number(lastId ?? 0);

  return this.events.fromSequence(from + 1).pipe(
    map((event) => ({ id: String(event.sequence), data: event.payload })),
  );
}
```

`fromSequence()` must be able to read events from a durable store, not from a `Subject`. A reconnect
that asks for sequence 41 needs history, so store events with their sequence number.

Two rules keep resume honest:

- IDs must increase. A random UUID cannot be compared.
- The replay must be bounded. A client that was away for a day should not receive a day of events in
  one burst; cap the replay and send a `reset` event when the gap is too large.

## Keep the connection alive

Proxies and load balancers close a connection that looks idle. Send a comment line on a timer:

```ts title="src/orders/orders.controller.ts (excerpt)"
return merge(
  this.events.stream.pipe(map((event) => ({ id: String(event.sequence), data: event }))),
  interval(15_000).pipe(map(() => ({ comment: 'keep-alive' }))),
);
```

`merge` interleaves the two streams, so the heartbeat continues while no order changes.

The second common cause of a "broken" stream is buffering. Nginx buffers a proxied response by
default, so events arrive in one lump when the response closes, which for SSE is never:

```nginx title="nginx.conf (excerpt)"
location /orders/stream {
  proxy_pass http://api:3000;
  proxy_http_version 1.1;
  proxy_set_header Connection '';
  proxy_buffering off;
  proxy_read_timeout 1h;
  add_header X-Accel-Buffering no;
}
```

`X-Accel-Buffering: no` tells Nginx not to buffer this response even if the global setting buffers.
`proxy_read_timeout` must be longer than the heartbeat interval, or the proxy closes the stream between
beats.

## Slow clients

An `Observable` cannot be paused. If the client stops reading, events accumulate in memory on the
server.

Nest watches this. Once more than 4 million characters of event data are waiting for one client, it
logs a warning and drops the connection as if the client had disconnected. The `EventSource` then
reconnects with its last ID.

Raise the limit only when the route streams bulk data faster than a client can read:

```ts title="src/logs/logs.controller.ts (excerpt)"
@Sse('logs', { maxPendingDataLength: 64 * 1024 * 1024 })
logs(): Observable<MessageEvent> {
  return this.logs.stream();
}
```

`0` or `Infinity` removes the limit. Both are a memory risk on a public route.

For high-volume data, prefer fewer and smaller events over a larger buffer, and let the client ask for
the next page when it is ready.

## Release resources on disconnect

`finalize()` runs when the stream completes, errors or is unsubscribed, which includes the client
closing the tab:

```ts title="src/logs/logs.controller.ts (excerpt)"
@Sse('logs')
logs(): Observable<MessageEvent> {
  const cursor = this.db.openCursor();

  return new Observable<MessageEvent>((subscriber) => {
    cursor.on('row', (row) => subscriber.next({ data: row }));
    cursor.on('error', (error) => subscriber.error(error));

    return () => cursor.close();
  }).pipe(finalize(() => this.logger.log('stream closed')));
}
```

The function returned inside `new Observable` is the teardown. It runs on unsubscribe, so the cursor is
closed even when the client disappears without a goodbye.

An async handler that builds the stream can leak when the client leaves during setup:

```ts title="src/ai/ai.controller.ts (excerpt)"
@Sse('answer')
async answer(
  @SseSignal() signal: AbortSignal,
): Promise<Observable<MessageEvent>> {
  const session = await this.ai.openSession();

  if (signal.aborted) {
    await session.close();
    return EMPTY;
  }

  return new Observable<MessageEvent>((subscriber) => {
    const stream = session.start();
    stream.on('token', (token) => subscriber.next({ data: token }));
    return () => {
      stream.stop();
      void session.close();
    };
  });
}
```

`@SseSignal()` gives the request's `AbortSignal`. It aborts when the client disconnects, the stream
completes or it errors. During setup, before the `Observable` is returned, an aborted signal means the
client is already gone.

Use the signal for outbound work too, so an upstream request is cancelled with the client:

```ts title="src/ai/ai.controller.ts (excerpt)"
const upstream = await fetch(UPSTREAM_URL, { signal });
```

`@SseSignal()` is only filled on `@Sse()` routes. On any other handler it is `undefined`.

## Stream an AI answer

The same shape covers a model that returns tokens over HTTP:

```ts title="src/ai/ai.controller.ts (excerpt)"
@Sse('answer')
answer(
  @Body() body: AskDto,
  @SseSignal() signal: AbortSignal,
): Observable<MessageEvent> {
  return new Observable<MessageEvent>((subscriber) => {
    const controller = new AbortController();

    void (async () => {
      try {
        const response = await fetch(`${this.baseUrl}/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt: body.prompt, stream: true }),
          signal: controller.signal,
        });

        for await (const chunk of response.body as never as AsyncIterable<Uint8Array>) {
          subscriber.next({ data: new TextDecoder().decode(chunk) });
        }
        subscriber.complete();
      } catch (error) {
        subscriber.error(error);
      }
    })();

    const onAbort = () => controller.abort();
    signal.addEventListener('abort', onAbort, { once: true });

    return () => {
      signal.removeEventListener('abort', onAbort);
      controller.abort();
    };
  });
}
```

Each chunk becomes one `data:` line. The browser appends them, and the answer appears as it is
generated.

The teardown aborts the upstream request. Without it, a closed tab leaves the model generating tokens
that nobody reads, and you pay for them.

## The client side

`EventSource` is the standard client:

```js title="public/orders.js"
const source = new EventSource('/orders/stream', { withCredentials: true });

source.onmessage = (event) => {
  console.log(JSON.parse(event.data));
};

source.addEventListener('shipped', (event) => {
  console.log('shipped', JSON.parse(event.data));
});

source.onerror = () => {
  console.log('reconnecting', source.readyState);
};
```

`withCredentials: true` sends cookies, which is how most SSE endpoints authenticate. `onmessage`
receives events without a `type`; named events need `addEventListener`.

`EventSource` cannot set an `Authorization` header. If the API uses bearer tokens, use a cookie, or
fetch the stream and parse it yourself:

```js title="public/orders-fetch.js"
const response = await fetch('/orders/stream', {
  headers: { authorization: `Bearer ${token}` },
});

const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
for (;;) {
  const { value, done } = await reader.read();
  if (done) break;
  console.log(value);
}
```

A fetch stream does not reconnect. You gain header control and lose the automatic resume, so only take
this route when a cookie is not possible.

Do not put a long-lived token in the query string. It lands in access logs, browser history and
referrer headers. If a query token is unavoidable, make it short-lived and single-use.

## Test a stream

A stream test must read a few events and then stop. Reading until the end waits forever.

```ts title="test/orders-stream.e2e-spec.ts (excerpt)"
const app = await NestFactory.create(AppModule);
await app.listen(0);
const url = await app.getUrl();

const controller = new AbortController();
const response = await fetch(`${url}/orders/stream`, {
  headers: { 'last-event-id': '0' },
  signal: controller.signal,
});

const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
const { value } = await reader.read();

expect(value).toContain('data:');
controller.abort();
await app.close();
```

Also test the parts that fail quietly:

- A request without a session is rejected before the stream starts.
- A client asking for `last-event-id` receives the events after that ID.
- Disconnecting releases the resource, which you can assert with a spy on the teardown.
- The response carries `text/event-stream` and does not carry a `Content-Length`.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Returning a plain object from `@Sse()` | Type error, no stream | Return an `Observable` |
| Sending every event to every client | Private data leaks | Filter by user on the server |
| Using a random UUID as `id` | Resume cannot find a position | Use increasing sequence numbers |
| No heartbeat | A proxy closes an idle stream | Comment line every 15 seconds |
| Proxy buffering left on | Events arrive in one lump or never | `proxy_buffering off` |
| No teardown in `new Observable` | Cursors and sessions leak | Return a cleanup function |
| Ignoring `@SseSignal()` | Upstream work continues after the tab closes | Cancel with the signal |
| Raising `maxPendingDataLength` blindly | Memory grows with slow clients | Send smaller events |
| Assuming every instance sees every event | Cross-instance events are lost | Publish through Redis pub/sub |
| Testing by waiting for the stream to end | The test hangs | Read one event, then abort |

## Practice

!!! example "Exercise 35.1: Read the protocol"

    Create a route that emits one event every second with an `id` and a `type`. Run
    `curl -N` and identify the blank line, the `id`, the `event` and the payload. Then add a `comment`
    heartbeat and find it in the output.

!!! example "Exercise 35.2: Resume the stream"

    Emit ten events with increasing IDs, read the first three with `curl`, then reconnect with
    `-H 'Last-Event-ID: 3'`. Confirm that the stream starts at 4 and explain what the server needed in
    order to do that.

!!! example "Exercise 35.3: Break the proxy"

    Put the API behind Nginx with the default buffering and observe the stream through the proxy. Turn
    buffering off and compare. Record the time between events in both cases.

!!! example "Exercise 35.4: Cancel the upstream"

    Build the AI streaming route with a slow fake upstream. Close the client after the first token and
    confirm from the upstream's logs that the request was aborted. Then remove the teardown and repeat.

## Summary

- SSE is a one-way event stream over one long HTTP response.
- `@Sse()` requires an `Observable<MessageEvent>`, or a promise that resolves to one.
- `data` becomes the payload, `type` the event name, `id` the resume point, `comment` a heartbeat.
- A `Subject` lets application code push events into the stream.
- Filter per user on the server; a shared stream leaks private events.
- `EventSource` reconnects and sends `Last-Event-ID`, so IDs must be ordered and replay must exist.
- Proxies need buffering off and a read timeout longer than the heartbeat.
- Nest drops a client with more than 4 million characters pending, and reconnects the stream.
- Teardown functions and `@SseSignal()` release resources when the client leaves.
- `EventSource` cannot send an `Authorization` header, so use cookies or a fetch stream.

## Related chapters

- Previous: [WebSockets](../realtime/websockets.md)
- Next: [File Uploads](file-uploads.md)
- [Guards](../nestjs/guards.md)
- [Authorization](../security/authorization.md)
- [Redis Caching](../infrastructure/redis-caching.md)
- [Docker](../infrastructure/docker.md)
