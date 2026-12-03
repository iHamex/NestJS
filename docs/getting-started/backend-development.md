# Backend Basics

## What are we learning?

Before writing a single line of backend code, you need a clear picture of what a backend actually
is. In this chapter we answer the questions that tutorials usually skip:

- What is a server, really?
- What happens between typing a web address and seeing a page?
- What is HTTP, and why does it use words like GET and POST?
- What is an API, and what makes it "REST"?
- Where does a database fit in?

By the end, you will be able to look at any web application and describe which part runs in the
browser, which part runs on a server, and how the two communicate.

## Why does it exist?

Every application you use daily is split into two cooperating halves. The half you can see and touch
runs on your device. The half you cannot see runs on computers in a data centre. That invisible half
is the **backend**, and it exists for reasons that are easy to appreciate once you see them:

- **Your data must survive.** If you close a shopping app, your cart should still be there
  tomorrow. A backend stores data in a database instead of losing it when a program stops.
- **Not everyone should see everything.** Prices, other users' orders and admin actions must be
  checked on a machine the user does not control. A rule enforced only in the browser can be
  bypassed.
- **One source of truth.** Thousands of people use the same product at once. They all need to read
  and write the same data safely.
- **Heavy work must not block the user.** Sending an email, generating a report or calling an AI
  model can take seconds. The backend can do that work in the background.

The backend is not a mysterious separate universe. It is a program, like any other, that listens for
messages and answers them.

## The basics: the two halves of an application

### Frontend

The **frontend** is the part of the application that runs inside the user's browser or mobile app.
It draws buttons, handles taps, validates forms and decides what to show. It is built with HTML, CSS
and JavaScript (often through a framework such as React, Vue or Angular), or with a mobile toolkit
such as React Native or Flutter.

### Backend

The **backend** is the part that runs on a server. It receives requests, applies business rules,
talks to databases and external services, and sends answers back. NestJS, the framework this book
teaches, is a backend framework.

### Client and server

A **client** is any program that asks another program for something. A **server** is a program that
listens for those requests and responds.

The words describe roles, not physical machines. Your laptop can run a server while you develop. A
single computer in a data centre can run many servers. When you open a website:

- Your browser is the client.
- The web server that hosts the site is the server.
- Your browser may also act as a server in other situations, for example when another device
  connects to a development preview on your machine.

A server is simply a program that:

1. Opens a **port**, which is a numbered doorway on a computer.
2. Waits for messages arriving at that port.
3. Reads each message and decides what to do.
4. Sends a message back.

That is the entire idea. Everything else in this book makes those four steps safer, faster and
easier to maintain.

!!! note "What is a port?"

    A computer can run many network programs at once: a web server, a database, a game. A port is a
    number that tells incoming traffic which program should receive it. The web server usually uses
    port `3000` in development and ports `80` (HTTP) or `443` (HTTPS) in production. The database
    might use `5432`. Ports are like apartment numbers inside a building's address.

## How does a request travel?

Imagine you type `https://example.com/products` into a browser and press Enter. The browser cannot
send a message to "example.com" directly, because computers use numeric addresses. Several steps
happen in a fraction of a second.

```mermaid
sequenceDiagram
    participant B as Browser (client)
    participant D as DNS
    participant W as Web server
    participant DB as Database

    B->>D: What is the IP address of example.com?
    D-->>B: 203.0.113.10
    B->>W: GET /products (HTTP request)
    W->>DB: SELECT * FROM products
    DB-->>W: Rows of product data
    W-->>B: 200 OK + JSON or HTML
    B->>B: Draw the page
```

Here is the same journey in plain English:

1. **Find the address.** The browser asks a **DNS** server (the internet's phone book) for the IP
   address behind `example.com`. An **IP address** is the numeric address of a computer on a
   network, such as `203.0.113.10`.
2. **Open a connection.** The browser connects to that address on the correct port. For HTTPS, it
   also performs a **TLS handshake**, which creates an encrypted tunnel between browser and server.
3. **Send a request.** The browser writes an HTTP request: "please GET the page at `/products`".
4. **The server handles it.** The web server reads the request, runs application code, and may query
   a database.
5. **Send a response.** The server sends back a status code, headers and a body (HTML, JSON, an
   image, and so on).
6. **The browser renders.** The browser parses the response and draws the page. If the response
   references images, CSS or JavaScript, the browser requests those too.

The backend's job is steps 3 to 5. The frontend's job is steps 1, 2, 6 and everything the user sees
afterwards.

### What is HTTP?

**HTTP** stands for HyperText Transfer Protocol. A **protocol** is an agreed set of rules for
communication, like the grammar of a language. HTTP defines the exact shape of the messages that
clients and servers exchange.

An HTTP request contains:

- A **method**: the verb that says what the client wants to do, such as `GET` to read, `POST` to
  create, `PATCH` to update or `DELETE` to remove.
- A **path**: the address of the thing the client wants, such as `/products/42`. That thing is called
  a **resource**, meaning something the API manages.
- **Headers**: named pieces of extra information, such as the format the client accepts or an
  authentication token (a small string that proves who the client is).
- An optional **body**: the data sent to the server, usually JSON when creating or updating
  something.

An HTTP response contains:

- A **status code**: a number describing the result, such as `200` for success or `404` for "not
  found".
- **Headers**: extra information, such as the content type and caching rules (rules about storing
  copies).
- A **body**: the data itself, often HTML or JSON.

### HTTP versus HTTPS

HTTPS is HTTP carried inside TLS, an encryption layer. The messages are the same, but nobody between
the client and the server can read or modify them.

Without HTTPS, anyone on the same Wi-Fi network could read passwords and session cookies as they
travel. A **session cookie** is a small value stored by the browser that lets the server remember a
signed-in user between requests. Browsers now mark plain HTTP sites as "not secure". In production, use HTTPS everywhere. In
local development, `http://localhost` is acceptable because the traffic never leaves your machine.

### HTTP methods

An **HTTP method** is the verb of a request. Methods describe intent. Using the right one makes an
API predictable.

| Method | Meaning | Example |
|---|---|---|
| `GET` | Read something. Must not change data. | `GET /products` |
| `POST` | Create something, or trigger an action. | `POST /products` |
| `PUT` | Replace a resource completely. | `PUT /products/42` |
| `PATCH` | Change part of a resource. | `PATCH /products/42` |
| `DELETE` | Remove a resource. | `DELETE /products/42` |
| `HEAD` | Like GET, but return only headers. | `HEAD /products` |
| `OPTIONS` | Ask which methods and permissions are available. | `OPTIONS /products` |

Here is what the less obvious rows mean in practice:

- `POST` usually carries a JSON body and answers with `201 Created` and a `Location` header pointing
  to the new resource.
- `PUT` replaces the whole resource. If you leave out a field, a strict `PUT` may reset it.
- `PATCH` changes only the fields you send. The other fields stay as they were.
- `DELETE` often answers with `204 No Content`, because there is nothing useful left to return.
- `HEAD` runs the same logic as `GET` but omits the body. It is useful for checking whether a
  resource exists or how large it is without downloading it.
- `OPTIONS` is used by browsers for a **CORS preflight**. CORS (Cross-Origin Resource Sharing) is the
  browser rule that decides whether a page from one site may call an API on another site.

`GET`, `PUT` and `DELETE` are expected to be **idempotent**: sending the same request twice should
produce the same end state as sending it once. Idempotent comes from Latin words meaning "same
power": repeating the action does not add another effect. A repeated `DELETE` may return `404` the
second time, but the resource is still gone, so the end state is the same.

`POST` is usually not idempotent. Sending "create an order" twice can create two orders. `PATCH` is
not required to be idempotent either: a patch that says "add 10 points" changes the total each time,
while a patch that says "set the name to Ada" does not. Decide the behaviour from the operation, not
from the method name alone. This distinction becomes important in the reliability and messaging
chapters.

### Status codes

A status code is three digits. The first digit tells you the category:

| Range | Meaning | Common examples |
|---|---|---|
| `1xx` | Informational | `101 Switching Protocols` |
| `2xx` | Success | `200 OK`, `201 Created`, `204 No Content` |
| `3xx` | Redirection | `301 Moved Permanently`, `304 Not Modified` |
| `4xx` | The client made a mistake | `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `422 Unprocessable Entity`, `429 Too Many Requests` |
| `5xx` | The server made a mistake | `500 Internal Server Error`, `502 Bad Gateway`, `503 Service Unavailable` |

Some codes deserve a plain-English translation:

- `201 Created` means a new resource was created. It often comes with a `Location` header.
- `204 No Content` means the request succeeded and there is deliberately no response body.
- `301 Moved Permanently` means the resource has a new permanent address. The client should use it
  from now on.
- `304 Not Modified` means the client's cached copy is still current, so the server sends no body.
- `429 Too Many Requests` means the client hit a rate limit (a cap on how many requests are allowed
  in a period).
- `502 Bad Gateway` means a proxy or gateway received an invalid response from the server behind it.
- `503 Service Unavailable` means the server is overloaded or down for maintenance and cannot handle
  the request right now.

Two pairs confuse beginners constantly:

- **401 versus 403.** `401 Unauthorized` actually means "not authenticated": we do not know who you
  are. `403 Forbidden` means "we know who you are, but you may not do this".
- **400 versus 422.** `400` means the request is malformed (broken JSON, for example). `422` means
  the request is well formed but the values are invalid (an email address without an `@`).

## What is JSON?

**JSON** (JavaScript Object Notation) is a text format for structured data. It looks like JavaScript
objects, but it is language independent: JavaScript, Python, Go and Java can all read and write it.

```json
{
  "id": 42,
  "name": "Mechanical keyboard",
  "price": 89.5,
  "inStock": true,
  "tags": ["electronics", "accessories"],
  "dimensions": { "width": 44, "height": 3 }
}
```

The rules are small:

- Values can be objects (`{}`), arrays (`[]`), strings (`"text"`), numbers, booleans, or `null`.
- Keys must be strings in double quotes.
- Comments and trailing commas are not allowed.

JSON is the standard language of modern APIs. When a browser asks for products, the server usually
answers with JSON, and the frontend turns it into cards on the screen.

!!! warning "JSON is not JavaScript"

    JSON looks like a JavaScript object literal, but it is stricter. It cannot contain functions,
    `undefined`, single-quoted strings or comments. `JSON.parse()` throws an error on invalid JSON,
    which is one reason servers validate request bodies carefully.

## What is an API?

An **API** (Application Programming Interface) is a defined way for one program to talk to another.
It is a contract: "send this kind of request to this address and you will receive this kind of
answer".

A **web API** usually means an HTTP interface that returns data, often JSON, for a frontend, a mobile
app or another service to consume. When people say "the backend", they often mean "the API plus the
database and business logic behind it".

### Endpoint, route and URL

These terms are related but not identical:

- A **URL** is a full address: `https://api.example.com/products/42?currency=eur`.
- A **route** is the pattern the server matches: `/products/:id`.
- An **endpoint** is one specific operation on a route: `GET /products/:id` returns one product.

### What makes an API RESTful?

**REST** (Representational State Transfer) is a style for designing APIs around **resources**: a
resource is a thing the API manages, such as a user, a product or an order. Resources are named
with nouns, not verbs. It is not a library or a protocol, and real APIs follow it
to varying degrees.

The core ideas:

1. **Resources are nouns, not verbs.** Use `/products/42`, not `/getProduct?id=42`.
2. **HTTP methods carry the action.** `GET` reads, `POST` creates, `PATCH` changes, `DELETE`
   removes.
3. **Responses use standard status codes.** `201` after creating, `404` when missing.
4. **Requests are stateless.** Each request contains everything needed to understand it. The server
   does not rely on remembering the previous request. Session data may exist, but the request must
   still carry a way to identify it, usually a token or cookie.
5. **The client and server are separate.** The frontend can be replaced without rewriting the
   backend, as long as the API contract stays the same.

A small REST API for tasks might look like this:

| Operation | Method and path | Successful status |
|---|---|---|
| List tasks | `GET /tasks` | `200 OK` |
| Read one task | `GET /tasks/7` | `200 OK` |
| Create a task | `POST /tasks` | `201 Created` |
| Replace a task | `PUT /tasks/7` | `200 OK` |
| Rename a task | `PATCH /tasks/7` | `200 OK` |
| Delete a task | `DELETE /tasks/7` | `204 No Content` |

Later chapters will show that not every action fits neatly into CRUD (create, read, update, delete).
"Publish an invoice" or "cancel a booking" are actions, and they may need their own endpoints. REST
is a default, not a religion.

## Where does the database fit?

A **database** is a program specialised in storing and retrieving data safely. Instead of keeping
tasks in a JavaScript array, the backend asks the database to store them on disk, in a structured
way that survives restarts and supports many users at once.

The backend is the only part that talks to the database directly. The browser never connects to
PostgreSQL; it asks the API, and the API decides what data the user is allowed to see.

```mermaid
flowchart LR
    A["Browser (frontend)"] -->|"HTTP request"| B["NestJS API (backend)"]
    B -->|"SQL query"| C[("PostgreSQL")]
    C -->|"Rows"| B
    B -->|"JSON response"| A
```

This separation matters for security. If the browser could query the database directly, any user
could read every row, including other people's data.

!!! note "SQL and NoSQL"

    Relational databases such as PostgreSQL store data in tables with rows and columns, and use
    **SQL** (Structured Query Language) to read and write it. NoSQL databases such as MongoDB store
    documents instead. This book focuses on PostgreSQL because most business data has clear
    relationships: a user has orders, an order has items, an item refers to a product.

## What is full-stack?

A **full-stack application** is one where you build both the frontend and the backend, plus the
connection between them. A full-stack developer can move from a button click to a database query and
back.

You do not need to master frontend frameworks to learn the backend. But understanding what the
frontend needs from an API (clear errors, pagination, stable field names) makes you a much better
API designer.

## Try it: your first server

You can see the request and response cycle with a real server in about twenty lines. Node.js has a
built-in HTTP module, so no packages are needed.

Create a folder and a file:

```text
hello-server/
  server.mjs
```

```js title="hello-server/server.mjs"
import { createServer } from 'node:http';

const server = createServer((request, response) => {
  console.log(`${request.method} ${request.url}`);

  if (request.method === 'GET' && request.url === '/health') {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  if (request.method === 'GET' && request.url === '/') {
    response.writeHead(200, { 'Content-Type': 'text/plain' });
    response.end('Hello from a real HTTP server');
    return;
  }

  response.writeHead(404, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(3000, () => {
  console.log('Server running at http://localhost:3000');
});
```

Run it:

```bash
node server.mjs
# Server running at http://localhost:3000
```

Leave that terminal open. In a second terminal, send requests:

```bash
curl http://localhost:3000/
# Hello from a real HTTP server

curl http://localhost:3000/health
# {"status":"ok"}

curl -i http://localhost:3000/missing
# HTTP/1.1 404 Not Found
# Content-Type: application/json
# {"error":"Not found"}
```

### What to notice

- `createServer` registers a function that runs for **every** request.
- `request.method` and `request.url` are how the server decides which route matched.
- `writeHead` sets the status code and headers. `end` sends the body and finishes the response.
- `Content-Type` tells the client how to interpret the body. `application/json` means JSON.
- The server keeps running until you stop it with ++ctrl+c++.

This is the raw material every backend framework works with. NestJS will remove the manual routing
and parsing, and add structure, validation and testability. But under the decorators, the same four
steps are happening.

!!! warning "A server without validation is a server with a hole"

    This example accepts any request and returns fixed data. Real APIs receive user input, and input
    can be wrong or malicious. Never build a production API by extending this file. That is exactly
    what the rest of the book teaches you to avoid.

## Common mistakes

- **Thinking a server is a physical machine.** It is a program. Your laptop runs servers all the
  time.
- **Confusing the frontend with the backend.** If it runs in the browser and can be inspected by the
  user, it is frontend code. It cannot keep secrets.
- **Using `GET` to change data.** A browser, a crawler (an automated program that visits pages) or a
  cache (a stored copy of a response) may repeat a `GET` request. Data changes should use `POST`,
  `PUT`, `PATCH` or `DELETE`.
- **Returning `200` for errors.** A response with `{"error": "not found"}` and status `200` forces
  every client to parse the body to discover failure. Use the correct status code.
- **Exposing the database directly.** The browser should only see the API, never PostgreSQL or
  Redis.
- **Assuming JSON is always valid.** Parse and validate incoming bodies. Never trust the client.

## Best practices

- Design endpoints around resources and use HTTP methods consistently.
- Use plural nouns in paths: `/orders`, `/orders/42`.
- Return `201` with a `Location` header after creating a resource.
- Keep error responses in one predictable shape, for example `{ "message": ..., "statusCode": ... }`.
- Use HTTPS in every environment that is not your own machine.
- Log requests with enough context to debug them, but never log passwords or tokens.
- Version an API before strangers depend on it (`/v1/...` or an `Accept` header).

## Advanced knowledge

REST is not the only style. **GraphQL** is a query language for APIs that lets clients ask for
exactly the fields they need. **gRPC** is a way for services to call each other using a compact
binary format instead of JSON. Binary means machine-readable bytes rather than text. **WebSockets**
keep a connection open so both sides can send messages at any time. None of them replaces HTTP fundamentals: they still use statuses, headers and
authentication, and they still sit behind a server that must validate input.

There is also a difference between **transport** and **architecture**. A transport is the way
messages travel, such as HTTP. An architecture is the way an application is organised. "REST" is an
architectural style built on top of HTTP. NestJS can speak HTTP, WebSockets, gRPC or a message
queue (a service that stores messages until another program reads them), and the same business logic
can often be reused across them.

## Practice

!!! example "Exercise 2.1: Trace a real request"

    Open your browser's developer tools with ++f12++, go to the Network tab, and load any website.
    Find one request and answer:

    1. What method was used?
    2. What status code came back?
    3. What was the `Content-Type` of the response?
    4. How many requests did the page make in total?

<details>
<summary>What you should see</summary>

The first request is usually a `GET` for the HTML document with status `200` and content type
`text/html`. Many more requests follow for CSS, JavaScript, fonts and images. Some may return `304`
(served from cache) or `404` (a missing asset, meaning a file such as an image or stylesheet). This is the request and response cycle happening
dozens of times before you can scroll.

</details>

!!! example "Exercise 2.2: Add an endpoint"

    Change `server.mjs` so `GET /time` returns JSON with the current time, for example
    `{"now":"2026-12-01T10:15:00.000Z"}`. Return `404` for every other path.

<details>
<summary>One possible solution</summary>

```js
if (request.method === 'GET' && request.url === '/time') {
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ now: new Date().toISOString() }));
  return;
}
```

The `return` is important. Without it, the function continues and tries to send a second response,
which causes an error such as `ERR_HTTP_HEADERS_SENT`.

</details>

## Summary

- The frontend runs in the browser; the backend runs on a server and owns data and rules.
- A server is a program that listens on a port, reads requests and sends responses.
- HTTP defines the message shape: method, path, headers, body, status code.
- HTTPS is HTTP encrypted with TLS and is required outside local development.
- JSON is the common data format for APIs.
- An API is a contract; REST is a resource-oriented style for designing it.
- The database stores data, and only the backend talks to it directly.
- You built a real HTTP server in twenty lines, and NestJS will build on those same ideas.

## Related chapters

- Previous: [Introduction](introduction.md)
- Next: [Environment Setup](development-environment.md): install Node.js, npm, Git and
  your editor.
- Later: [JavaScript](../javascript/fundamentals.md): the language that runs your
  server.
