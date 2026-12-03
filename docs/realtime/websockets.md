# WebSockets

An HTTP request is a short conversation. The client asks, the server answers, and the connection is
finished or reused for another question. Some features do not fit that shape. A chat message must
appear on another person's screen without that person asking. A dashboard should update when an order
changes. A long AI answer should arrive word by word instead of after a long wait.

**WebSockets** solve this by keeping one connection open in both directions. The client can send at
any time, the server can send at any time, and neither has to ask first. This chapter builds a NestJS
**gateway** with Socket.IO, joins clients to rooms, authenticates the connection, and explains what
breaks when the application runs on more than one server.

## What you will learn

- How a WebSocket differs from an HTTP request
- How `@WebSocketGateway()`, `@SubscribeMessage()` and `@MessageBody()` work
- What a handler's return value does, and how to control the acknowledgement
- How rooms send a message to a group instead of one socket
- How to authenticate a socket and reject it before it sends messages
- Why `handleConnection()` is not a security gate
- Which lifecycle hooks a gateway supports
- Why one server cannot reach clients connected to another, and how an adapter fixes it
- How to test a gateway without a browser

## The words in this chapter

| Word | Plain-English meaning |
|---|---|
| **WebSocket** | A protocol for one open, two-way connection between client and server. |
| **Handshake** | The HTTP upgrade request that turns into a WebSocket connection. |
| **Gateway** | A NestJS class that handles WebSocket events. |
| **Event** | A named message, such as `chat.message`, sent over the socket. |
| **Acknowledgement** | A reply from the handler to the sender of one event. |
| **Room** | A named group of sockets on one server. |
| **Namespace** | A separate Socket.IO channel with its own events, such as `/chat`. |
| **Adapter** | The library that connects Nest to a WebSocket implementation. |
| **Sticky session** | Routing every connection from one client to the same server. |

## Feature map

| Area | What this chapter covers |
|---|---|
| Basics | Upgrade handshake, open connection and two-way messages |
| Setup | Packages, gateway class, module registration and port |
| Handlers | `@SubscribeMessage()`, payload decorators and acknowledgements |
| Groups | Rooms, namespaces and broadcasting |
| Lifecycle | `afterInit()`, `handleConnection()`, `handleDisconnect()` |
| Security | Handshake authentication, guards and `WsException` |
| Scale | Sticky sessions, the Redis adapter and shared state |
| Limits | Message size, rate limits and slow consumers |
| Testing | Handler unit tests and a real socket client |

## How a WebSocket connection begins

The client sends an ordinary HTTP request that asks to **upgrade** the connection:

```http
GET /socket.io/?EIO=4&transport=websocket HTTP/1.1
Host: api.example.com
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
Sec-WebSocket-Version: 13
```

If the server agrees, the same TCP connection stops being HTTP and becomes a WebSocket. From then on,
either side can send a frame at any time.

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as NestJS gateway
    B->>S: HTTP upgrade request
    S-->>B: 101 Switching Protocols
    B->>S: chat.message
    S-->>B: acknowledgement
    S->>B: order.updated (pushed by the server)
    B->>S: close
```

The difference from polling is who starts the conversation. With polling, the browser asks again and
again. With a socket, the server already has a channel it can use.

A socket is not automatically more scalable than HTTP. It holds a connection, memory and often a
subscription on the server for as long as the client stays. That cost is the reason to use it only
where the server genuinely needs to push.

## Install the packages

```bash
npm i --save @nestjs/websockets @nestjs/platform-socket.io
```

`@nestjs/websockets` provides the decorators and lifecycle interfaces. `@nestjs/platform-socket.io`
is the adapter that connects Nest to the Socket.IO server. Nest also supports the `ws` library, which
has no rooms or acknowledgements of its own; this chapter uses Socket.IO because those features are
part of the lesson.

## Write a gateway

```ts title="src/chat/chat.gateway.ts"
import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';

type ChatMessage = {
  room: string;
  text: string;
};

@WebSocketGateway({ namespace: 'chat' })
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(ChatGateway.name);

  @WebSocketServer()
  private server!: Server;

  handleConnection(client: Socket) {
    this.logger.log(`connected ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`disconnected ${client.id}`);
  }

  @SubscribeMessage('room.join')
  joinRoom(
    @MessageBody() body: { room: string },
    @ConnectedSocket() client: Socket,
  ): { joined: string } {
    client.join(body.room);
    return { joined: body.room };
  }

  @SubscribeMessage('chat.message')
  handleMessage(
    @MessageBody() message: ChatMessage,
    @ConnectedSocket() client: Socket,
  ): void {
    this.server.to(message.room).emit('chat.message', {
      from: client.id,
      text: message.text,
    });
  }
}
```

Register it as a provider. A gateway that no module provides is never instantiated, and its
decorators are never read.

```ts title="src/chat/chat.module.ts"
import { Module } from '@nestjs/common';
import { ChatGateway } from './chat.gateway.js';

@Module({
  providers: [ChatGateway],
})
export class ChatModule {}
```

No extra bootstrap call is needed. By default the gateway listens on the same port as the HTTP
server, so with the API on `3000` the client connects to `http://localhost:3000/chat`.

Read the code from the top:

- `@WebSocketGateway({ namespace: 'chat' })` marks the class as a gateway and puts it on the `chat`
  namespace. A namespace is a separate channel with its own events, so a client must connect to
  `/chat` to reach these handlers. Without an argument the gateway uses the root namespace.
- `@WebSocketServer()` gives the class the native Socket.IO server, which is what broadcasts to
  rooms. Nest fills the property after the server exists, so it is not available in the constructor.
- `handleConnection()` and `handleDisconnect()` are lifecycle hooks. They receive one client socket.
- `@SubscribeMessage('room.join')` maps one client event name to one method. A client sends
  `socket.emit('room.join', { room: 'support' })` and this method runs.
- `@MessageBody()` supplies the payload, and `@ConnectedSocket()` supplies the socket that sent it.
- `joinRoom()` returns an object. Nest sends that value back as the acknowledgement for the event.
- `handleMessage()` returns nothing, so no acknowledgement is sent. It calls `this.server.to(room)`,
  which sends `chat.message` to every socket in that room, including the sender.

A room exists only while someone is in it. `join()` adds the socket to a name, and Socket.IO removes
the socket from its rooms automatically when it disconnects.

## Control what the client receives

Returning a value is convenient, but its exact behaviour is worth knowing:

| The handler | What the client receives |
|---|---|
| Returns a value | One acknowledgement containing that value |
| Returns `null` or `undefined`, or returns nothing | No acknowledgement |
| Returns `false` or `0` | An acknowledgement, because only `null` and `undefined` are skipped |
| Returns an `Observable` | One message for each emitted value, until the stream completes |
| Uses `@Ack()` | Nest does not acknowledge for you; the handler must call `ack()` |

To send several messages with their own event names, return `WsResponse` objects or emit directly:

```ts title="src/chat/chat.gateway.ts (excerpt)"
import type { WsResponse } from '@nestjs/websockets';

@SubscribeMessage('history')
async history(@MessageBody() body: { room: string }): Promise<WsResponse<string[]>> {
  const messages = await this.chat.history(body.room, 50);
  return { event: 'history', data: messages };
}
```

Nest sends `{ event: 'history', data: messages }` as a response, and the client listens for
`history`. The client must have a matching listener; returning an acknowledgement does not create one.

The client side looks like this:

```js title="public/chat-client.js"
const socket = io('/chat');

socket.emit('room.join', { room: 'support' });
socket.on('chat.message', (message) => {
  console.log(message.from, message.text);
});
socket.emit('chat.message', { room: 'support', text: 'Hello' });
```

`socket.on('chat.message', ...)` is required because the server broadcasts a separate event. A client
that only sends the join event sees the acknowledgement and nothing else.

## Authenticate the connection

A socket is a long-lived connection, so authentication happens once, at the handshake, and the result
must be stored on the socket. Sending a token with every message and checking it again is possible,
but most applications authorise the user once per connection and then check each message against
that user's permissions.

Socket.IO carries a token in the handshake, commonly in `auth`:

```js title="public/chat-client.js (excerpt)"
const socket = io('/chat', {
  auth: { token: sessionStorage.getItem('access_token') },
});
```

Read it in `handleConnection()` and disconnect a client that fails. Do not only log the failure:

```ts title="src/chat/chat.gateway.ts (excerpt)"
import type { Socket } from 'socket.io';
import { TokenService } from '../auth/token.service.js';

constructor(private readonly tokens: TokenService) {}

async handleConnection(client: Socket) {
  const token = client.handshake.auth?.token;
  const user = typeof token === 'string' ? await this.tokens.verify(token) : null;

  if (!user) {
    client.disconnect(true);
    return;
  }

  client.data.user = user;
}
```

`client.data` is a per-socket object that lives as long as the connection, which makes it a safe place
for the authenticated user.

### Connection hooks are not a gate

Nest does not wait for an async `handleConnection()` to finish before it handles that client's
messages. A client that sends a message immediately can have it processed before the hook above
disconnects it. The official guidance is to bind a guard to the message handlers, so every message is
checked, and to reject the connection at the transport level when the client must never connect.

A guard on a gateway receives a different execution context from an HTTP guard. Read the client from
`context.switchToWs().getClient()`, and throw a `WsException` from `@nestjs/websockets` so the client
receives a WebSocket error instead of an HTTP one. [Chapter 17](../nestjs/guards.md) owns guard mechanics.

```ts title="src/chat/authenticated.guard.ts"
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import type { Socket } from 'socket.io';

@Injectable()
export class AuthenticatedGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const client = context.switchToWs().getClient<Socket>();
    if (!client.data.user) {
      throw new WsException('Unauthorized');
    }
    return true;
  }
}
```

Apply it where it protects something, such as the message handler. The join event should also be
protected, because joining a private room without authentication is a data leak in itself.

Authorization works the same way as in [Chapter 26](../security/authorization.md): a socket that is signed in may still not be
allowed to read a particular room. Check the room against the user, not only the connection.

## Lifecycle hooks and the server instance

| Interface | Method | When it runs |
|---|---|---|
| `OnGatewayInit` | `afterInit(server)` | Once, after the server is created |
| `OnGatewayConnection` | `handleConnection(client)` | For each new client, before its messages are handled |
| `OnGatewayDisconnect` | `handleDisconnect(client)` | When a client disconnects |

`afterInit()` receives the native server instance. It is the right place for server-level setup such
as connection middleware, which can reject a client before any handler exists:

```ts title="src/chat/chat.gateway.ts (excerpt)"
afterInit(server: Server) {
  server.use((socket, next) => {
    if (!socket.handshake.auth?.token) {
      next(new Error('Unauthorized'));
      return;
    }
    next();
  });
}
```

This refuses the connection itself. It is different from a guard, which runs per message. Real token
verification belongs here or in `handleConnection()`; the small check above only shows the shape.

## Scale beyond one server

A room is a local structure. When two API instances run behind a load balancer, a client connected to
instance A is in A's room list and is unknown to instance B. If B handles an event that broadcasts to
that room, A's clients never receive it.

```mermaid
flowchart LR
    C1[Client 1] --> A[Instance A]
    C2[Client 2] --> B[Instance B]
    A -->|publish to Redis| R[(Redis)]
    B -->|subscribe from Redis| R
    R -->|broadcast| A
    R -->|broadcast| B
```

The fix is a Socket.IO **adapter** backed by a shared broker. With Redis, install
`@socket.io/redis-adapter` and an `ioredis` client, then attach the adapter in `afterInit()`. Each
instance publishes its broadcasts to Redis and subscribes to the same channel, so a room can span
every instance.

Two further consequences matter:

- **Sticky sessions.** With the HTTP long-polling transport, one Socket.IO session makes several
  requests, and they must reach the same instance. Configure the load balancer for sticky sessions,
  or force the WebSocket transport. The Socket.IO documentation covers both.
- **Shared state.** The adapter moves messages, not application data. If the user's unread count
  lives in instance memory, another instance cannot answer for it. Keep such state in the database or
  in Redis, as [Chapter 30](../infrastructure/redis-caching.md) explains. An adapter is not a substitute for shared storage.

If the application emits a broadcast from an HTTP request, such as "order 17 was updated", the
request may be handled by an instance with no relevant sockets. Send that event through Redis pub/sub
or a queue and let each instance broadcast locally, rather than calling one gateway instance and
hoping the client is connected there.

## Protect the server from its clients

An open socket is an open input channel that stays open. Apply the same rules as an HTTP endpoint,
plus a few that are specific to sockets:

- **Validate every payload** with a DTO and a pipe, as in [Chapter 12](../nestjs/validation.md). A socket event is untrusted
  input.
- **Limit message size** at the adapter or proxy, and drop oversized frames before decoding them.
- **Rate limit per connection and per user**, not only per IP, because one client can open many
  sockets from the same address. [Chapter 27](../security/application-security.md) owns the policy.
- **Bound the work per event.** A handler that loops over ten thousand rows to build a response will
  block that connection and consume memory.
- **Handle slow consumers.** Socket.IO buffers messages for a slow client; a client that never reads
  can grow that buffer. Set limits and disconnect a client that falls too far behind.
- **Never trust a room name from the client** without checking that the user may join it. A room name
  is an authorization input, not a label.
- **Close idle connections** with a timeout and a ping policy, so abandoned tabs do not hold resources
  forever.

## Test a gateway

Two levels are useful. First, call the handler as an ordinary method with a fake socket, which tests
the logic without a server:

```ts title="src/chat/chat.gateway.spec.ts"
it('broadcasts a message to the room', () => {
  const emit = vi.fn();
  const server = { to: vi.fn(() => ({ emit })) };
  const gateway = new ChatGateway();
  gateway['server'] = server as never;

  const client = { id: 'socket-1' } as never;
  gateway.handleMessage({ room: 'support', text: 'Hello' }, client);

  expect(server.to).toHaveBeenCalledWith('support');
  expect(emit).toHaveBeenCalledWith('chat.message', {
    from: 'socket-1',
    text: 'Hello',
  });
});
```

Second, connect a real client to a test application and assert what arrives. This covers the parts a
unit test cannot: the namespace, the handshake, the event names and the acknowledgement shape.

```ts title="test/chat.e2e-spec.ts (sketch)"
const app = await NestFactory.create(AppModule);
await app.listen(0);
const url = await app.getUrl();

const socket = io(`${url}/chat`, { transports: ['websocket'] });
await once(socket, 'connect');

socket.emit('room.join', { room: 'support' });
const message = once(socket, 'chat.message');
socket.emit('chat.message', { room: 'support', text: 'Hello' });

await expect(message).resolves.toMatchObject({ text: 'Hello' });
socket.close();
await app.close();
```

Listen before you emit. A broadcast that arrives before the listener is attached is gone, and the test
then waits forever for an event that already happened.

Also test the rejection path: connect without a token and assert that the connection closes or that
the protected event returns an error. A socket test that only proves the happy path leaves the most
important branch unverified.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Forgetting to register the gateway | The class exists but no socket is accepted | Add it to a module's `providers` |
| Relying on `handleConnection()` for security | Messages can arrive before an async hook finishes | Guard every message, and reject at the handshake |
| Trusting a room name from the client | A user joins a private room | Authorize the room before `join()` |
| Returning a value by accident | The client receives an unexpected acknowledgement | Return nothing, or control the acknowledgement |
| One server, many instances | Broadcasts reach only local clients | Add a shared adapter and sticky sessions |
| Keeping user state in memory | Another instance cannot answer | Store it in the database or Redis |
| No payload validation | Bad data reaches the service | Use DTOs and pipes |
| No size or rate limit | One client can exhaust memory or CPU | Set frame, buffer and rate limits |
| Testing only the happy path | Rejection and error paths stay broken | Test unauthenticated and forbidden cases |

## Practice

!!! example "Exercise 34.1: Send and acknowledge"

    Build a gateway with one event that returns a value and one that returns nothing. Connect a
    client and log what arrives for each. Then return `false` from the second handler and explain why
    the client now receives an acknowledgement.

!!! example "Exercise 34.2: Two rooms"

    Add rooms `support` and `sales`. Connect two clients, put each in a different room, and send a
    message to one room. Confirm who receives it, then check what happens when a client joins both
    rooms.

!!! example "Exercise 34.3: Break the handshake"

    Add a guard that requires a user on `client.data`. Send a message without connecting through the
    authenticated path and capture the error. Then disconnect an unauthenticated client in
    `handleConnection()` and send a message immediately, to see whether the hook really blocked it.

!!! example "Exercise 34.4: Two instances"

    Run two copies of the API on different ports with one Redis. Connect a client to each and send a
    broadcast from one instance. Record who receives it, then add the Redis adapter and repeat.

## Summary

- A WebSocket keeps one two-way connection open, so the server can push without a request.
- A gateway is a provider that maps Socket.IO events to methods.
- `@MessageBody()` supplies the payload and `@ConnectedSocket()` supplies the client.
- Returning a value sends one acknowledgement; returning `null` or `undefined` sends none.
- Rooms group sockets on one server, and a namespace separates a set of events.
- Authenticate at the handshake, store the user on the socket, and guard every message.
- An async `handleConnection()` does not block that client's messages.
- Rooms and connections are local to one instance; a shared adapter and sticky sessions fix delivery.
- Validate payloads, limit size and rate, and authorize room names.
- Test handlers directly and test the real socket connection, including the rejected path.

## Related chapters

- Previous: [Docker](../infrastructure/docker.md)
- Next: [Server-Sent Events](streaming.md)
- [Validation](../nestjs/validation.md)
- [Guards](../nestjs/guards.md)
- [Authorization](../security/authorization.md)
- [Security](../security/application-security.md)
- [Redis Caching](../infrastructure/redis-caching.md)
