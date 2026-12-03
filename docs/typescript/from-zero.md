# TypeScript

## What are we learning?

TypeScript is JavaScript with a **type system** on top. A type system is a set of rules that
describes what kind of value each thing is allowed to hold, such as "this is text" or "this is a
list of numbers". You write the same JavaScript language, but you also describe the shape of your
data. A **compiler** (a program that reads source code and translates it into another form) checks
those descriptions and tells you about mistakes before you run the program.

Here is a first example. The `: string` is not part of JavaScript; it is a type label for the
compiler:

```ts
const city: string = 'Lisbon';
console.log(city);
```

This chapter starts from the beginning and goes much further than most introductions:

- how to install and compile TypeScript
- primitive, array, tuple and object types
- type aliases, interfaces, unions and intersections
- functions, overloads, classes and access modifiers
- generics and utility types
- narrowing, type guards and discriminated unions
- `any`, `unknown`, `never` and strict null checks
- decorators and the metadata NestJS depends on
- conditional, mapped and template literal types
- why TypeScript types do not validate HTTP requests at runtime

By the end you will be able to read a NestJS codebase without guessing what the types mean.

## Why does it exist?

JavaScript is flexible. That is useful in a small script and dangerous in a large application.

```js
function sendEmail(to, subject) {
  return mailer.send(to, subject);
}

sendEmail('ada@example.com'); // subject is undefined
```

JavaScript will not complain until the mail library fails at runtime (while the program is
running), possibly in production (the live environment users use), after
the user has waited. TypeScript catches the problem while you write:

```ts
function sendEmail(to: string, subject: string): Promise<void> {
  return mailer.send(to, subject);
}

sendEmail('ada@example.com');
// Error: Expected 2 arguments, but got 1.
```

Three benefits follow:

1. **Mistakes surface early.** Typos in property names, wrong argument counts and impossible states
   become editor errors.
2. **The editor understands your code.** Autocomplete, go to definition, rename and inline
   documentation work across the whole project.
3. **Types are documentation that cannot go stale.** A function signature tells the next developer
   exactly what it expects.

The cost is a build step and some extra syntax. For a backend that many people will maintain, the
trade is almost always worth it.

| Word | Plain-English meaning |
|---|---|
| **Type** | A description of what kind of value something holds. |
| **Annotation** | A label such as `: string` that tells the compiler the type. |
| **Inference** | The compiler working out a type without an annotation. |
| **Compile** | Translate TypeScript into JavaScript and report type errors. |
| **Generic** | A type that acts as a placeholder, filled in when the code is used. |
| **Decorator** | A function written with `@` that adds behaviour or information to code. |
| **Metadata** | Extra data about code, such as "this class handles users". |
| **Runtime** | The moment the compiled JavaScript is actually running. |

!!! note "TypeScript does not run in the browser or in Node.js"

    Browsers and Node.js execute JavaScript. TypeScript must be **compiled** into JavaScript first.
    Compiling means translating source code into another form; when the output is another
    high-level language, the step is also called **transpiling**. Most frameworks, including NestJS,
    do this for you during development and when building for production.

## Installation and setup

Install TypeScript inside your project as a development dependency:

```bash
mkdir ts-basics
cd ts-basics
npm init -y
npm install -D typescript
```

Check the version:

```bash
npx tsc --version
# Version 5.x.x
```

`npx tsc` runs the compiler installed in this project. Without `npx`, your terminal might find a
different global TypeScript version or find nothing at all.

### Create `tsconfig.json`

```bash
npx tsc --init
```

That command creates a configuration file with many commented options. For learning, replace it
with this smaller version:

```json title="tsconfig.json"
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "commonjs",
    "moduleResolution": "node",
    "rootDir": "src",
    "outDir": "dist",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true
  },
  "include": ["src"]
}
```

| Option | What it does |
|---|---|
| `target` | Which JavaScript version the compiler emits. `ES2023` supports modern syntax. |
| `module` | How imports become JavaScript. `commonjs` is common in Node.js backends. |
| `rootDir` | Where your source files live. |
| `outDir` | Where compiled JavaScript is written. |
| `strict` | Turns on a group of strict checks, including null safety. |
| `esModuleInterop` | Makes importing CommonJS packages behave like ES modules. |
| `skipLibCheck` | Skips type checking inside third-party declaration files, which speeds builds. |
| `experimentalDecorators` | Enables the legacy decorator syntax that NestJS uses. |
| `emitDecoratorMetadata` | Emits type metadata that NestJS dependency injection reads. |

!!! warning "Decorator options are not optional for NestJS"

    NestJS relies on `experimentalDecorators` and `emitDecoratorMetadata`. A project created by
    the NestJS CLI already sets them. If you create a `tsconfig.json` by hand and leave them out,
    decorators either fail to compile or dependency injection cannot determine what to inject.

### Compile and run

```ts title="src/index.ts"
const message: string = 'TypeScript is running';
console.log(message);
```

```bash
npx tsc
node dist/index.js
# TypeScript is running
```

During development, recompiling by hand is annoying. Two common options:

```bash
npx tsc --watch          # recompile on every save
npx tsx src/index.ts     # run TypeScript directly, no build folder
```

`tsx` is a development tool that compiles and runs TypeScript in one step. Install it with
`npm install -D tsx`. NestJS uses its own CLI and build pipeline, so you will rarely call `tsx`
inside a Nest project, but it is excellent for small experiments.

## Basic types

### Annotations and inference

An **annotation** is a type written after a name, such as `: string` in `let name: string`. It tells
the compiler what the variable is allowed to hold.

```ts
let username: string = 'Ada';
let age: number = 36;
let isActive: boolean = true;

let inferred = 'hello'; // inferred as string
```

**Type inference** means TypeScript figures out a type without an annotation. Prefer inference for
local variables and annotate function parameters and public return types.

### Primitives

A **primitive** is a basic value type that is not made of other values, such as text or a number.

```ts
const title: string = 'The NestJS Book';
const pages: number = 420;
const published: boolean = true;
const nothing: null = null;
const missing: undefined = undefined;
const big: bigint = 9007199254740993n;
```

### Arrays and tuples

An **array** is an ordered list of values of the same type. A **tuple** is an array with a fixed
length and a known type at each position.

```ts
const names: string[] = ['Ada', 'Grace'];
const scores: Array<number> = [10, 20];

const point: [number, number] = [10, 20];
const entry: [string, number] = ['Ada', 36];

// entry[0] = 5; // Error: Type 'number' is not assignable to type 'string'
```

### Objects

An **object type** describes named properties and the type of each one. The `?` marks a property as
optional, which means an object may leave it out.

```ts
const user: { id: number; name: string; active?: boolean } = {
  id: 1,
  name: 'Ada',
};
```

`id` and `name` are required, so the compiler reports an error if either is missing. `active` is
optional, so this object is valid without it. Inline object types are fine for small shapes. Once a
shape is reused, give it a name.

## Type aliases and interfaces

A **type alias** gives a name to any type. An **interface** describes the shape of an object and can
be extended.

```ts
type UserId = string;

interface User {
  id: UserId;
  name: string;
  email: string;
  active?: boolean;
  readonly createdAt: Date;
}

interface Admin extends User {
  permissions: string[];
}
```

```ts
const admin: Admin = {
  id: 'u_1',
  name: 'Ada',
  email: 'ada@example.com',
  createdAt: new Date(),
  permissions: ['users:read', 'users:write'],
};
```

### Interface or type alias?

Both let you give a reusable name to a type. The table is a rule of thumb, not a strict requirement:

| Use an interface when | Use a type alias when |
|---|---|
| Describing an object shape | Naming a union, tuple or primitive |
| You want declaration merging | You need conditional or mapped types |
| A class will implement it | The type is a composition of others |

For example, `User` is a named object shape, while `UserId` is a named primitive and `Role` can be a
union. **Declaration merging** means TypeScript can combine two interface declarations with the
same name. This is mainly useful when extending types provided by a library; most application code
does not need it.

```ts
interface User {
  id: string;
  name: string;
}

type Role = 'admin' | 'member';
type UserOrRole = User | Role;
```

In practice the difference rarely matters for ordinary object shapes. Pick one convention and stay
consistent. Many NestJS teams use interfaces for contracts and type aliases for unions.

### Optional and readonly properties

```ts
interface Config {
  readonly apiUrl: string;
  timeout?: number;
}

const config: Config = { apiUrl: 'https://api.example.com' };
config.timeout = 5000;     // allowed
// config.apiUrl = 'x';    // Error: cannot assign to a readonly property
```

`timeout?` may be absent, and it can still be assigned later. `readonly` means this TypeScript code
cannot assign a different value to `apiUrl` after the object is created. It is a compile-time promise,
not a runtime freeze, so untyped JavaScript could still change the object.

## Unions, intersections and literals

A **union** means "one of these types". The `|` symbol joins the allowed choices. Because a value
could be either choice, code must check which one it received before using a feature that belongs to
only one choice.

```ts
type Status = 'pending' | 'paid' | 'cancelled';
type Id = string | number;

function formatId(id: Id): string {
  return typeof id === 'number' ? id.toString() : id;
}
```

`formatId` accepts either a number or a string. `typeof id === 'number'` checks the actual value, so
TypeScript knows that `id` is a number in the first branch and a string in the other branch.

A **literal type** allows only specific values. Together with unions, it replaces many enums:

```ts
type Role = 'admin' | 'editor' | 'viewer';

function canEdit(role: Role): boolean {
  return role === 'admin' || role === 'editor';
}
```

A caller cannot pass `'owner'` by mistake because it is not one of the three allowed role names.
This is useful for roles, order states and options that should come from a known list.

An **intersection** means "all of these types at once". The `&` symbol combines their properties:

```ts
type Timestamps = { createdAt: Date; updatedAt: Date };
type User = { id: string; name: string } & Timestamps;

const user: User = {
  id: 'u1',
  name: 'Ada',
  createdAt: new Date(),
  updatedAt: new Date(),
};
```

The `User` value must contain the fields from both shapes. Intersections are useful when a shared set
of fields, such as timestamps, is added to several object types.

### Enums

An **enum** is a named set of allowed values grouped under one name. Instead of remembering that
an order can be `'PENDING'`, `'PAID'` or `'CANCELLED'`, you write `OrderStatus.Paid`.

```ts
enum OrderStatus {
  Pending = 'PENDING',
  Paid = 'PAID',
  Cancelled = 'CANCELLED',
}
```

Enums generate runtime code, can behave unexpectedly with numeric values, and are not part of the
ECMAScript standard (the official specification that defines JavaScript) in the same way. Modern
TypeScript code often prefers a union of string literals or a frozen object (an object that cannot
be changed):

```ts
const OrderStatus = {
  Pending: 'PENDING',
  Paid: 'PAID',
  Cancelled: 'CANCELLED',
} as const;
```

`as const` tells TypeScript to keep the exact values `'PENDING'`, `'PAID'` and `'CANCELLED'` instead
of widening them to the general type `string`.

```ts

type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];
```

This gives you a runtime list of values and a compile-time union from one definition. Use whichever
your project already uses; do not mix styles arbitrarily.

## Functions

A **function** groups a few steps under a name so you can reuse them. A **parameter** is an input the
function accepts, and the **return type** is the value it gives back. TypeScript lets you describe
both, which turns a vague function into a clear contract.

```ts
function add(a: number, b: number): number {
  return a + b;
}

const subtract = (a: number, b: number): number => a - b;

function greet(name: string, greeting = 'Hello'): string {
  return `${greeting}, ${name}`;
}
```

- `add` takes two numbers and returns a number. The `: number` after the parentheses is the return
  type.
- `subtract` is the same idea written as an **arrow function**. The `=>` separates the parameters
  from the body.
- `greet` has a default parameter. If the caller leaves out `greeting`, it becomes `'Hello'`.

TypeScript can infer return types, but writing them on exported functions makes the contract
explicit and prevents accidental changes. If someone later edits `add` to return a string, the
compiler reports the mismatch instead of letting the wrong value spread through the program.

### Optional and rest parameters

```ts
function invite(email: string, name?: string): void {
  console.log(name ?? email);
}

function sum(...values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
```

A `?` after a parameter name makes it optional, so `invite('ada@example.com')` is allowed. The `??`
operator means "use the left value unless it is `null` or `undefined`", so the function falls back to
the email when no name is given.

The `...values` syntax is a **rest parameter**. It collects any number of arguments into one array.
`sum(1, 2, 3)` produces `values = [1, 2, 3]`. `reduce` then walks over that array and combines the
items into one total, starting from `0`.

### Function types

```ts
type Handler = (request: string) => Promise<boolean>;

const handle: Handler = async (request) => request.length > 0;
```

`Handler` is a type that describes the shape of a function: it accepts a string and returns a promise
that resolves to a boolean. Any function with that shape can be stored in `handle`. This is useful
when you pass behaviour into another function, such as a route handler or a callback.

### Overloads

An **overload** describes several valid ways to call one function.

```ts
function format(value: string): string;
function format(value: number): string;
function format(value: string | number): string {
  return typeof value === 'number' ? value.toFixed(2) : value.trim();
}

format('  hi  '); // 'hi'
format(3.14159);  // '3.14'
// format(true);  // Error: no overload matches
```

The signatures are the public contract; the implementation must handle every case.

## Classes

A **class** is a template for creating objects that share data and behaviour. The data lives in
**fields**, and the behaviour lives in **methods**. A **constructor** is a special method that runs
when you create an instance with `new`.

```ts
class UserService {
  private users: string[] = [];

  constructor(private readonly prefix: string) {}

  add(name: string): void {
    this.users.push(`${this.prefix}${name}`);
  }

  all(): readonly string[] {
    return this.users;
  }
}

const service = new UserService('user_');
service.add('ada');
console.log(service.all()); // ['user_ada']
```

Read the class one piece at a time:

- `private users: string[] = []` declares a field named `users`. It starts as an empty array and can
  only be used inside this class.
- The constructor takes a `prefix` and stores it on the instance. `private readonly` is a shortcut
  that declares the field and assigns it in one line.
- `add` puts the prefix and the name together, then pushes the result into the array. `void` means
  the method does not return a useful value.
- `all` returns the array as `readonly string[]`, so callers can read it but cannot push into it.
- `new UserService('user_')` creates one object. `service` is that object, and `this` inside the
  methods refers to it.

### Access modifiers

| Modifier | Visible where |
|---|---|
| `public` | Everywhere (the default) |
| `protected` | The class and its subclasses |
| `private` | Only inside the class |
| `readonly` | Cannot be reassigned after construction |
| `#field` | A true private field, enforced at runtime |

The table is a summary. In practice:

- `public` is the default. Anyone can read or change the member.
- `private` is for details that belong only inside the class, such as the `users` array above.
- `protected` is like `private`, but subclasses can use the member too.
- `readonly` allows reading but not reassigning after construction.

```ts
class Counter {
  #count = 0;

  increment(): number {
    return ++this.#count;
  }
}
```

`private` is erased during compilation and only produces compile errors. `#` private fields also
prevent access at runtime, which matters when code is not written in TypeScript.

### Parameter properties

```ts
class Logger {
  constructor(private readonly serviceName: string) {}

  log(message: string): void {
    console.log(`[${this.serviceName}] ${message}`);
  }
}
```

Writing `private readonly serviceName` in the constructor both declares the field and assigns it.
NestJS uses this style constantly for injected dependencies.

### Inheritance and abstract classes

```ts
abstract class PaymentProvider {
  abstract charge(amountCents: number): Promise<string>;

  describe(): string {
    return `Provider: ${this.constructor.name}`;
  }
}

class StripeProvider extends PaymentProvider {
  async charge(amountCents: number): Promise<string> {
    return `charged ${amountCents} with stripe`;
  }
}

async function run() {
  const provider: PaymentProvider = new StripeProvider();
  console.log(await provider.charge(1000));
}

run();
```

An **abstract class** cannot be instantiated directly. It can contain implemented methods and
abstract methods that subclasses must provide. `PaymentProvider` defines the shared `describe`
method, while `StripeProvider` supplies the actual `charge` method. `extends` means `StripeProvider`
inherits from `PaymentProvider`.

`this.constructor.name` reads the name of the actual class at runtime, so the same `describe` method
prints `StripeProvider` for a Stripe instance without hard-coding the name.

### Implementing an interface

```ts
interface Notifier {
  send(to: string, message: string): Promise<void>;
}

class EmailNotifier implements Notifier {
  async send(to: string, message: string): Promise<void> {
    console.log(`Email to ${to}: ${message}`);
  }
}
```

An **interface** describes a contract: a set of members that a class promises to provide. `implements`
tells TypeScript to check that `EmailNotifier` really has a compatible `send` method.

A class can implement several interfaces. This is how the strategy pattern is often expressed in
NestJS: define a contract, then inject different implementations. A strategy pattern means several
classes follow the same interface and can be swapped without changing the code that uses them.

## Generics

Suppose you need a function that returns the first item of a list. You need it for a list of names,
a list of scores and a list of users. Without generics, you have two poor choices.

The first choice is to write the same logic again for every type:

```ts
function firstString(items: string[]): string | undefined {
  return items[0];
}

function firstNumber(items: number[]): number | undefined {
  return items[0];
}
```

This works, but the logic is duplicated. Every new type means another copy of the same three lines.

The second choice is to use `any`:

```ts
function first(items: any[]): any {
  return items[0];
}
```

Now there is one function, but the type information is gone. `first(['Ada'])` returns `any`, so the
compiler will not stop you from calling `first([1, 2]).toUpperCase()`, which crashes at runtime.

A **generic** solves both problems. It lets one function, interface or class work with many types
while remembering which type was used. The type is written as a **type parameter**, a placeholder
that the caller fills in. Think of a labelled storage box: the label says "whatever you put in comes
back out with the same type".

```ts
function first<T>(items: T[]): T | undefined {
  return items[0];
}

const name = first(['Ada', 'Grace']); // string | undefined
const score = first([10, 20]);        // number | undefined
```

Here is what each part means:

- `<T>` declares a type parameter named `T`. `T` is only a name. It is short for "type", but you
  could call it `Item` or `Element`. By convention, `T` is used for a general type, `K` for a key and
  `V` for a value.
- `items: T[]` means "an array whose items all have the type `T`".
- `T | undefined` means "a `T`, or `undefined` when the array is empty".
- When you call `first(['Ada', 'Grace'])`, TypeScript looks at the argument, sees an array of strings,
  and **infers** `T = string`. You do not have to write the type yourself.
- You can also choose it explicitly with `first<string>(['Ada', 'Grace'])`. This is useful when
  inference cannot work out the type you mean.

Why does this matter? The function is written once, but every call keeps its own precise type.
`name` is `string | undefined`, not `any`. If you later write `name.toUpperCase()`, TypeScript asks
you to handle the `undefined` case first. The compiler is helping you avoid a real crash.

Without the generic, the function would have to return `any` or `string | number`, losing the
connection between the input type and the output type.

### Generic interfaces and classes

An interface can also take a type parameter. A `Page<T>` describes one page of results, where the
items can be anything: users, products or orders. The `T` keeps the item type connected to the page.

```ts
type User = { id: string; name: string };

interface Page<T> {
  items: T[];
  total: number;
  page: number;
}

const users: Page<User> = {
  items: [{ id: '1', name: 'Ada' }],
  total: 1,
  page: 1,
};

const names: Page<string> = {
  items: ['Ada', 'Grace'],
  total: 2,
  page: 1,
};
```

`Page<User>` replaces every `T` with `User`, so `items` must be a `User[]`. `Page<string>` produces a
separate, equally safe shape. You write the page structure once and reuse it for every kind of list.

A generic class works the same way. Here `Box<T>` stores one value of type `T`:

```ts
class Box<T> {
  constructor(public value: T) {}

  get(): T {
    return this.value;
  }
}

const textBox = new Box('hello');   // Box<string>
const numberBox = new Box(42);      // Box<number>
```

TypeScript infers `T` from the constructor argument. `textBox.get()` returns `string`, and
`numberBox.get()` returns `number`. One class, two precise uses.

The `Repository` interface below has two type parameters. `T` is the thing being stored, and `Id` is
the type of its identifier. The `= string` part is a **default type parameter**, explained in its own
section below.

```ts
interface Repository<T, Id = string> {
  findById(id: Id): Promise<T | null>;
  save(entity: T): Promise<T>;
}
```

### Constraints: `keyof`, `extends` and `T[K]`

Before constraints make sense, you need three smaller ideas.

**`keyof`** takes an object type and produces a union of its property names:

```ts
type User = { id: string; name: string; email: string };
type UserKey = keyof User; // 'id' | 'name' | 'email'
```

This is useful when a function should accept only property names that actually exist on an object.

**`extends`** in a generic constraint does not mean class inheritance. It means "must be assignable
to" or "must satisfy". `K extends keyof T` means "K must be one of the keys of T".

**`T[K]`** is an **indexed access type**. It means "the type of the property named K on the type T".
If `T` is `User` and `K` is `'name'`, then `T[K]` is `string`.

Now the function makes sense:

```ts
function pluck<T, K extends keyof T>(items: T[], key: K): T[K][] {
  return items.map((item) => item[key]);
}

const users = [
  { id: '1', name: 'Ada' },
  { id: '2', name: 'Grace' },
];

const names = pluck(users, 'name'); // string[]
// pluck(users, 'age');             // Error: 'age' is not a key of the element
```

Read the signature from left to right:

- `<T, K extends keyof T>` declares two type parameters. `T` is the item type. `K` is a property name
  that must belong to `T`.
- `items: T[]` is the array to read from.
- `key: K` is the property to read. Because of the constraint, `'age'` is rejected before the program
  runs.
- `T[K][]` is an array of the values found at that property. When `K` is `'name'`, the result is
  `string[]`.

The call `pluck(users, 'name')` lets TypeScript infer `T` from `users` and `K` from `'name'`. You get
a precise `string[]` without a cast and without `any`.

In a real project, this pattern appears in safe sorting, filtering and serialization helpers. A
function can accept a field name and return the matching value type, instead of accepting any string
and failing later.

### Default type parameters

A **default type parameter** is a fallback used when the caller does not supply a type. It is written
with `=` after the parameter name, as in `<T = unknown>`.

```ts
class ApiResponse<T = unknown> {
  constructor(
    public data?: T,
    public success = true,
  ) {}
}

const known = new ApiResponse({ id: 1, name: 'Ada' }); // ApiResponse<{ id: number; name: string }>
const empty = new ApiResponse();                      // ApiResponse<unknown>
```

When the argument makes the type obvious, TypeScript infers it. When it cannot, the default `unknown`
is used. `unknown` is safer than `any` because you must check the value before using it.

Defaults are useful in libraries and base classes where most callers can rely on a sensible type, but
a few need to choose their own. They keep simple calls simple without removing type safety.

## Utility types

A **utility type** is a built-in generic type that takes an existing type and produces a new one. You
do not have to write the transformation yourself. TypeScript ships with the common ones, and each
one answers a practical question such as "how do I make every field optional?" or "how do I hide a
password field?".

Start with one model. Every example below derives from it, so you can see exactly what changes:

```ts
interface User {
  id: string;
  name: string;
  email: string;
  password: string;
}
```

### `Partial<T>`: make every property optional

```ts
type PartialUser = Partial<User>;

// Before: every property is required.
// { id: string; name: string; email: string; password: string }

// After: every property is optional.
// { id?: string; name?: string; email?: string; password?: string }
```

The `?` means the property may be missing. Use `Partial` for an update request where the client sends
only the fields that changed. It is not a good type for a create request, because a create request
should normally require the important fields.

### `Required<T>`: make every property required

```ts
type RequiredUser = Required<PartialUser>;

// After: every property is required again.
// { id: string; name: string; email: string; password: string }
```

This is the opposite of `Partial`. It is useful when a configuration object starts with optional
values but a later step needs all of them to be present.

### `Readonly<T>`: prevent reassignment

```ts
type ReadonlyUser = Readonly<User>;

// Before: { id: string; name: string; email: string; password: string }
// After:  { readonly id: string; readonly name: string; ... }

const user: ReadonlyUser = {
  id: '1',
  name: 'Ada',
  email: 'ada@example.com',
  password: 'secret',
};

// user.name = 'Grace'; // Error: cannot assign to a read-only property
```

`Readonly` is a compile-time promise. It stops your TypeScript code from reassigning properties, but
it does not freeze the object at runtime. JavaScript code that ignores the types can still change it.

### `Pick<T, K>`: keep only chosen properties

```ts
type UserPreview = Pick<User, 'id' | 'name'>;

// After:
// { id: string; name: string }
```

The second type parameter is a union of property names. `Pick` is useful for list screens, dropdowns
and small summaries that should not carry every field.

### `Omit<T, K>`: remove chosen properties

```ts
type PublicUser = Omit<User, 'password'>;

// After:
// { id: string; name: string; email: string }
```

This is the most useful utility type in backend development. A database model often contains a
hashed password (a scrambled value that still must stay secret), an internal flag or an audit field
(a field that records who changed something). `Omit` lets you keep one source of truth and
derive a safe public shape without repeating the other fields by hand. If you later add a field to
`User`, `PublicUser` receives it automatically unless you also omit it.

### `Record<K, V>`: build an object map

```ts
type UserMap = Record<string, User>;

const usersById: UserMap = {
  '1': { id: '1', name: 'Ada', email: 'ada@example.com', password: 'secret' },
};
```

`Record<string, User>` means "an object whose keys are strings and whose values are `User` objects".
It is useful for lookup tables, caches (fast temporary storage) and grouped results. You can also
restrict the keys:

```ts
type Role = 'admin' | 'editor' | 'viewer';
type PermissionsByRole = Record<Role, string[]>;

const permissions: PermissionsByRole = {
  admin: ['read', 'write', 'delete'],
  editor: ['read', 'write'],
  viewer: ['read'],
};
```

Now the compiler rejects a missing role or a misspelled key.

### `Exclude<T, U>` and `Extract<T, U>`: filter a union

```ts
type Status = 'draft' | 'published' | 'archived';

type EditableStatus = Exclude<Status, 'archived'>;
// 'draft' | 'published'

type FinalStatus = Extract<Status, 'published' | 'archived'>;
// 'published' | 'archived'
```

`Exclude` removes members of a union. `Extract` keeps only the members that match. Both are useful
when different parts of an application are allowed to see different states.

### `NonNullable<T>`: remove `null` and `undefined`

```ts
type MaybeName = string | null | undefined;
type Name = NonNullable<MaybeName>; // string
```

Use this when a value has already been checked but TypeScript still remembers the possibility of
`null`. Prefer an explicit check first; `NonNullable` should describe a fact you have proved, not hide
a check you skipped.

### `ReturnType<F>` and `Parameters<F>`: inspect a function

```ts
function add(a: number, b: number): number {
  return a + b;
}

type Result = ReturnType<typeof add>; // number
type Args = Parameters<typeof add>;   // [number, number]
```

`ReturnType` extracts what a function returns. `Parameters` extracts its parameter types as a tuple.
These are helpful when you wrap a function and want the wrapper to stay in sync with the original
without copying its types by hand.

### `Awaited<T>`: unwrap a promise

```ts
type UserPromise = Promise<User>;
type ResolvedUser = Awaited<UserPromise>; // User
```

`Awaited` gives you the type a promise resolves to when it finishes successfully. It is useful when a
function returns a promise and you need to describe the value after `await`.

| Utility | Result | When to use it |
|---|---|---|
| `Partial<T>` | All properties optional | Update requests, forms with optional fields |
| `Required<T>` | All properties required | Configuration that must be complete |
| `Readonly<T>` | All properties readonly | Values that must not be reassigned |
| `Pick<T, K>` | Only the listed properties | Summaries and public views |
| `Omit<T, K>` | All properties except the listed ones | Hiding secrets or internal fields |
| `Record<K, V>` | An object with keys of type K and values of type V | Lookup tables and maps |
| `Exclude<T, U>` | Removes members of a union | Removing forbidden states |
| `Extract<T, U>` | Keeps only members of a union | Keeping allowed states |
| `NonNullable<T>` | Removes `null` and `undefined` | Describing a checked value |
| `ReturnType<F>` | The return type of a function type | Wrapping functions |
| `Parameters<F>` | A tuple of a function's parameters | Forwarding arguments |
| `Awaited<T>` | The resolved type of a promise | Describing awaited values |

These types combine well. A backend often derives several shapes from one model:

```ts
type PublicUser = Omit<User, 'password'>;
type CreateUserInput = Omit<User, 'id' | 'password'>;
type UpdateUserInput = Partial<Pick<User, 'name' | 'email'>>;
```

Read the last line from the inside out: `Pick` chooses `name` and `email`, then `Partial` makes both
optional. The result allows `{ name: 'Ada' }`, `{ email: 'ada@example.com' }` or both, but never an
`id` or a `password`. This is exactly the shape a `PATCH /users/:id` request needs.

Utility types are generic types, not compiler magic. You can write your own when the built-in ones do
not express your rule:

```ts
type Nullable<T> = T | null;

const name: Nullable<string> = null;
```

## `keyof`, `typeof` and indexed access

These three tools appear together often, so it helps to separate them.

**`keyof`** takes an object type and gives you its property names as a union. You met it in the
generics section; here it is on a plain type:

```ts
type User = { id: string; name: string };
type UserKey = keyof User; // 'id' | 'name'
```

**`typeof` in a type position** asks for the type of a value that already exists at runtime:

```ts
const user = { id: '1', name: 'Ada' };

type UserType = typeof user; // { id: string; name: string }
```

This is different from the `typeof` operator in an expression, which returns a string such as
`'string'` or `'object'`. The same keyword does two different jobs depending on where it appears.

**`keyof typeof`** combines them: first get the type of the value, then get its property names.

```ts
const user = { id: '1', name: 'Ada' };

type UserKeys = keyof typeof user; // 'id' | 'name'
```

**Indexed access** uses brackets to read the type of one property:

```ts
type NameType = (typeof user)['name']; // string
```

`T[K]` is the generic form. It means "the type of the property K on T". This is how a function can
return the exact type of the field you asked for, instead of a broad union.

```ts
function getValue<T, K extends keyof T>(obj: T, key: K): T[K] {
  return obj[key];
}

const user = { id: '1', name: 'Ada' };

const id = getValue(user, 'id');     // string
const name = getValue(user, 'name'); // string
```

The constraint `K extends keyof T` rejects a key that does not exist. The return type `T[K]` changes
with the key. If `user` also had `age: number`, then `getValue(user, 'age')` would return `number`.
This pattern is used in typed configuration readers, form libraries, database helpers and anywhere a
field name is passed as a string.

!!! tip "Use `keyof typeof` for constant objects"

    When you define a set of values as a plain object, `keyof typeof values` gives you the allowed
    keys. This is a common alternative to an enum:

    ```ts
    const OrderStatus = {
      Pending: 'PENDING',
      Paid: 'PAID',
    } as const;

    type OrderStatusKey = keyof typeof OrderStatus; // 'Pending' | 'Paid'
    ```

## Narrowing and type guards

**Narrowing** means using a runtime check to prove that a value has a more specific type. A **type
guard** is the check or function that performs that narrowing. A union needs to be narrowed before
you can use members safely.

```ts
type Shape =
  | { kind: 'circle'; radius: number }
  | { kind: 'square'; side: number };

function area(shape: Shape): number {
  if (shape.kind === 'circle') {
    return Math.PI * shape.radius ** 2;
  }
  return shape.side ** 2;
}
```

This pattern is called a **discriminated union**: every member has a shared field (`kind`) with a
literal value that identifies which member it is.

TypeScript understands several narrowing tools:

```ts
function describe(value: string | number | Date): string {
  if (typeof value === 'string') return value.toUpperCase();
  if (typeof value === 'number') return value.toFixed(2);
  if (value instanceof Date) return value.toISOString();
  return 'unknown';
}
```

The `in` operator narrows object unions:

```ts
type Admin = { permissions: string[] };
type Customer = { orders: number[] };

function describeUser(user: Admin | Customer): string {
  if ('permissions' in user) return `admin with ${user.permissions.length} permissions`;
  return `customer with ${user.orders.length} orders`;
}
```

### Custom type guards

```ts
interface Cat { meow(): void }
interface Dog { bark(): void }

function isCat(animal: Cat | Dog): animal is Cat {
  return 'meow' in animal;
}
```

The return type `animal is Cat` is a **type predicate**. It tells the compiler that a `true` result
narrows the argument.

!!! warning "Type guards are promises, not checks"

    Writing `animal is Cat` does not verify anything. Your function body must actually check. A
    wrong guard silently lies to the compiler and moves the failure to runtime.

## `unknown` versus `any`

`any` disables type checking. `unknown` accepts any value but requires a check before use.

```ts
function parse(input: any) {
  return input.toUpperCase(); // no error, may crash at runtime
}

function parseSafely(input: unknown) {
  if (typeof input !== 'string') {
    throw new Error('Expected a string');
  }
  return input.toUpperCase(); // narrowed to string
}
```

Rules worth adopting:

- Use `unknown` for data from outside your program: JSON, environment variables, API responses.
- Use `any` only when migrating old code or fighting a badly typed library, and isolate it.
- Enable `noImplicitAny` (part of `strict`) so untyped parameters are not silently `any`.

## `never`

`never` is the type of values that cannot exist. It appears in two useful places:

1. A function that always throws or never returns.
2. An exhaustive check.

```ts
function fail(message: string): never {
  throw new Error(message);
}

type PaymentState = 'pending' | 'paid' | 'failed';

function assertNever(value: never): never {
  throw new Error(`Unhandled state: ${String(value)}`);
}

function describeState(state: PaymentState): string {
  switch (state) {
    case 'pending': return 'waiting';
    case 'paid': return 'complete';
    case 'failed': return 'error';
    default: return assertNever(state);
  }
}
```

If you later add `'refunded'` to `PaymentState`, the compiler complains that `assertNever` received a
value it cannot handle. That is exactly what you want.

## Null safety

With `strictNullChecks` enabled (through `strict`), `null` and `undefined` are separate types and
must be handled.

```ts
function findUser(id: string): User | null {
  return id === '1' ? { id, name: 'Ada' } : null;
}

const user = findUser('1');
// console.log(user.name); // Error: 'user' is possibly 'null'

if (user) {
  console.log(user.name); // safe
}
```

The `!` operator removes `null` and `undefined` from a type:

```ts
console.log(user!.name);
```

Use it only when you genuinely know more than the compiler. In backend code, `!` is often a sign
that the code should handle the missing case instead.

## Type inference

TypeScript infers types from values, return statements and context. Good inference keeps code
readable without annotations everywhere.

```ts
const statuses = ['pending', 'paid']; // string[] by default

const statusesLiteral = ['pending', 'paid'] as const;
// readonly ['pending', 'paid']
```

`as const` keeps the exact literal values and marks the array as readonly, so it cannot be changed
later. Without it, TypeScript widens the values to the general type `string[]`.

The `satisfies` operator checks a value against a type without widening its inferred type:

```ts
type Config = Record<string, string | number>;

const config = {
  port: 3000,
  host: 'localhost',
} satisfies Config;

// config.port is number, not string | number
```

## Modules and namespaces

TypeScript uses the same module syntax as modern JavaScript:

```ts title="src/user.ts"
export interface User {
  id: string;
  name: string;
}

export function displayName(user: User): string {
  return user.name.trim();
}
```

```ts title="src/index.ts"
import { displayName, type User } from './user';

const user: User = { id: '1', name: ' Ada ' };
console.log(displayName(user)); // Ada
```

The `type` keyword in the import makes it explicit that `User` exists only at compile time.

A **namespace** is an older TypeScript construct for grouping code. Prefer ES modules. Namespaces
survive mainly in declaration files and legacy code.

## Decorators

A **decorator** is a function that attaches behaviour or metadata to a class, method, property or
parameter. **Metadata** means extra data about the code itself, such as "this class handles the
`/users` path". The decorator does not run the method; it records information that a framework can
read later.

Decorators are the syntax that makes NestJS readable. This is a shape sketch rather than a complete
NestJS project; [Chapter 08](../nestjs/controllers.md) builds a runnable version with every import and file in place:

```ts
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.usersService.findOne(id);
  }
}
```

Before NestJS can make sense of that, you need to understand what the `@` syntax does.

### Enabling decorators

Legacy decorators require:

```json
{
  "compilerOptions": {
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true
  }
}
```

TypeScript 5 also supports the newer standard decorators, but frameworks such as NestJS and Angular
still rely on the legacy behaviour and metadata. Use the settings above for NestJS projects.

### A class decorator

```ts
function Entity(tableName: string) {
  return function (constructor: Function) {
    console.log(`Entity ${constructor.name} maps to ${tableName}`);
  };
}

@Entity('users')
class UserEntity {}
// Entity UserEntity maps to users
```

A class decorator receives the constructor function. The factory function (`Entity('users')`) lets
you pass arguments.

### A method decorator

A **method decorator** receives information about the class method and can change how that method
works. This example saves the original function, replaces it with a wrapper that logs the method name
and arguments, then calls the original with the same `this` value and arguments.

```ts
function Log(
  target: object,
  propertyKey: string,
  descriptor: PropertyDescriptor,
) {
  const original = descriptor.value;

  descriptor.value = function (this: unknown, ...args: unknown[]) {
    console.log(`Calling ${propertyKey} with`, args);
    return original.apply(this, args);
  };
}

class Calculator {
  @Log
  add(a: number, b: number): number {
    return a + b;
  }
}

new Calculator().add(2, 3);
// Calling add with [2, 3]
```

The decorator wraps the method. NestJS uses the same mechanism for guards, interceptors and pipes,
although its internals are more sophisticated.

### Metadata with `reflect-metadata`

NestJS reads metadata to know which routes exist and which dependencies to inject.

```bash
npm install reflect-metadata
```

```ts title="src/meta.ts"
import 'reflect-metadata';

function Role(role: string) {
  return function (target: object) {
    Reflect.defineMetadata('role', role, target);
  };
}

@Role('admin')
class AdminController {}

console.log(Reflect.getMetadata('role', AdminController)); // admin
```

With `emitDecoratorMetadata`, TypeScript can also emit runtime metadata describing the constructor
parameter types of a decorated class. This is one way NestJS can learn which class to provide for a
constructor dependency. The miniature decorator below only activates metadata generation for the
example; real NestJS uses its own `@Injectable()` and `@Controller()` decorators:

```ts
class UsersService {}

function Controller() {
  return (target: Function) => {};
}

@Controller()
class UsersController {
  constructor(private readonly usersService: UsersService) {}
}
```

At **runtime** (when the compiled JavaScript is running),
`Reflect.getMetadata('design:paramtypes', UsersController)` contains `[UsersService]`.
That is how NestJS can inject the right provider without you naming it again. The type annotation
becomes runtime information.

!!! note "Only classes survive as metadata"

    `design:paramtypes` records classes and built-in types. An interface is erased, so it cannot be
    used as an injection token. When you want to inject an implementation behind an interface,
    NestJS uses a string or symbol token with `@Inject('TOKEN')`.
    [Chapter 10](../nestjs/providers.md) covers this.

## Advanced types

### Conditional types

A **conditional type** chooses one type or another based on a check, like an `if` statement for
types. The syntax is `A extends B ? X : Y`: if `A` fits `B`, use `X`; otherwise use `Y`.

```ts
type IsString<T> = T extends string ? true : false;

type A = IsString<'hello'>; // true
type B = IsString<42>;      // false
```

Here `T` is checked against `string`. A string type produces `true`; a number produces `false`. This
is useful when building a reusable library helper whose result type should change based on its input
type. Most everyday application code does not need custom conditional types.

Conditional types can **distribute** over a union, meaning TypeScript checks each union member
separately:

```ts
type ToArray<T> = T extends unknown ? T[] : never;
type Result = ToArray<string | number>; // string[] | number[]
```

It checks `string`, producing `string[]`, then `number`, producing `number[]`, and combines the
results. This differs from `(string | number)[]`, which is one array that may mix strings and
numbers.

### The `infer` keyword

```ts
type UnwrapPromise<T> = T extends Promise<infer Value> ? Value : T;

type User = UnwrapPromise<Promise<{ id: string }>>;
// { id: string }
```

`infer` asks TypeScript to discover a type inside a larger type. In this example, it looks inside
`Promise<...>`, names the discovered type `Value`, and returns it. The result is the value type that
arrives after the promise completes. This is how utilities such as `ReturnType` and `Awaited` can
extract types without hard-coding them.

### Mapped types

A **mapped type** creates a new type by visiting the properties of an existing type and changing
each one in the same way. The `[K in keyof T]` part visits each property name, and `T[K]` reads that
property's type.

```ts
type Nullable<T> = {
  [K in keyof T]: T[K] | null;
};

type User = { id: string; name: string };
type MaybeUser = Nullable<User>;
// { id: string | null; name: string | null }
```

For `User`, the mapped type visits `id` and `name`. It keeps each original type and adds `null` as an
allowed value. Mapped types are useful for reusable transformations, and TypeScript's `Partial` and
`Readonly` are familiar examples of this idea.

You can also add or remove property modifiers. A modifier is a property rule such as `readonly` or
optional `?`:

```ts
type Mutable<T> = {
  -readonly [K in keyof T]: T[K];
};
```

The minus sign removes `readonly` from every property. This changes what the compiler allows, not
whether the object is physically frozen at runtime.

### Template literal types

A **template literal type** builds a new string type from other string types, using the same
backtick syntax as a JavaScript template literal. When either part is a union, TypeScript creates all
valid combinations.

```ts
type EventName = 'user' | 'order';
type Action = 'created' | 'deleted';

type EventKey = `${EventName}:${Action}`;
// 'user:created' | 'user:deleted' | 'order:created' | 'order:deleted'
```

For example, `'user:created'` is allowed but `'user:updated'` is not, because `updated` is not in the
`Action` union. This is useful for type-safe event names and route builders. It cannot validate an
arbitrary string sent over HTTP at runtime; runtime validation needs actual code.

### Branded types

A **branded type** distinguishes values that have the same basic shape but different meanings. A
user ID and a product ID may both be strings, but passing one where the other is expected is a bug.

```ts
type UserId = string & { readonly __brand: 'UserId' };

function toUserId(value: string): UserId {
  return value as UserId;
}

function findUser(id: UserId) {
  return { id };
}

const raw = 'abc';
// findUser(raw);            // Error: string is not UserId
findUser(toUserId(raw));     // works
```

The intersection gives `UserId` the ordinary string features plus a marker that makes it a distinct
type. `toUserId` is the deliberate conversion point. In a real project, validate the incoming string
before branding it, because `as UserId` is only a promise to the compiler and performs no runtime
check. The brand exists only in the type system.

## Declaration files

A **declaration file** (`.d.ts`) describes the types of JavaScript code that has no TypeScript
source. It tells the compiler what functions and values a JavaScript package provides, without
changing that package. Packages often ship these files. If a package has no types, you may need to
install a community type package such as `@types/package-name` or write a small declaration:

```ts title="src/types/legacy-lib.d.ts"
declare module 'legacy-lib' {
  export function parse(input: string): Record<string, unknown>;
}
```

This declaration tells TypeScript that `legacy-lib` exports a `parse` function that takes a string
and returns an object with string keys and values that still need checking. It is a contract for the
compiler, not a runtime implementation. Do not edit declaration files inside `node_modules`; they
are replaced on the next install.

## Runtime versus compile time

This is the most important section in the chapter for backend developers.

TypeScript types exist **only while compiling**. They are erased from the JavaScript that runs. That
has consequences:

```ts
interface CreateUserDto {
  email: string;
  age: number;
}
```

`CreateUserDto` does not exist at runtime. The HTTP request body is just JSON. A client can send:

```json
{ "email": "not-an-email", "age": "forever" }
```

TypeScript cannot stop this, because the JSON arrives after compilation. The type annotation on a
controller parameter is a promise about the shape of the data, not a check.

```ts
// This compiles but does not validate anything.
function createUser(body: CreateUserDto) {
  return body;
}
```

To validate at runtime you need code that still exists at runtime:

- a **class** with validation decorators (`class-validator`), used by NestJS `ValidationPipe`
- a schema library such as Zod, Joi or Yup
- manual checks

```ts
import { IsEmail, IsInt, Min } from 'class-validator';

export class CreateUserDto {
  @IsEmail()
  email: string;

  @IsInt()
  @Min(13)
  age: number;
}
```

The class and its decorators survive compilation. NestJS can inspect them and reject invalid
requests before your handler runs. [Chapter 12](../nestjs/validation.md) covers this in detail.

!!! danger "Types are not security"

    Never treat a TypeScript annotation as input validation. Every value that crosses a trust
    boundary (HTTP, message queues, files, environment variables, third-party APIs) must be checked
    at runtime.

## Common mistakes

- Using `any` to silence an error instead of understanding it.
- Writing `strict: false` because strict null checks are inconvenient.
- Forgetting `experimentalDecorators` and wondering why NestJS syntax fails.
- Assuming an interface exists at runtime for dependency injection.
- Using `as` to force a type instead of narrowing it safely.
- Making every property optional so the compiler stops complaining.
- Adding generics that no caller needs.
- Declaring types for variables that could be inferred.
- Confusing `unknown` (safe) with `any` (unchecked).

## Best practices

- Enable `strict` from day one. Retrofitting it into a large codebase is painful.
- Annotate function parameters and exported return types; let locals infer.
- Derive input types from one source of truth with `Pick`, `Omit` and `Partial`.
- Prefer unions of literals over enums unless the project already uses enums.
- Keep `any` at the boundary and convert it to a real type immediately.
- Validate everything at runtime, then rely on types inside the application.
- Use `satisfies` for configuration objects so you keep precise types.
- Avoid deep conditional types in application code; they belong in shared utilities.

## Practice

!!! example "Exercise 5.1: Model a task"

    Create an interface `Task` with `id`, `title`, `completed`, an optional `dueDate` and a
    `priority` that can only be `'low'`, `'medium'` or `'high'`. Then write a function that returns
    only the task titles that are not completed.

<details>
<summary>Solution</summary>

```ts
type Priority = 'low' | 'medium' | 'high';

interface Task {
  id: string;
  title: string;
  completed: boolean;
  dueDate?: Date;
  priority: Priority;
}

function openTitles(tasks: Task[]): string[] {
  return tasks.filter((task) => !task.completed).map((task) => task.title);
}
```

</details>

!!! example "Exercise 5.2: Exhaustive states"

    Create a discriminated union for `RequestState` with `idle`, `loading`, `success` (with data) and
    `error` (with message). Write a function that returns a readable string for every state, using
    `assertNever` so a new state cannot be forgotten.

<details>
<summary>Solution</summary>

```ts
type RequestState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; message: string };

function assertNever(value: never): never {
  throw new Error(`Unhandled state: ${JSON.stringify(value)}`);
}

function describe<T>(state: RequestState<T>): string {
  switch (state.status) {
    case 'idle': return 'Not started';
    case 'loading': return 'Loading';
    case 'success': return `Loaded ${JSON.stringify(state.data)}`;
    case 'error': return `Failed: ${state.message}`;
    default: return assertNever(state);
  }
}
```

</details>

!!! example "Exercise 5.3: A generic result type"

    Build a `Result<T>` type with a success case and a failure case, and a function `unwrap` that
    returns the value or throws. Use a discriminated union.

<details>
<summary>Solution</summary>

```ts
type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

console.log(unwrap({ ok: true, value: 42 })); // 42
```

</details>

## Summary

- TypeScript adds a compile-time type system to JavaScript and compiles down to JavaScript.
- Use `strict` mode, annotate boundaries, and let local variables infer.
- Interfaces and type aliases name shapes; unions and literals describe allowed values.
- Generics preserve relationships between types; utility types derive new types from existing ones.
- Narrow unions with `typeof`, `in`, `instanceof` and custom type predicates.
- `unknown` is safe; `any` disables the safety net; `never` proves impossible or exhaustive code.
- Decorators attach behavior and metadata; NestJS reads that metadata to build its application.
- Types are erased at runtime, so runtime validation is always required.

## Related chapters

- Previous: [JavaScript](../javascript/fundamentals.md)
- Next: [NestJS Intro](../nestjs/introduction.md): build your first application with
  the framework.
- Later: [Validation](../nestjs/validation.md): turn these type ideas
  into runtime checks.
