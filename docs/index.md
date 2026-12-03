---
title: A plain-English guide to TypeScript, Node.js and NestJS (unofficial)
hide:
  - navigation
  - toc
---

<section class="book-hero" markdown>
<p class="book-hero__eyebrow">A plain-English guide to TypeScript, Node.js and NestJS (unofficial)</p>

<h1 class="book-hero__title">NestJS from <span class="accent">Zero to Production</span></h1>

<p class="book-hero__lead">
A free, in-depth engineering book for people who want to understand backend development (the code
that runs on a server, a program that answers requests, away from the user's browser) properly,
starting from "what is a server?"
and finishing with production systems (systems real users depend on) that use PostgreSQL, Redis,
RabbitMQ, WebSockets and AI search. In plain English, those are a relational database, an in-memory
store, a message queue, a live connection and meaning-based search.
</p>

[Start reading :octicons-arrow-right-24:](getting-started/introduction.md){ .md-button .md-button--primary }
[See the book map](book-map.md){ .md-button }

<div class="book-hero__meta" markdown>
<span>No experience required</span>
<span>Runnable examples</span>
<span>Light &amp; dark mode</span>
</div>
</section>

## What makes this book different

Most material about NestJS, a framework for building server applications with Node.js, jumps
straight to decorators (labels added above code to give it extra instructions) and assumes you
already know how a server, a database, or a promise (a value that arrives later) works. This book does the opposite. Every idea starts with the problem
it solves, explained in everyday English, before any code appears.

<div class="grid cards" markdown>

-   :octicons-light-bulb-16:{ .lg .middle } __Explained before it is used__

    ---

    Decorators, dependency injection (giving a class what it needs instead of letting it create
    it), migrations (saved database changes), queues (waiting lines of messages) and tokens (short
    strings used to prove identity): each term is defined the first time you meet it. You should
    never need a second browser tab to understand a page.

-   :octicons-code-16:{ .lg .middle } __Complete, runnable code__

    ---

    Examples show the file name, the imports, the command that runs them, and the output you should
    expect. No pseudo-code pretending to be a working application.

-   :octicons-stack-16:{ .lg .middle } __Depth that keeps going__

    ---

    Beginner chapters teach the basics. The curriculum continues through transactions, sagas,
    idempotency, observability, distributed systems and type-level TypeScript.

-   :octicons-graph-16:{ .lg .middle } __Architecture, not just syntax__

    ---

    You will learn *when* a pattern helps and when it becomes unnecessary complexity, so you can
    make decisions instead of copying them.

</div>

## Choose your learning path

=== "I am new to programming"

    Start at the beginning and follow the chapters in order. Nothing is skipped, and every tool is
    installed step by step.

    1. [Introduction](getting-started/introduction.md): how the book works.
    2. [Understanding backend development](getting-started/backend-development.md): servers, HTTP (the web request format), JSON (a text format for data) and databases in plain English.
    3. [Development environment](getting-started/development-environment.md): install Node.js (the runtime), npm (the package manager), Git (version control) and VS Code (an editor).
    4. [JavaScript fundamentals](javascript/fundamentals.md): the language behind everything.
    5. [TypeScript from zero](typescript/from-zero.md): types (labels that describe values), generics (types with a placeholder) and decorators (labels that add instructions).
    6. [NestJS Intro](nestjs/introduction.md): build and run your first API (a set of routes a server offers).

=== "I know JavaScript already"

    You can skip the environment chapter, but read the TypeScript chapter before NestJS. NestJS is
    built on decorators and type metadata (extra type information attached to code), and those
    topics are explained there.

    1. [TypeScript from zero](typescript/from-zero.md)
    2. [NestJS Intro](nestjs/introduction.md)
    3. Continue with [modules](nestjs/modules.md), [controllers](nestjs/controllers.md),
       [decorators](nestjs/decorators.md), [providers](nestjs/providers.md) and the
       [request lifecycle](nestjs/lifecycle.md).

=== "I build backends already"

    Jump to the subject you need. The [book map](book-map.md) lists every planned part, from
    Prisma, TypeORM and authentication to RabbitMQ, Qdrant and distributed systems.

    - [Glossary](glossary.md): one-line reminders for every term.
    - [Decorator reference](reference/decorators.md)
    - [Package reference](reference/packages.md)
    - [Architecture and design patterns](architecture/software-architecture.md)
    - [Build the capstone](capstone.md): one project, eight stages.

## How each chapter is structured

Most teaching chapters follow the same rhythm, so you always know what is coming:

| Section | What it gives you |
|---|---|
| Opening paragraphs | The problem the chapter solves, before any solution appears. |
| **What you will learn** | The topic and the concrete skills, in a short list. |
| **The words in this chapter** | Every new term, defined in plain English before it is used. |
| **Feature map** | The parts of the topic the chapter covers, so nothing important is hidden. |
| **Teaching sections** | One idea at a time: the problem, how it works, then a complete example. |
| **Common mistakes** | The errors readers actually hit, and the fix. |
| **Practice** | Exercises that use the chapter, not a quiz. |
| **Summary and related chapters** | A short recap and where to go next. |

Some chapters use a table or a checklist instead of one of these headings when the topic calls for it.
Reference pages and the Book Map are lookups, so they follow their own layout.

!!! note "About the reference project"

    Parts of this book use an open-source travel booking API called **TravelMind** as a real-world
    example. It is a normal NestJS application that demonstrates Prisma, Redis, RabbitMQ, Socket.IO,
    Qdrant and Docker in one codebase. TravelMind is **optional**: every concept is taught with small,
    independent examples first, and the book never asks you to understand its business rules. You can
    build any kind of application with what you learn here.

## The stack you will learn

<div class="grid cards" markdown>

-   __Language__

    JavaScript (the programming language of the web), TypeScript (JavaScript with type labels),
    Node.js (the runtime that executes JavaScript outside a browser) and npm (the package manager
    that downloads libraries).

-   __Framework__

    NestJS, a framework (tools and rules that structure an application) built from modules
    (feature containers), controllers (classes that answer requests), providers (shared classes),
    guards, interceptors, pipes and filters (steps that check or transform a request).

-   __Data__

    PostgreSQL (a relational database), SQL (the language used to query it), Prisma (an ORM that
    turns TypeScript into queries), migrations (saved database changes), transactions (all-or-nothing
    groups of changes) and indexes (lookup structures that speed up searches).

-   __Infrastructure__

    Docker (isolated containers for running services), Redis (a fast store that keeps data in memory,
    meaning RAM, instead of on disk), RabbitMQ (a message queue), Qdrant (a vector database, which
    searches lists of numbers that represent meaning), WebSockets (two-way live connections) and
    server-sent events (a one-way stream from server to browser).

-   __Engineering__

    Testing with Jest (a test runner), security, performance, observability (logs, metrics and
    traces that show what the system is doing) and deployment.

-   __Architecture__

    Layered designs and hexagonal designs (organising code around the business domain and isolating
    outside tools), DDD (domain-driven design), CQRS (separating reads from writes), sagas
    (multi-step workflows with recovery) and modular monoliths (one deployable application split into
    clear modules).

-   __Plain English first__

    Every new word on every page is defined before it is used, including a short example. If a term
    is missing an explanation, that is a bug in the book.

</div>

## Start here

Ready? Begin with the [Introduction](getting-started/introduction.md), or open the
[Book Map](book-map.md) to see the entire curriculum and what is available today. If a command fails,
[Troubleshooting](troubleshooting.md) lists the errors readers hit most often.
