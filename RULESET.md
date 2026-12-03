# Ruleset for The NestJS and TypeScript Book

This file is the authoritative record of the user's requirements for this project. Any person or AI
agent working on this book must read it before editing anything.

It is an append-only ledger. Add new rules, prompts and decisions at the end. Never delete or rewrite
earlier entries to make the history look cleaner.

## 1. Authority

1. The user's latest instruction has the highest authority.
2. This file records the standing rules that apply to every task.
3. If a new instruction conflicts with an older entry, follow the new instruction and record the
   change in the log at the bottom.
4. Never invent a requirement, and never quietly drop one.
5. If a request is ambiguous, ask one short clarifying question only when guessing would cause
   significant rework. Otherwise choose the smallest sensible interpretation and state it.

## 2. Project scope

- Build a complete, production-quality book that teaches NestJS and TypeScript from zero.
- Use MkDocs with Material for MkDocs.
- Match the quality and structure of the user's Symfony documentation, without copying its content.
- The book must be independent of TravelMind. TravelMind may be used only as a verified real-world
  reference, never as a required dependency.
- The long-term plan is the full curriculum in `docs/book-map.md`, plus reference pages. It was 52
  chapters; it is now 53 because the user approved a TypeORM chapter in Part V.
- Do not start a new curriculum section, chapter or reference page until the user approves it.

## 3. The teaching standard

This is the most important rule in the project. The book teaches, it does not merely present
reference material.

For every important concept, technical term, decorator, pattern, table or code example:

1. Explain **what it is** in simple English.
2. Explain **why it exists** and what problem it solves.
3. Show a **small, easy example**.
4. Explain the example, including the important parts of the code.
5. Show **how and when it is used in a real project**.

Never assume the reader already knows a term. Define it before relying on it.

### 3.1 What counts as a concept

Treat all of these as concepts that need an explanation:

- A technical word: server, API, runtime, promise, closure, idempotent, DTO, ORM.
- A language feature: generic, union, decorator, closure, `keyof`, `extends`, `T[K]`.
- A NestJS building block: module, controller, provider, service, guard, interceptor, pipe, filter.
- A pattern: dependency injection, repository, factory, strategy, CQRS, saga.
- A table: explain what the rows and columns mean before asking the reader to use it.
- A code block: explain the unfamiliar syntax, why the code is shaped that way and what it returns.
- A command: explain what it changes, where it runs and what output to expect.
- An abbreviation: expand it on first use.

### 3.2 Explanation order

Start with the problem, then the idea, then the smallest example, then the real use. Do not open with
a formal definition followed by a large code block.

Bad:

```text
Use Partial<T> to make properties optional.
```

Good:

```text
A create request needs every required field. An update request often sends only one field.
Partial<T> solves that by turning every property in T into an optional property. It exists so you
do not have to write a second interface by hand.
```

Then show the before and after types, and explain the `?`.

### 3.3 Code walkthroughs

After a code block, explain:

- What the code does in one sentence.
- The unfamiliar syntax, line by line where needed.
- The important types or values.
- What happens when it runs.
- Common mistakes or edge cases.

Do not assume the reader can infer behaviour from reading code.

### 3.4 Tables

A table is a summary, not a substitute for teaching. Before a table:

- Say what question the table answers.
- Define the columns.
- Explain the most important rows.

After a table, show at least one concrete example when the table introduces new concepts.

### 3.5 Real project use

Every major concept needs a short real-project connection. Examples:

- Generics: a paginated response, a repository, a typed configuration reader.
- DTOs: a create-user request and an update-user request.
- Guards: protecting an admin route.
- Pipes: converting `"42"` from a URL into `42`.

Keep this practical. Do not turn every section into a theoretical essay.

### 3.6 Depth without bloat

- Prefer short sections with clear examples over long abstract explanations.
- Do not remove useful existing content just to make a page shorter.
- Do not turn every page into a huge article.
- If a topic deserves a chapter, give it a short explanation and link to the chapter.
- Keep the existing page structure and design unless the user asks for a redesign.

### 3.7 Chapter completeness

A chapter is not complete just because it explains the basic example. It must cover the common
features, decisions and failure modes that a real project meets for that topic. This rule applies to
every chapter and every reference page, not only middleware.

Before writing or marking a chapter available:

1. Build a feature inventory for the topic from the official documentation, the framework source
   where behaviour is unclear, and common production practice.
2. Group the inventory into: core concepts, forms and syntax, registration and scope, ordering and
   lifecycle, configuration, errors, security, performance, adapter or library differences, testing,
   common mistakes and exercises.
3. Teach every item that belongs to the chapter's topic. Do not list a feature in one sentence and
   treat it as covered.
4. If an item belongs in a later chapter, say where it is taught and why it is out of scope here.
   Do not silently omit it.
5. Audit adjacent chapters in the same category after finding a gap. A missing feature rarely exists
   in only one page.
6. Record the audit and any remaining gap in this ruleset's change log.

A chapter cannot be marked available when it omits a major part of its own category. For example, a
middleware chapter must cover both functional and class middleware, dependency injection, async
middleware, global and module registration, route selection and exclusion, ordering, body parsing,
raw bodies, CORS, security headers, compression, proxy settings, static assets, adapter differences,
error handling, testing, security and performance. A database chapter must cover the equivalent
range for databases, not only one CRUD example.

The goal is complete teaching coverage, not padding. If a feature is genuinely outside the chapter,
link to the chapter that owns it and keep the explanation honest.

### 3.8 Topic ownership and placement

Every topic must live in the chapter that owns it. A chapter may mention another category only when
the mention is needed to explain its own topic, and then it must:

1. Say why the topic appears at this point in this chapter.
2. Teach the small part that the chapter actually uses, with a code explanation.
3. Name the chapter that owns the full policy, options and failure modes.

Do not paste a section from a different category into a chapter because the framework happens to
register it in the same layer. A middleware chapter may explain where CORS, Helmet, compression,
cookies, sessions, proxy trust and static files attach, because they are adapter middleware, but
their policy belongs to the security, authentication, performance and deployment chapters. An
unexplained option dump is not coverage.

A chapter is also not complete when a subsection sits in the wrong place. Registration, async forms
and related variants must stay with the section that explains them instead of being split across
the page.

### 3.9 Official documentation is the source of truth

Always check the official documentation of the technology before writing or correcting content. This
applies to PostgreSQL, NestJS, Prisma, TypeORM, Node.js, TypeScript, Docker and every other library
or service the book teaches.

- Read the documentation for the version in the book baseline, not only the newest page.
- Check the exact option name, default value, return type, required package and adapter behaviour.
- Prefer the project's own documentation over blog posts, tutorials, videos and memory.
- If the documentation does not answer the question, read the framework or library source, then say
  what was verified and what remains uncertain.
- Never present a guessed option, default or behaviour as a fact. If it cannot be verified, omit it.
- Record the sources used for a chapter in the change log when the content depends on version
  specific behaviour.

## 4. Writing style

- Use simple, natural English suitable for a motivated 15-year-old beginner.
- Keep technical accuracy. Simple does not mean incorrect.
- Explain one idea at a time.
- Use short paragraphs and concrete examples.
- Prefer active voice.
- Define a term the first time it appears on a page.
- Use consistent names for the same idea.
- Do not use condescending language.
- Do not use filler such as "simply", "just" or "obviously" when the step is not simple.
- Do not use en dashes or em dashes anywhere. Use a colon, a comma or parentheses instead.
- Do not use a hyphen as a substitute for an em dash in prose.

## 5. Examples and commands

- Every runnable example must include the file path when it belongs in a file.
- Include the imports needed to run the code.
- Show the command that runs it and the output the reader should expect.
- Prefer complete, small examples over fragments that cannot compile.
- If a fragment is intentional, label it as a fragment and explain what surrounds it.
- Use versions from the book baseline: Node.js 24 LTS, the latest NestJS release, TypeScript 5,
  Prisma 6, TypeORM 0.3.x, `class-validator` 0.14.x, `class-transformer` 0.5.x, PostgreSQL 16.
- Never add a dependency that the project does not use without explaining why it is needed.
- Keep examples independent of TravelMind.

## 6. Design rules

- Keep MkDocs Material as the documentation framework.
- Keep the light and dark modes.
- Use the official NestJS palette taken from the NestJS documentation stylesheet:
  - Light: primary `#ea2845`, accent `#ea2868`, background `#fdfdfd`, surfaces `#f7f7f7` and
    `#f0f2f3`, text `#404040`, headings `#151515`.
  - Dark: primary `#f23551`, accent `#e23770`, background `#080606`, surfaces `#141112`, `#181415`
    and `#1e1a1b`, text `#aca8a9`, headings `#f2eff0`.
- Keep the custom hexagon logo and favicon. Do not copy the NestJS trademark logo.
- Preserve navigation tabs, search, code copy, content tabs, Mermaid diagrams and the reading
  progress bar.
- Use the custom button variables for accessible contrast.
- Do not add a new visual style that conflicts with the existing one.

## 7. Verification checklist

Run these after content changes:

1. `python -m mkdocs build --strict`, run from the folder that contains `mkdocs.yml`
2. Check every internal link and anchor.
3. Scan all Markdown and YAML for en dashes and em dashes.
4. Re-read changed code examples for missing imports, wrong output or broken commands.
5. Check that the built HTML contains the new pages and navigation entries.
6. Check the chapter against its feature inventory from section 3.7. A passing build does not prove
   complete coverage.
7. Report checks that could not be run. Never report a failed check as passed.

Visual checks are required only when the user asks for them. If a visual change was not viewed in a
browser, say so explicitly.

## 8. Current content status

Written and published:

- 01 Introduction
- 02 Understanding Backend Development
- 03 Development Environment
- 04 JavaScript Fundamentals
- 05 TypeScript From Zero
- 06 Introduction to NestJS
- 07 Modules
- 08 Controllers and Routing
- 09 The Decorator Reference
- 10 Providers and Dependency Injection
- 11 The Request Lifecycle
- 12 DTOs, Validation and Transformation
- 13 Requests and Responses
- 14 Error Handling
- 15 Middleware
- 16 Pipes
- 17 Guards
- 18 Interceptors
- 19 Swagger and OpenAPI
- 20 Database Fundamentals
- 21 Prisma Fundamentals
- 22 TypeORM Fundamentals
- 23 Advanced Database Engineering
- 24 Authentication Fundamentals
- 25 Passport and NestJS Authentication
- 26 Authorization
- 27 Application Security
- 28 Configuration Management
- 29 HTTP Clients and External APIs
- 30 Redis and Caching
- 31 RabbitMQ and Messaging
- 32 Events and Event-Driven Architecture
- 33 Docker and Containerization
- 34 WebSockets and Socket.IO
- 35 Streaming and Server-Sent Events
- 36 File Uploads and Storage
- 37 Understanding AI Integration
- 38 Qdrant
- 39 Building AI-Enabled Backends
- 40 Testing Fundamentals
- 41 Jest and NestJS Testing
- 42 Code Quality
- 43 Software Architecture Fundamentals
- 44 Design Patterns
- 45 Domain-Driven Design
- 46 Advanced NestJS Architecture
- 47 Performance Engineering
- 48 Reliability and Resilience
- 49 Observability
- 50 Production and Deployment
- 51 Distributed Systems
- 52 Advanced TypeScript for Backend Engineers
- 53 Practical Engineering Recipes
- The decorator reference, package reference and CLI reference
- The landing page and the book map

Chapters 24 to 30 are written and pass the strict build. They are marked "Draft, review pending" in
the book map because their feature inventories and exercises have not yet had a full second-pass
audit. Do not describe them as fully complete until that audit is recorded here.

All 53 chapters and the three reference pages are now written, wired into the navigation and linked
from the book map. The strict build, the internal link and anchor check, and the dash scan pass.

Chapters 37 to 53 were written in one continuous pass, in the Entry 24 page pattern and with the
Entry 25 opener rule. Each one uses a single running example and was checked against official
documentation where it makes a version-specific claim. They are marked available because they are
complete teaching pages, not because a second reader has audited every line.

The chapters that still need a deliberate second-reader pass are 24 to 30 (already marked draft in
the map) and the newly written 37 to 53. The reference pages are lookups, not teaching chapters; they
link back to the teaching page for each topic.

There is no remaining planned curriculum outside this scope. Any new topic needs the user's approval,
as section 2 requires.

## 9. Known explanation backlog

These areas still deserve a closer teaching pass when the user approves more work:

- JavaScript: `Symbol`, `bigint` and memory management are still brief. They are explained, but a
  longer exercise would help them stick.
- TypeScript: conditional types, mapped types and `infer` now have definitions and small examples,
  but they still need one larger real-project example.
- NestJS introduction: generated test files and `nest-cli.json` are described in the file table, not
  walked through line by line.
- Development environment: the optional version-manager and Git remote workflows are command
  recipes with less depth than the core setup.
- The chapters written in one pass (37 to 53) still need a second-reader pass against their feature
  inventories, as section 8 records. A passing build does not prove that coverage.
- Every future chapter, including any later revision of the architecture or reference pages, must
  follow the full five-step teaching standard from section 3.

## 10. Prompt and decision log

This log records the requirements from the working session. Older entries are reconstructed from the
conversation record; the latest task is included in full.

### Entry 1: Build the book

The user asked for a complete, production-quality NestJS and TypeScript learning book using MkDocs
and Material for MkDocs, following the structure and quality of the existing Symfony documentation.
The book must cover the full curriculum, use complete runnable examples, and be verified. The plan
started at 52 chapters and grew to 53 when TypeORM was added.

### Entry 2: Independent reference

The book must be independent of TravelMind. TravelMind may be used only as a verified real-world
reference.

### Entry 3: Writing level

Use plain, natural English for a 15-year-old beginner without sacrificing technical accuracy.
Explain every unfamiliar term on first use.

### Entry 4: No dashes

The user said: "never use en/em dash at all". This applies to every page, the README, configuration
and future content. Use colons, commas or parentheses.

### Entry 5: NestJS theme

Change the UI colors and add dark and light modes using the official NestJS palette from the NestJS
website. The palette values are recorded in section 6.

### Entry 6: Never assume knowledge

The user said: "Never assume I already understand a technical term, concept, pattern, decorator, or
code example. Explain each one in simple English before using it, including what it is, why it
exists, and a small practical example."

This applies to every existing and future page. A definition alone is not enough. The reader must
also see why the idea exists, a small example and a real use.

### Entry 7: Current task, recorded in full

The user asked for a ruleset file that records every instruction and prompt, then asked to fix all
current content before creating any new files. The pasted task was:

> # Improve the Explanations in Existing Documentation
>
> The tutorial is intended to teach me, not simply provide technical reference material.
>
> I noticed that some existing pages contain code examples, technical terms, and tables without
> properly explaining the concepts behind them. The TypeScript Generics page is one example.
>
> For instance, explaining that `T` is a placeholder is not enough. I also need to understand what a
> generic is, why programmers use it, how it works, and when I would use it.
>
> ## Your task
>
> Review all documentation pages already created, not just TypeScript.
>
> Find places where a concept, technical term, decorator, pattern, code example, or table is
> introduced without enough explanation for a beginner.
>
> Improve those pages.
>
> ## How to explain things
>
> For every important concept:
>
> 1. Explain what it is in simple English.
> 2. Explain why it exists and what problem it solves.
> 3. Show a small, easy-to-understand example.
> 4. Explain the example, including the important parts of the code.
> 5. Show how and when it is used in real projects.
>
> Do not assume I already know the terminology.
>
> For example, the Generics page should explain these concepts individually before combining them:
>
> - What generics are and why they are useful.
> - What `T` means and how TypeScript determines its type.
> - Generic functions, interfaces, and classes.
> - What `keyof` means.
> - What `extends` means in a generic constraint.
> - What `T[K]` means.
> - What default type parameters are.
> - What utility types are, what each one does, and when to use them.
>
> For utility types, do not just provide a table. Explain them with simple before-and-after examples.
>
> ## Important writing rules
>
> - Use simple, natural English.
> - Explain unfamiliar terms before relying on them.
> - Start with easy examples and gradually introduce more advanced ideas.
> - Explain code rather than expecting me to understand it by looking at it.
> - Keep explanations clear and practical.
> - Avoid unnecessary complexity and overly long theoretical explanations.
> - Do not remove useful existing content or turn every page into a huge article.
> - Keep the existing documentation design and MkDocs Material style.
>
> Apply this standard to every existing topic, including NestJS, TypeScript, Prisma, databases,
> authentication, decorators, architecture, and other technologies.
>
> Do not limit this work to the examples listed above.
>
> ## Verification
>
> After making the improvements:
>
> - Build the MkDocs documentation and fix any errors introduced by your changes.
> - Check that code examples and links still make sense.
> - Identify any existing pages that still need more explanation.
>
> At the end, report:
>
> 1. Which pages you improved.
> 2. The most important explanations you added.
> 3. Which pages still need work.
> 4. Whether the documentation build passed.
>
> Do not start a new curriculum section yet. First improve the teaching quality of the existing
> pages.

### Entry 8: No new curriculum yet

The user will decide about new files after the current contents are fixed. Do not add chapters or
reference pages until then.

### Entry 9: Continue the book and add TypeORM

The user approved moving on to other files and documentation. The user also asked for another topic
for TypeORM in Part V, and said to add it if it fits. TypeORM is now Chapter 22, after Prisma and
before Advanced Database Engineering. The later chapter numbers move up by one. Chapter 09 is the
next chapter in sequence and is written as a complete teaching chapter. TypeORM remains planned
until the book reaches Part V, so the published sequence is not broken.

### Entry 10: Validation and transformation

The user asked whether the book has a page for `class-validator` and `class-transformer`, and said
to add them if it does not. It did not. Chapter 12, DTOs and Validation, now covers both packages,
including runtime validation, nested objects, transformation, serialization and custom validators.
The user also said to continue with the next topics, so Chapters 10, 11 and 12 are written in order.

### Entry 11: Continue with the next pages

The user said to continue with other pages. Chapter 13, Requests and Responses, is written next in
sequence. It covers request and response DTOs, query parsing, pagination, filtering, sorting,
response serialization, status codes and API versioning. No chapters after 13 are written until the
next instruction.

### Entry 12: Complete Part IV

The user said to continue with the Part IV pages. Chapters 14 through 19 are written in order:
error handling, middleware, pipes, guards, interceptors, and Swagger/OpenAPI. Part IV then ends at
Chapter 19. Part V remains planned, including TypeORM as Chapter 22.

### Entry 13: Chapter completeness

The user said the middleware chapter was incomplete and that many features were missing. The user
asked for this to become a rule for every file and for the same category to be checked. Section 3.7
now defines the chapter-completeness rule. Chapter 15 is expanded to cover the full middleware
category, and the other Part IV chapters are audited against the same standard. Future chapters must
build a feature inventory and cannot be marked available while major category features are missing.

### Entry 14: Topic placement and the Swagger UI

The user found the middleware chapter padded with CORS, Helmet, compression, cookies, sessions,
proxy trust and static file text that read as copied from other categories, including an incorrect
claim that the Helmet default CSP blocks Swagger UI. The user asked that every topic sit in its own
place: when another category appears, explain why it belongs to the current layer and name the
chapter that owns it. Section 3.8 records this rule. Chapter 15 groups these topics as adapter
middleware, teaches only the middleware part and names the owning chapters. The user also asked for
the Swagger UI to be described, so Chapter 19 now covers the page itself, Try it out, UI options,
serving the document without the page, the CSP interaction and the fact that guards do not protect
the Swagger routes.

### Entry 15: Official documentation first

The user asked for a standing rule that accurate information always comes from the official
documentation of each technology. Section 3.9 records it: check the project's own documentation for
the baseline version, prefer it over tutorials and memory, read the source when the documentation is
silent, and never present a guessed default or option as a fact. The user also asked to continue
with Part V, beginning with Chapter 20, Database Fundamentals.

### Entry 16: Complete Part V

The user said to finish Part V totally. Chapters 21, 22 and 23 are written: Prisma Fundamentals,
TypeORM Fundamentals, and Advanced Database Engineering. Part V is now complete. The Prisma and
TypeORM chapters follow the book's approved Prisma 6 and TypeORM 0.3.x baselines, and the advanced
chapter covers query plans, indexing, N+1, isolation, locking, zero-downtime migrations, pooling,
vacuum, partitioning, replicas, row-level security and observability.

### Entry 17: Latest NestJS and the Part III audit

The user asked to remove the pinned NestJS major version and make the book use the latest NestJS
release. Updated the version table, baseline sentence, setup chapter, security header guidance and
every remaining pinned NestJS reference. Chapter 06 now documents the current CLI path with CommonJS
and Jest, the oxlint and Prettier scripts, and the Observe prompt, while noting ESM and Vitest as the
default alternative. The Part III audit against the current NestJS documentation also added module
re-exporting, dynamic module globals and async options, route wildcards and redirects,
`applyDecorators`, request and durable providers, `ModuleRef`, and the `ArgumentsHost` and
`ExecutionContext` distinction.

### Entry 18: Continue all remaining planned content

The user said: "buddy, now continue with all other remaining files, follow our rulsets and things.
Finish as much as you can. i need to use this docs after all." Continue the approved 53-chapter
curriculum in order, applying the full beginner teaching, completeness, topic ownership and official
documentation rules. The remaining planned scope is Chapters 24 to 53 and the three reference pages;
do not invent curriculum outside the existing book map. Work in complete, usable chapter groups,
wire finished chapters into navigation and the map, and report what remains rather than claiming the
whole book is complete prematurely.

### Entry 19: One chapter shape, Mermaid diagrams, examples over abstraction

The user said: "follow the other documents, tone, context everything must be follow. i dont want to
have multiple different way for describe contents." The user also asked to replace the ASCII
sign-in flow in the authentication chapter with a diagram like the other pages, and said that the new
topics contain less examples and more abstract text and must be fixed.

The rules below apply to every chapter and reference page:

1. Match the established chapter shape exactly: title, a short problem-focused introduction, a
   "This chapter ..." sentence, `## What you will learn`, `## The words in this chapter`, an optional
   `## Feature map`, the teaching sections, `## Practice` with `!!! example` exercises, `## Summary`
   and `## Related chapters`.
2. Use `## The words in this chapter` as the heading for the terminology table, with the columns
   `Word` and `Plain-English meaning`. Do not invent alternative headings such as "Words you need
   before choosing a design".
3. Use fenced `mermaid` diagrams for flows, as the established chapters do. Do not draw ASCII
   diagrams with pipes, plus signs and arrows.
4. Do not add an `## Official sources` section to a page. Existing pages end with `Related chapters`.
   Record the sources used, and any version-specific behaviour, in this ruleset's change log.
5. Teach with concrete, named examples: a real route, a DTO, a service, a command and its output.
   A paragraph of general advice is not a substitute for a worked example. When a section states a
   rule, follow it with the smallest code or request that shows the rule.
6. Keep the same voice and level of detail as Chapters 01 to 23. New topics must not become more
   abstract or more compressed than the earlier chapters.

### Entry 20: A diagram must describe real execution, not decoration

The user rejected the Chapter 25 authentication diagram with: "what the fuck is that". The diagram
was wrong. It sent a public route into a `@CurrentUser` step, and it drew `@CurrentUser` as a stage
after the controller even though it is a parameter decorator that supplies a handler argument. The
same review found the Chapter 26 guard diagram merging a 401 and a 403 into one "Denied" branch.

Rules for every Mermaid diagram:

1. A diagram is a model of the real execution order. Every node must name an actor, a decision or a
   step that actually exists in the code. Do not add a node just to fill the shape.
2. Do not draw a decorator, annotation, type or parameter as a flow step. Show the guard, provider,
   controller or service that runs, and explain in prose where the decorator supplies its value.
3. Every branch must be possible and complete. A public route must not appear to receive an
   authenticated user. A valid request must not appear to skip the check that protects it.
4. Use the status code the code actually produces. Do not merge 401 and 403 into one denial path;
   authentication failure and authorization failure are different steps with different responses.
5. Before finishing a diagram, trace every path against the code or pseudo-code and ask: which
   component performs this step, and what value does it receive? If a node cannot answer both, remove
   or rewrite it.

### Entry 21: Prerequisite-first explanations, Parts VI and VII, continue without stopping

The user said the latest Generics page is close to the teaching quality wanted, and that the same
approach must continue across the whole tutorial. The user asked for these rules to be saved:

1. The Generics page should be reviewed once more for remaining gaps. Fix real gaps only. Keep
   explanations that are already good.
2. New rule: never explain a concept using another unfamiliar concept without first explaining it
   or linking to the page that explains it. Examples from the user:
   - If `Promise<T>` is introduced, explain promises before relying on them.
   - If `typeof` is used in a type expression, explain what it means in that context.
   - If `constructor` is used, explain its purpose.
   - If `public` is used, explain what it does.
   - If `interface` is used, the reader must understand interfaces first.
   Pages do not have to repeat explanations. A link to the page that already explains a concept is
   enough.
3. Keep explanations simple and practical. Use small examples before complex combinations.
4. Apply the same standard to all existing and future pages.
5. Do not turn this into an endless rewriting exercise. Preserve good explanations, fix real gaps,
   and continue the tutorial once the existing content meets the standard.
6. Rework Part VI (Chapters 24 to 27) and Part VII (Chapters 28 to 33) so they match the teaching
   standard, the chapter shape and the official documentation rule. Then continue with all remaining
   files without stopping to ask.
7. Always check the official documentation of each technology before writing it. Do not invent APIs,
   options, decorators or behaviour. Do not hallucinate. Record the sources used in the change log.

## 11. Change log

- 2026-12-01: Created the ruleset and agent instructions. Recorded the palette, writing rules,
  teaching standard, project scope, prompt history and known backlog.
- 2026-12-01: Expanded the generics section with the duplicate-function problem, `any` problem,
  type inference, generic interfaces and classes, full `keyof`, `extends`, `T[K]` and default
  parameter explanations.
- 2026-12-01: Replaced the utility type summary table with before-and-after explanations for each
  utility type, real update-request examples and a compact reference table.
- 2026-12-01: Continued the teaching pass across the existing JavaScript, TypeScript, setup,
  backend, NestJS introduction, modules and controllers pages. Expanded explanations for advanced
  type features, project configuration tables, routes and module/controller examples. Corrected the
  idempotency explanation so `PATCH` is not presented as guaranteed idempotent. No new curriculum
  chapters were added.
- 2026-12-01: User approved new files and requested a TypeORM topic in Part V. Added TypeORM as
  Chapter 22, moved Advanced Database Engineering and every later chapter up by one, and expanded
  the plan to 53 chapters. Wrote Chapter 09, The Decorator Reference, and connected it to the
  navigation and the previous chapter.
- 2026-12-01: User asked for `class-validator` and `class-transformer` documentation and said to
  continue with the next topics. Wrote Chapters 10, 11 and 12 in order: providers and dependency
  injection, the request lifecycle, and DTOs with validation and transformation. Added both packages
  to the version baseline, navigation, book map and cross-chapter links.
- 2026-12-01: User said to continue with other pages. Wrote Chapter 13, Requests and Responses,
  covering query DTOs, offset and cursor pagination, filtering, sorting, response DTOs, status codes
  and API versioning. Wired it into the navigation, book map and previous chapter.
- 2026-12-01: User said to continue with the Part IV pages. Wrote Chapters 14 to 19: error handling,
  middleware, pipes, guards, interceptors and Swagger/OpenAPI. Part IV is now complete. Added the
  pages to navigation, marked them available in the book map, and updated the Part IV cross-links.
- 2026-12-01: User found Chapter 15 incomplete and asked for a completeness rule across all files.
  Added section 3.7 and the matching agent instruction. Expanded middleware with route selection,
  exclusions, async and DI middleware, body limits, alternate parsers, raw bodies, CORS, Helmet,
  compression, cookies, sessions, proxy trust, static assets, async request context, Fastify
  differences, integration testing and security boundaries. Audited the other Part IV chapters and
  added missing transport-aware filters and filter tests, array and file pipes, Passport guards,
  guard scope and ownership checks, interceptor scope and stream handling, and the Swagger CLI plugin
  and multipart schemas.
- 2026-12-01: User reported misplaced content in Chapter 15 and asked for the Swagger UI to be
  described. Added section 3.8 on topic ownership and placement. Rewrote the CORS, Helmet,
  compression, cookie, session, proxy trust and static file material as explained adapter middleware
  with named owning chapters, corrected the Helmet CSP claim, clarified that body parser limits apply
  to the whole application, and moved async middleware under class registration. Expanded Chapter 19
  with the UI tour, Try it out, UI options, document-only serving, the CSP interaction and Swagger
  route protection without guards.
- 2026-12-01: User added the official-documentation rule and asked to continue with Part V. Added
  section 3.9 and agent instruction 11. Wrote Chapter 20, Database Fundamentals, after checking the
  PostgreSQL 16, Docker Official Image and NestJS database documentation. Wired it into the
  navigation, the book map and the Chapter 19 next link.
- 2026-12-01: User said to finish Part V totally. Wrote Chapters 21, 22 and 23 after checking the
  versioned Prisma 6 and TypeORM 0.3 documentation plus the PostgreSQL 16 and PgBouncer docs:
  Prisma Fundamentals, TypeORM Fundamentals, and Advanced Database Engineering. Wired all three into
  the navigation, book map, cross-links and content status. Part V is complete.
- 2026-12-01: User asked to remove the pinned NestJS major version and use the latest NestJS
  release. Updated the version table, baseline, setup instructions, security header section and
  remaining version references. Audited Part III against the current NestJS docs and added the
  missing module, routing, decorator, provider and lifecycle coverage.
- 2026-12-01: User asked to continue all remaining planned files. The approved scope is Chapters 24
  to 53 and the three reference pages listed in the book map. Continue in order, complete usable
  units, and keep the ruleset and map status honest about unfinished work.
- 2026-12-01: User required one consistent chapter shape and voice across the whole book, Mermaid
  flow diagrams instead of ASCII diagrams, and more worked examples instead of abstract prose. Added
  Entry 19. Corrected Chapters 24 to 30 to the established structure: removed the extra
  `Official sources` section, added `The words in this chapter`, `Feature map` and `Practice` where
  they were missing, converted every flow to Mermaid, renamed `Frequent mistakes` to
  `Common mistakes`, converted the rejection lists into the established `Mistake | What happens | Fix`
  table, and added concrete request, response, database and script examples to replace general advice.
  Sources for this batch: the current NestJS pages for authentication, authorization, CSRF,
  configuration, HTTP client and caching; OWASP Top 10:2025 and the OWASP cheat sheets cited in the
  earlier entry; Node.js 24 documentation; Docker multi-stage build and Compose documentation.
- 2026-12-01: User rejected the Chapter 25 authentication diagram as wrong. The public-route branch
  incorrectly reached `@CurrentUser`, and the diagram treated the parameter decorator as a stage
  after the controller. Replaced it with a guard-first flow that separates the public bypass, the
  provider check, the 401 and the attached user, and moved the decorator explanation into prose.
  Corrected the Chapter 26 guard diagram so authentication denial produces 401 and authorization
  denial produces 403. Added Entry 20 requiring every diagram to match real execution order. Rebuilt
  successfully after the correction.
- 2026-12-01: Verification for the corrected batch: `python -m mkdocs build --strict` passed; the
  internal link and anchor check reported 269 links and 0 broken; the en dash and em dash scan over
  Markdown, YAML and the project instruction files reported 0 lines. The new pages are present in the
  built HTML. No browser visual check was run.

### Entry 22: Reaffirm official documentation

The user said: "also make sure always check official docs for each technologies, no invent, no hollucination". This reaffirms Entry 15 and section 3.9. Before adding or changing technical claims, check the official documentation for the technology and the relevant version. Do not guess APIs, defaults, examples or behavior. If a claim cannot be verified, omit it or label the uncertainty plainly.

### Entry 23: Restart the audit, improve Part VI examples, and continue

The user said:

> another ai was responsible wrongly for this task, start over check them all , check whatever i said, and continue. you need to finish the documents wothout interruptionm but make sure you understand everything, check all the rulset, check the tones, check the prompts and everythingmust be align in plain english easy to learn. this chapter Part VI use less examples which is bad, fix them too. so again , check everything and continue modification and add new pages.

Read the complete ruleset and agent instructions before editing. Recheck the existing work rather than trusting the previous agent. Audit Part VI for practical examples and explanations, preserve good content, fix actual gaps, and keep writing the already-approved curriculum without asking for routine confirmation. Use plain, beginner-friendly English, follow the shared chapter structure and verify every technology against its official documentation. Keep navigation, links, status and verification honest.

- 2026-12-01: The user reaffirmed the official-docs/no-invention rule and asked for a fresh review of all prior work, specifically noting too few examples in Part VI, and to continue the approved remaining curriculum without interruption. Added prompt Entries 22 and 23. Restarted the review from the full ruleset and agent instructions; this audit and continuation are in progress.
- 2026-12-01: Audit round restarted from the ruleset. Chapters 24 to 30 were re-read rather than
  trusted. Changes made: Chapter 26 gained a route-parameter ability, a `CustomerOrdersController`
  example that uses the third argument of `@Can()`, a policy unit test, and a corrected 401, 403 and
  500 explanation; Chapter 27 replaced the abstract rate-limit prose with a working
  `ThrottlerModule` and `APP_GUARD` example; Chapter 30 corrected the multi-store paragraph so it no
  longer claims a synchronized front cache; Chapter 31 rewrote the ordering and quorum-queue sections,
  which had invented claims about priority and cost. Chapter 33 (Docker) and Chapter 34 (WebSockets)
  were written in full chapter shape, with verified multi-stage builds, Compose healthchecks,
  graceful shutdown, handshake authentication, acknowledgement rules, the `handleConnection()` gate
  warning and the Redis adapter limits.
- 2026-12-01: Sources checked for this round: NestJS authorization, caching, RabbitMQ, events,
  rate limiting and WebSockets gateways pages; RabbitMQ queues and quorum queues documentation;
  OWASP Top 10:2025; Docker multi-stage builds, Compose startup order and Dockerfile reference.
- 2026-12-01: Verification for this round: `python -m mkdocs build --strict` passed; the internal link
  and anchor check reported 299 links and 0 broken; the en dash and em dash scan over Markdown and
  YAML reported 0 lines. Chapters 31 to 34 were added to `mkdocs.yml` and to the book map with links.
  No browser visual check was run, so the rendered pages were not viewed.
- Remaining: Chapters 35 to 53, the decorator reference, the package reference and the CLI reference.
  Chapters 24 to 30 still need their second-reader pass before their map status changes from
  "Draft, review pending".

### Entry 24: Match the established page pattern

The user rejected the new pages as fragmented, prose-heavy and short on examples, and pointed out that
the Docker chapter had no useful commands. The pattern in the chapters the user accepts is: a paragraph
of two or three sentences, then a titled code or command block, then a short explanation of what the
reader just saw, all following one running example. Tables carry enumerations, not paragraphs.

Rules that follow from this:

- A prose paragraph is at most three sentences. If it needs more, split it or replace it with a table.
- Every teaching section contains at least one code, command or output block.
- Shell commands are shown with the real flags and, where the output matters, a short output block.
- Target one block every 12 to 15 lines, which is the density of Chapters 16 and 20.
- Use one running example per chapter instead of a new toy example per section.

Rebuilt to this pattern: Chapter 31 with the broker CLI, `rabbitmqctl`, `rabbitmqadmin` and the HTTP
API, and Chapter 33 with build, run, logs, exec, inspect, stats, exit codes, Compose, volumes, prune
and registry commands. Chapter 35 was written to the same pattern.

- 2026-12-01: After the rebuild, `python -m mkdocs build --strict` passed, the link check reported 304
  links and 0 broken, the dash scan reported 0, and Chapter 35 was added to the navigation and the book
  map. Remaining: Chapters 36 to 53 and the three reference pages.

### Entry 25: Never open a chapter by recapping the previous one

The user rejected the opening line "Chapter 34 kept a two-way channel open." A chapter introduction
describes the problem in the real world and what the reader will be able to do. It does not summarise
the plot of the book or tell the reader what the previous chapter did. Cross-references belong inside
the body, where a term needs its background, not in the first paragraph.

Rules:

- The first paragraph names a concrete situation, not a chapter number.
- Never start with "Chapter N", "In the previous chapter", "The last chapter" or a summary of Part N.
- A reference such as "Chapter 30 covers shared state" is allowed later, never as the opening.
- When a chapter continues an earlier example, say what the example is, not which page introduced it.

Fixed under this rule: Chapter 32, Chapter 35, Chapter 21, Chapter 23. Long paragraphs in Chapters 25,
26, 27, 29 and 30 were split to the three-sentence limit at the same time.

### Entry 26: Finish the remaining curriculum and reference library

The user said: "by following the rules, and the way we create other files, the tone, plain english
continue and write other files of the document until the end".

This entry records the completion pass for Chapters 43 to 53 and the three reference pages. The
curriculum order, chapter shape, three-sentence paragraph limit, one-running-example rule and the
no-recap opener rule were applied. The reference pages are lookups and deliberately link back to the
teaching chapters instead of repeating them.

Sources checked during this pass:

- NestJS: microservices basics, `connectMicroservice`, `startAllMicroservices`, `ClientsModule`,
  message and event patterns, CQRS and sagas, raw body and `@RawBody()`, controllers decorator table,
  health checks, and the current controller options for `schema` and `pipes`.
- OpenAI: Responses API, `responses.create`, `output_text`, streaming events, embeddings and their
  default dimensions.
- Qdrant 1.19: collection and point endpoints, `points/query`, prefetch and RRF fusion, payload
  indexes and the removed REST `search` method.
- BullMQ and `@nestjs/bullmq`: `WorkerHost`, `@Processor`, `@OnWorkerEvent`, queue injection and job
  options. `@nestjs/schedule` and `@nestjs/throttler` decorator names. `@nestjs/terminus` health check
  service and indicator shape.
- TypeScript: `satisfies`, `const` type parameters, `NoInfer`, branded types, module augmentation and
  the compiler diagnostic flags.
- OpenTelemetry Node SDK, `prom-client`, `nestjs-pino`, Prisma migration commands, AWS SDK presigning,
  Redis `SET NX PX` and Lua compare-and-delete, PostgreSQL `EXPLAIN ANALYZE` and row-level security.
- Node.js `AsyncLocalStorage`, `performance.now()`, `process.hrtime.bigint()` and
  `monitorEventLoopDelay`.

The following corrections were made after checking the draft against the rest of the book:

- Chapter 47 linked Redis as Chapter 24; it is Chapter 30.
- Chapter 49 linked a logging chapter that does not exist; the link was removed.
- Cross-links in Chapters 37 to 53 were checked against the book map before the build.

Verification for this pass: `python -m mkdocs build --strict` passed (7.07 s). The internal link and
anchor check reported 451 links and 0 broken. The en dash and em dash scan over 62 Markdown and YAML
files reported 0 hits. The built HTML contains every new page, the new navigation sections and the
book map. No browser visual check was run, so the rendered pages were not viewed.

One broken cross-link was found and fixed during this check: Chapter 48 pointed at
`../nestjs/http-clients.md`, which does not exist, instead of `../infrastructure/http-clients.md`.

### Entry 27: Publish the existing book source

The user asked to upload this repository to `https://github.com/iHamex/NestJS.git` and base the book
on this project. Publish the existing MkDocs source as the repository's book source. Do not create a
separate GitBook-platform project or replace the existing MkDocs setup without a separate request.

### Entry 28: Keep the initial commit message exact

The user said not to add a co-author or any other text to the initial commit message. Use only the
message `first commit`; do not append attribution, trailers or additional text.

### Entry 29: Match the publishing address to the repository

The GitHub repository is public at `https://github.com/iHamex/NestJS` and its default branch is
`main`. The generated site address is now `https://ihamex.github.io/NestJS/`, which matches the
repository name. GitHub Pages is not enabled for the repository, so the address does not serve the
book yet.

### Entry 30: Publish at the repository Pages address

The user identified the publishing address as `https://ihamex.github.io/NestJS/`. The book is
published with GitHub Pages from the `gh-pages` branch, which holds the built site. No GitHub
Actions workflow is used. The repository keeps the MkDocs Material source and the strict build
check. The Pages site does not replace the book source.

### Entry 31: Dark default, unnumbered titles and shorter headers

The user asked for these changes:

- Make dark mode the default palette while keeping the light and dark toggle.
- Remove the chapter numbers from page titles, navigation links, previous and next links, the book
  map and every other place the numbered title appears. For example, "15. Middleware" becomes
  "Middleware".
- Use shorter, better chapter titles and smaller header type.
- Keep these section names: Home, Start Here, Language Foundations, NestJS Fundamentals, Databases
  and Persistence, Authentication and Security, External Services and Infrastructure, Real-Time
  Communication, AI and Vector Search, Testing and Quality, Architecture and Design, Advanced
  Engineering, Reference Library, Book Map.
- Commit and push the work, then amend every commit into the single initial "first commit" so the
  repository keeps one commit with no attribution footer.

- 2026-12-03: Applied Entry 31. Dark mode is the default palette (slate first, no media query, light
  second), chapter numbers were removed from page titles and link labels, titles were shortened,
  and page headings, tab labels and sidebar section labels were made smaller.

### Entry 32: Full book review and production corrections

The user asked for a direct review and revision of the existing 58 pages in the free book, from Home
and Book Map through 53 chapters and three references, with a coverage list that says `read` or
`could not open` before claiming a full review. Their three page-wide promises are: define technical
terms in plain English on first use with a tiny example, make code complete and runnable or label it
as an excerpt linked to a full file, and explain the problem before the solution. They also requested
consistent teaching sections, formatting and cross-link repairs, review of Chapters 24 to 30, consistent
tools and module conventions, official-source fact checks, and compilation and execution of all code
blocks labelled complete in a baseline test project.

The requested advanced corrections include: make idempotency-key insertion atomic before a charge;
recognize timeouts by `error.name`; release load-shedding slots on both `finish` and `close`; fix the
queue consumer's undeclared `currentJob` and Promise invocation; make readiness check essential
services only and fail while shutting down; issue fencing tokens atomically with lock acquisition;
backfill schema changes in batches after dual writes; fix Docker generation and migration instructions;
make Chapter 47 CommonJS-compatible, import-complete, token-tenant-based, and add heap profiling;
correct OTLP export, error metric status, metrics access, and request-id trust; add a local Prometheus,
Grafana and Jaeger Compose exercise; define or remove incomplete distributed-systems topics; fix
advanced TypeScript duplicates and introduce Zod; and make all five Chapter 53 recipes internally
consistent and complete. Define or avoid Kubernetes terms, and define SLO, RPO and RTO.

The user approved adding a glossary, level labels, per-chapter prerequisites, a capstone, troubleshooting,
a chapter-organized companion-code reference, a background jobs and scheduling chapter, and a secrets
and supply-chain security section. They asked for a scope decision on read replicas, webhooks, disaster
recovery, PII deletion, contract tests and Testcontainers. Footer requirements: link to the user's
repository, page editing, licence, feedback, and the unofficial guide disclaimer. Rename the book
throughout to `NestJS from Zero to Production`, subtitle `A plain-English guide to TypeScript, Node.js
and NestJS (unofficial)`, and set the MkDocs repository identity to `nestjs-from-zero-to-production`.
The requested output includes the coverage list, changed files, failed code checks and fixes, decisions
needed, and a checklist against the three promises.

Follow this entry without claiming a complete audit or code execution unless the actual pages were
opened and the examples were checked. For facts not verified from official documentation for the
book baseline, omit the claim or add a visible `Check before publishing` note. Record the actual
coverage and verification limits in the response.

### Entry 33: Resume the full book review

On 2026-12-03, the user repeated Entry 32 as the active request after an earlier instruction to stop
and summarize. Resume the same 58-page review, requested edits, approved additions, scope decisions,
and output checklist recorded in Entry 32. Do not treat the earlier summary as evidence that pages,
examples or checks were verified; use the actual read and verification results when reporting.

### Entry 34: Rename, approved additions and scope decisions

On 2026-12-03, the user's Entry 32 request was implemented. This entry records the decisions that
change the book's shape, so a later edit does not quietly undo them.

**Rename.** The title is now `NestJS from Zero to Production`, with the subtitle `A plain-English
guide to TypeScript, Node.js and NestJS (unofficial)` in `mkdocs.yml`, `README.md` and the Home page.
`site_name` is `NestJS from Zero to Production`. The repository identity stays `iHamex/NestJS` and
`site_url` stays `https://ihamex.github.io/NestJS/`, because the live Pages site and every `Edit this
page` link use that address. Inventing a `nestjs-from-zero-to-production` GitHub URL would break them.
This is a deliberate deviation from the literal Step 5 wording and needs the user's decision if the
repository itself is renamed.

**Licence and footer.** Added an MIT `LICENSE` file for the footer link, `edit_uri: edit/main/docs/`,
the repository social link, a feedback link, and the line `Unofficial guide. Not affiliated with the
NestJS project.` The licence choice needs the user's confirmation.

**New pages.** Added `docs/glossary.md`, `docs/troubleshooting.md`, `docs/capstone.md`,
`docs/companion-code.md` and `docs/infrastructure/background-jobs.md`. The last one is a full chapter,
so the book now has 54 teaching chapters. Added Feature maps to the twelve NestJS chapters that lacked
them, aligned the two `Exercises` headings with `Practice`, and added the missing `Common mistakes`
sections to the authentication and security chapters.

**Levels and prerequisites.** Level labels are a `Level` column in `docs/book-map.md`, and
prerequisites are one table per part on the same page. This is a deliberate scope compromise: a
`Before you start` box on all 54 chapter pages would add boilerplate without teaching anything. New
pages carry their own `Read` or prerequisites notes. Per-chapter boxes can be added later if the user
asks for them.

**Secrets and supply chain.** Added as a section in `docs/security/application-security.md`, because
the user asked for a section and RULESET section 2 forbids an unapproved chapter.

**Scope decisions.** Read replicas have a full section in Advanced Databases and a testing exercise in
Distributed Systems. Webhooks have a full recipe. Disaster recovery has a section in Deployment.
PII deletion has a section in Security. Contract tests and Testcontainers have short sections in
Testing Basics. No new chapter was added for any of them.

**Companion code.** `docs/companion-code.md` describes one folder per chapter but states plainly that
the folders are the agreed layout and are only linked once their examples compile. The book must not
claim a folder exists before it does.

**Verification.** Run `python -m mkdocs build --strict`, an internal link and anchor check, and an en
dash and em dash scan. Report only checks that actually ran. A rendered visual check requires opening
the built site in a browser, so do not claim one otherwise.

### Entry 35: Remove repository and feedback links

On 2026-12-03, the user asked to remove GitHub links and related footer material from the book, then
amend the first commit and deploy. Removed `repo_url`, `repo_name`, `edit_uri`, the
`content.action.edit` feature, the repository icon, both `extra.social` entries, the licence link and
the feedback link. The copyright line keeps the plain text `MIT licence` and the unofficial notice.
`site_url` stays because it is the canonical address of the published site, not a visible link.
