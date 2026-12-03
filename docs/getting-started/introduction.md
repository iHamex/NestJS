# Introduction

## What are we learning?

This book teaches you how to build the **backend**: the part of a software product that runs on a
server. A **server** is a computer program that waits for requests and answers them. You will learn
JavaScript and TypeScript (two programming languages), NestJS (a **framework**, meaning a set of
tools and rules that gives an application a structure), how to store data in a **database** (a
program that keeps data safe on disk), and how to protect an **API** (a defined way for one program
to ask another program for something).

It starts from zero. You do not need to know what a server is, what an API is, or what a line of
code looks like. Every new word is explained the first time it appears, with a small example.

## Why does this book exist?

Learning backend development is unusually frustrating at the beginning. A tutorial tells you to run
`nest new project-name`, and suddenly you are looking at eight folders, a dozen packages (reusable
code libraries) and files
full of `@` symbols. Nothing explains what those symbols mean. The tutorial works, but you do not
understand *why* it works, so you cannot change it or fix it when something breaks.

This book is written to remove that confusion. It has three rules:

1. **Explain the problem before the solution.** A database is introduced by showing what goes wrong
   when a program keeps its data only in memory, not by defining "persistent storage" in one
   abstract sentence.
2. **Explain every term when it first appears.** A **decorator** (a label placed above code to
   attach behaviour), a **dependency** (something a class needs in order to work), a **migration**
   (a saved change to the database structure), a **token** (a small string used to prove who a user
   is), a **queue** (a waiting line of messages), an **ORM** (a library that turns code into
   database queries), and an **index** (a lookup structure that makes database searches faster) all
   receive a plain-English definition and an example.
3. **Show complete, runnable examples.** A code sample includes the file it belongs in, the imports
   it needs, the command that runs it, and the output you should see.

The goal is not to make the subject simpler than it is. The goal is to make a difficult subject
**understandable**, without removing any of the engineering depth.

## Who is this book for?

The table describes the main starting points. You do not have to match a row exactly; the learning
tracks below show the recommended reading order for each background.

| Reader | What you get |
|---|---|
| **Complete beginner** | A path from "what is a terminal?" to a working, tested API. Follow the chapters in order. |
| **Frontend developer** | The server side of the applications you already build: HTTP, storage, authentication, queues. |
| **Backend developer from another language** | The TypeScript and NestJS way of doing things, with comparisons to the ideas you already know. |
| **Experienced Node.js developer** | Architecture, Prisma, messaging, observability, distributed systems and advanced type patterns. |

You do **not** need a computer science degree. You do need patience: backend development involves
several tools that talk to each other, and the first setup is often the least exciting part.

## What you will be able to build

By the end of the book you will be able to build and operate applications such as:

- A REST API (a common way of organising a web API around things such as users and orders) with
  authentication (proving who a user is) and role-based permissions (rules about what each user may
  do).
- A booking, e-commerce or task-management backend with a real PostgreSQL database (a relational
  database, which stores data in tables).
- A file upload service with validation and secure downloads.
- A background job system that sends emails or generates reports without making users wait.
- A real-time application using WebSockets (a connection that stays open so the server can send
  updates immediately), such as a chat or live notifications.
- A semantic search feature backed by vector embeddings (lists of numbers that represent the meaning
  of text) and Qdrant (a database built for searching those lists).
- A production deployment (the real environment where users use the software) with Docker, health
  checks (automatic checks that the service is alive), logging (a record of what happened) and
  graceful shutdown (finishing current work before stopping).

You will also understand **why** each of those pieces exists, so you can choose the right one for a
problem the book never mentions.

## The three learning tracks

The book is designed to be read in order, but you can enter at the level that matches you.

### Track 1: Beginner, from zero to a working API

1. [Understanding backend development](backend-development.md)
2. [Development environment](development-environment.md)
3. [JavaScript fundamentals](../javascript/fundamentals.md)
4. [TypeScript from zero](../typescript/from-zero.md)
5. [NestJS Intro](../nestjs/introduction.md)

### Track 2: Developer, from API to production features

Start with [TypeScript from zero](../typescript/from-zero.md), then
[NestJS Intro](../nestjs/introduction.md). After that, follow the parts in the
[book map](../book-map.md): DTOs (classes that describe the shape of request data), validation
(checking that incoming data is safe and correct), Prisma (an ORM for databases), authentication,
caching (keeping frequently used data in fast memory), messaging and tests.

### Track 3: Architect, from features to systems

Read the architecture and advanced engineering parts in the [book map](../book-map.md): software
architecture, design patterns, domain-driven design, distributed systems, reliability,
observability (logs, metrics and traces that show what the system is doing) and deployment (putting
the software on a server where users can reach it). These chapters assume you can already build an
API.

!!! tip "Do not rush the fundamentals"

    It is tempting to skip JavaScript and TypeScript to reach NestJS faster. Most people who do
    this end up confused by decorators, `async` functions (functions that can wait for work to
    finish) and type errors, and then return anyway.
    Two focused days on the language will save you two frustrating weeks later.

## How to use this book

### The promise on every page

No page assumes that you already know a technical word. Before a term, pattern, decorator or piece
of code is used, the page explains three things:

1. **What it is**, in everyday English.
2. **Why it exists**, meaning the problem it solves.
3. **A small example**, so the idea becomes concrete.

For example, the book does not say "use a guard to protect the route" and move on. It first explains
that a guard is a check that decides whether a request may continue, that it exists so permission
rules do not have to be repeated in every controller method, and then shows a tiny guard that allows
only signed-in users.

If you meet a term that is not explained, treat it as a mistake in the book. That standard applies to
every existing page and every future page.

### Reading order

Each teaching chapter ends with a **Summary** and **Related chapters** section. The related chapters
tell you what to read next, and which earlier chapter a topic depends on. If a sentence feels hard,
check whether you skipped a prerequisite.

### The chapter structure

Most chapters use the same sections:

- **What are we learning?**: the topic and the promise of the chapter.
- **Why does it exist?**: the problem it solves.
- **Understand the basics**: vocabulary and mental models.
- **How does it work?**: the internal steps, often with a diagram.
- **Installation and setup**: exact commands.
- **Practical examples**: code you can run and change.
- **Real-world example**: the idea inside a realistic application.
- **Common mistakes**: what goes wrong and how to recognise it.
- **Best practices**: professional defaults and trade-offs.
- **Advanced knowledge**: deeper material for after the basics.
- **Practice**: exercises with expandable solutions.
- **Summary** and **Related chapters**.

Reference pages are shorter and skip the teaching sections when they would only repeat themselves.

### Boxes and labels

Throughout the book you will see coloured boxes. They have specific meanings:

!!! note "Note"

    Background information that helps you understand the topic. You can read it immediately.

!!! tip "Tip"

    A faster, safer or more professional way to do something.

!!! warning "Warning"

    A common source of bugs or data loss. Read these before copying code into a real project.

!!! danger "Danger"

    Something that can expose user data, break production or cost money.

### Code blocks

Every meaningful code block shows the file it belongs to:

```ts title="src/app.controller.ts"
import { Controller, Get } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  getHello(): string {
    return 'Hello from NestJS';
  }
}
```

Terminal commands are shown without a file name, and the line below shows what you should expect:

```bash
node --version
# v24.11.0
```

Your exact version number may differ. What matters is the major version: `v24` in this example.

### Version baseline for the book

Software changes. This book uses one consistent baseline so the examples work together:

| Tool | Baseline | Notes |
|---|---|---|
| Node.js | 24 LTS or newer LTS | A **runtime**: the program that executes JavaScript outside a browser. |
| npm | The version bundled with Node.js | A **package manager**: it downloads and records reusable libraries. |
| TypeScript | 5.x | A language that adds type labels to JavaScript and is turned into JavaScript before it runs. Installed by the project template. |
| NestJS | Latest release | A **framework**: tools and rules that give a backend application structure. Install it with `@nestjs/cli@latest`. |
| Prisma | 6.x | An **ORM**: it turns TypeScript code into database queries. |
| TypeORM | 0.3.x | An alternative **ORM** that maps classes and decorators to database tables. |
| PostgreSQL | 16 or newer | A **relational database**: it stores data in tables with rows and columns. |
| Docker | Current stable | A tool that runs services in **containers**, which are isolated environments for programs. |

These baselines reflect the releases available when this edition was written. If a newer major
version appears later, the concepts still apply, but commands and APIs can change. Each relevant
chapter notes version-specific behaviour instead of silently assuming it.

## How the examples work

Examples are independent unless a chapter says otherwise. When a chapter needs a project, it shows
you how to create it from scratch. You never need a private codebase or a paid service to follow
along.

The book uses three kinds of examples:

1. **Language examples**: a single `.ts` or `.js` file you can run with Node.js.
2. **Application examples**: a small NestJS project with the files listed in order.
3. **Infrastructure examples**: a `docker-compose.yml` that starts a database or message broker (a
   service that carries messages between programs).

### The TravelMind reference project

Some later chapters point to **TravelMind**, an open-source travel booking API, as a real-world
example. TravelMind is a normal NestJS application that uses Prisma, Redis, RabbitMQ, Socket.IO,
Qdrant and Docker. It is useful because it shows the technologies working together in one project.

TravelMind is a **reference, not a requirement**. The book follows these rules:

- Every concept is taught with a small independent example first.
- TravelMind's business logic (hotels, rooms, bookings) is never a prerequisite.
- When TravelMind does something in a project-specific way, the book says so instead of presenting
  it as the NestJS standard.
- A claim that "TravelMind implements this" is only made when the source code proves it.

## Practice

No chapter is complete without doing something. For this introduction, there is only one task:

!!! example "Exercise 1.1: Write down your goal"

    In one sentence, describe the application you want to build after reading this book. Keep it
    specific: "an API for my chess club's tournaments", not "a web app". At the end of each part,
    look back at the sentence. You will be surprised how quickly it stops sounding impossible.

<details>
<summary>Why this helps</summary>

Learning without a destination makes it easy to stop after chapter three. A concrete goal gives the
abstract chapters (validation, migrations, security) a purpose. When you learn about indexes, you
will ask "does this help my tournament standings page?", which is exactly how engineers think.

</details>

## Summary

- This book teaches backend development from zero, using TypeScript and NestJS.
- It explains the problem before the solution, and every term when it first appears.
- There are three learning tracks: beginner, developer and architect.
- Examples are complete, runnable and independent of any private project.
- The reference project TravelMind is optional evidence, never a prerequisite.
- The version baseline is Node.js 24 LTS, TypeScript 5.x, the latest NestJS release, Prisma 6 and TypeORM 0.3.x.

## Related chapters

- Next: [Backend Basics](backend-development.md): what a server, an API and
  a database actually are.
- Later: [Environment Setup](development-environment.md): install the tools you need.
- Reference: [Book map](../book-map.md): the full curriculum.
