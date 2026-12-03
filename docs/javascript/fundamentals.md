# JavaScript

## What are we learning?

JavaScript is the language that runs both in browsers and, through Node.js, on servers. This chapter
teaches the parts of the language you will use every day in a NestJS application:

- values, variables and types
- strings, numbers, arrays and objects
- functions, arrow functions and scope
- conditions and loops
- modules, imports and exports
- classes and prototypes
- promises, `async` and `await`
- the event loop, which explains why JavaScript can wait without freezing

If you have never programmed before, read this chapter slowly and type every example. If you already
know JavaScript, use it as a review and pay extra attention to promises and the event loop, because
backend code depends on them constantly.

## Why does it exist?

Every program needs a way to:

1. Store values.
2. Make decisions.
3. Repeat work.
4. Group related code.
5. Communicate with the outside world, which takes time.

JavaScript provides all five. Its unusual feature is how it handles waiting. A server may need to
wait for a database, a file or another API. Instead of stopping the whole program while waiting,
JavaScript registers a callback (a function it should run later, when the work finishes) and
continues with other work. That design is the reason a single
Node.js process can serve thousands of requests, and it is the reason `async` and `await` appear on
nearly every page of a NestJS codebase.

## Running JavaScript

The fastest way to experiment is the Node.js REPL (Read, Evaluate, Print, Loop). A REPL is an
interactive prompt: you type one expression, press Enter, and immediately see its value.

```bash
node
```

```text
> 2 + 3
5
> 'hello'.toUpperCase()
'HELLO'
> .exit
```

For anything longer, create a file:

```js title="hello.js"
const name = 'Ada';
console.log(`Hello, ${name}!`);
```

```bash
node hello.js
# Hello, Ada!
```

!!! note "The examples in this chapter"

    Every example can be pasted into a file and run with `node filename.js`. Examples that use
    `import` need either the `.mjs` extension or `"type": "module"` in `package.json`. This is
    explained in the modules section.

## Values and variables

A **value** is a piece of data: a number, a word, a list. A **variable** is a name that points to a
value.

```js
const city = 'Lisbon';
let temperature = 21;
temperature = 23;

var oldStyle = 'avoid this';
```

| Keyword | Can be reassigned? | Scope | Use it? |
|---|---|---|---|
| `const` | No | Block | Default choice |
| `let` | Yes | Block | When the value changes |
| `var` | Yes | Function | Avoid in new code |

`const` does **not** make an object immutable (unable to be changed). It only prevents the variable
from pointing at a different value:

```js
const user = { name: 'Ada' };
user.name = 'Grace';   // allowed: the object changes
// user = {};          // TypeError: assignment to constant variable
```

A **block** is anything between `{` and `}`. A variable declared with `let` or `const` only exists
inside its block.

```js
if (true) {
  const secret = 'inside';
  console.log(secret); // inside
}
// console.log(secret); // ReferenceError: secret is not defined
```

## Types

A **type** is a category of value that behaves in a certain way, such as text, numbers or lists.
JavaScript has **primitive** values and **objects**. A primitive is a single, simple value that is
not made of other values. The primitives are:

| Type | Examples | Notes |
|---|---|---|
| `string` | `'hello'`, `"hello"`, `` `hello` `` | Text. |
| `number` | `42`, `-3.14`, `NaN`, `Infinity` | One type for integers and decimals. |
| `bigint` | `9007199254740993n` | Very large integers. |
| `boolean` | `true`, `false` | Logic. |
| `undefined` | `undefined` | A variable that has no value yet. |
| `null` | `null` | An intentional "no value". |
| `symbol` | `Symbol('id')` | Unique identifiers. |

Everything else is an **object**: a value that groups data and behaviour. Arrays, functions, dates
and plain objects are all objects.

```js
console.log(typeof 'hello');   // string
console.log(typeof 42);        // number
console.log(typeof true);      // boolean
console.log(typeof undefined); // undefined
console.log(typeof null);      // object (a historical bug, not a useful fact)
```

### `null` versus `undefined`

- `undefined` usually means "not set": a missing property, a function with no `return`, a parameter
  that was not passed.
- `null` usually means "deliberately empty": the database has no value for this field.

Treat the difference as a signal about intent. Do not mix them randomly.

### Numbers have limits

```js
console.log(0.1 + 0.2);        // 0.30000000000000004
console.log(Number.isInteger(4.5)); // false
console.log(Number('42'));     // 42
console.log(parseInt('42px')); // 42
console.log(1 / 0);            // Infinity
console.log(Number.NaN);       // NaN
```

**Floating point** means storing decimals in a fixed amount of binary space, which makes some values
approximate. Never store money as a float. Store cents as integers, or use a decimal library. This
becomes important in the database chapters.

`NaN` means "Not a Number". It is the result of invalid numeric work, such as `Number('abc')`. It is
also a number according to `typeof`, which is another JavaScript quirk.

### Strings

```js
const first = 'Ada';
const last = 'Lovelace';

const full = first + ' ' + last;
const greeting = `Hello, ${full}!`;       // template literal
const shout = greeting.toUpperCase();     // HELLO, ADA LOVELACE!
const parts = full.split(' ');            // ['Ada', 'Lovelace']
const trimmed = '  padded  '.trim();      // 'padded'
const replaced = 'a-b-c'.replaceAll('-', '/'); // 'a/b/c'

console.log(full.includes('Ada')); // true
console.log(full.length);          // 11
```

Backticks create **template literals**: strings written with backticks instead of quotes. They can
contain `${expressions}` and span multiple lines. Use them instead of string concatenation.

### Booleans and truthiness

```js
console.log(Boolean(0));        // false
console.log(Boolean(''));       // false
console.log(Boolean('0'));      // true
console.log(Boolean([]));       // true
console.log(Boolean(null));     // false
```

**Truthy** and **falsy** describe how a value behaves in a condition. A falsy value acts like
`false`; a truthy value acts like `true`. These values are **falsy**: `false`, `0`, `-0`, `0n`,
`''`, `null`, `undefined`, `NaN`. Everything else is **truthy**, including empty arrays and objects.

!!! warning "`==` versus `===`"

    `==` converts types before comparing, which produces surprises such as `'1' == 1` being true.
    Always use `===` and `!==` unless you have a specific reason not to.

```js
console.log(1 == '1');  // true
console.log(1 === '1'); // false
```

## Arrays

An **array** is an ordered list. Indexes start at zero.

```js
const tasks = ['write', 'test', 'deploy'];

console.log(tasks[0]);        // write
console.log(tasks.length);    // 3

tasks.push('monitor');        // add to the end
tasks.pop();                  // remove from the end
tasks.unshift('plan');        // add to the start
tasks.shift();                // remove from the start

console.log(tasks.includes('test')); // true
console.log(tasks.indexOf('test'));  // 1
```

A **method** is a function that belongs to a value or object. In `tasks.push('x')`, `push` is a
method of the array. In `'hi'.toUpperCase()`, `toUpperCase` is a method of the string.

### The three methods you will use constantly

```js
const products = [
  { name: 'Keyboard', price: 89 },
  { name: 'Mouse', price: 39 },
  { name: 'Monitor', price: 249 },
];

const names = products.map((product) => product.name);
// ['Keyboard', 'Mouse', 'Monitor']

const cheap = products.filter((product) => product.price < 100);
// [{ name: 'Keyboard', price: 89 }, { name: 'Mouse', price: 39 }]

const total = products.reduce((sum, product) => sum + product.price, 0);
// 377
```

- `map` transforms every item and returns a new array of the same length.
- `filter` keeps the items that pass a test.
- `reduce` combines all items into one value.

None of them change the original array. That is valuable: functions that do not modify their inputs
are easier to test and reason about.

```js
const found = products.find((product) => product.price === 39);
const hasExpensive = products.some((product) => product.price > 200);
const allCheap = products.every((product) => product.price < 300);
```

- `find` returns the first item that matches, or `undefined` when nothing matches. Here it returns the
  mouse object.
- `some` returns `true` if at least one item passes the test. The monitor costs more than 200, so
  `hasExpensive` is `true`.
- `every` returns `true` only if all items pass. All three products cost less than 300, so
  `allCheap` is `true`.

These methods take a **callback**: a function you pass to another function, which calls it for each
item. The callback returns `true` or `false`, and the method uses that answer to decide what to keep
or return.

## Objects

An **object** groups related values under named keys.

```js
const user = {
  id: 1,
  name: 'Ada',
  email: 'ada@example.com',
  roles: ['admin', 'editor'],
  address: {
    city: 'London',
    country: 'UK',
  },
};

console.log(user.name);         // Ada
console.log(user['email']);     // ada@example.com
console.log(user.address.city); // London
console.log(user.phone);        // undefined
```

### Adding, changing and deleting

```js
user.active = true;
user.name = 'Grace';
delete user.phone;
```

### Optional chaining and nullish coalescing

```js
const city = user.address?.city;           // undefined if address is missing
const phone = user.phone ?? 'not provided'; // "not provided" only for null/undefined
```

`?.` stops evaluation instead of throwing when a value is `null` or `undefined`. `??` provides a
fallback but does not replace `0` or `''`, unlike `||`.

```js
console.log(0 || 10);  // 10
console.log(0 ?? 10);  // 0
```

### Copying objects

```js
const copy = { ...user };          // shallow copy
const updated = { ...user, name: 'Katherine' };
```

The spread operator (the `...` syntax that expands an object into a new one) copies the top level
only. Nested objects are still shared:

```js
copy.address.city = 'Paris';
console.log(user.address.city); // Paris, because both point to the same nested object
```

## Functions

A **function** is a reusable block of code with a name, optional inputs (**parameters**) and an
optional output (**return value**).

```js
function add(a, b) {
  return a + b;
}

console.log(add(2, 3)); // 5
```

### Function expressions and arrows

```js
const multiply = function (a, b) {
  return a * b;
};

const divide = (a, b) => a / b;

const greet = (name = 'friend') => `Hello, ${name}`;

console.log(greet());        // Hello, friend
console.log(greet('Ada'));   // Hello, Ada
```

Differences that matter:

- Function declarations are **hoisted**: you can call them before their definition in the file.
  Hoisting means the declaration is treated as if it were moved to the top of its scope.
- Arrow functions are not hoisted.
- Arrow functions do not have their own `this`; they use the surrounding one. This is why they are
  common in callbacks and rare for object methods.
- Arrow functions cannot be used with `new` to create objects.

### Rest parameters

```js
function sum(...numbers) {
  return numbers.reduce((total, number) => total + number, 0);
}

console.log(sum(1, 2, 3, 4)); // 10
```

`...` in a parameter list collects remaining arguments into an array. `...` in a function call
spreads an array into separate arguments.

## Conditions

A **condition** lets the program choose between different paths. JavaScript checks the `if` block
first, then each `else if` in order, and finally the `else` block when nothing matched.

```js
const age = 20;

if (age >= 18) {
  console.log('adult');
} else if (age >= 13) {
  console.log('teenager');
} else {
  console.log('child');
}
```

Here `age` is 20. The first check is true, so the program prints `adult` and skips the rest. Only one
branch runs.

The **ternary operator** is a short way to choose one of two values. It is useful for simple choices,
not for long blocks of logic.

```js
const label = age >= 18 ? 'adult' : 'minor';
```

Read it as: if the condition before `?` is true, use the value before `:`; otherwise use the value
after it.

A **`switch`** compares one value against several cases:

```js
switch (request.method) {
  case 'GET':
    return read();
  case 'POST':
    return create();
  default:
    throw new Error('Method not allowed');
}
```

Remember `break` in a `switch`, or execution **falls through** to the next case and runs code you did
not intend. Many modern codebases prefer object maps or early returns instead of long switches.

## Loops

A **loop** repeats the same steps for every item in a collection or until a condition becomes false.
Without loops, you would copy the same line once for every item, which breaks as soon as the list
grows.

```js
const names = ['Ada', 'Grace', 'Katherine'];

for (let i = 0; i < names.length; i++) {
  console.log(names[i]);
}

for (const name of names) {
  console.log(name);
}

const scores = { ada: 10, grace: 12 };
for (const [name, score] of Object.entries(scores)) {
  console.log(name, score);
}

let countdown = 3;
while (countdown > 0) {
  console.log(countdown);
  countdown--;
}
```

The first `for` loop has three parts: `let i = 0` creates the counter, `i < names.length` decides
whether to continue, and `i++` increases the counter after each pass. `names[i]` reads the item at
that position.

`for...of` is the shorter, safer version for arrays. It gives you each value directly, so you do not
have to manage an index. `Object.entries(scores)` turns an object into pairs such as
`['ada', 10]`, and the destructuring `[name, score]` pulls each pair apart.

The `while` loop repeats as long as its condition is true. Here `countdown--` is essential. Without
it, the condition would never become false and the loop would run forever.

Use `for...of` for arrays and other **iterables**, meaning values that can be looped over one item
at a time. `for...in` iterates over object keys, including inherited ones, so prefer
`Object.keys()` or `Object.entries()` when you need keys.

!!! warning "Avoid `forEach` when you need a result"

    `forEach` exists to perform a **side effect**, meaning an action that changes something outside the
    function, such as printing or saving. It always returns `undefined`, and it cannot be stopped
    early. Use `map`, `filter`, `find` or a `for...of` loop instead.

## Scope and closures

**Scope** is where a name is visible. JavaScript has global scope, function scope and block scope.

A **closure** is a function that remembers the variables from the scope where it was created, even
after that scope has finished running. This is useful for callbacks: a **callback** is simply a
function you give to another function, so it can be called later.

```js
function createCounter() {
  let count = 0;

  return function () {
    count += 1;
    return count;
  };
}

const next = createCounter();
console.log(next()); // 1
console.log(next()); // 2
console.log(next()); // 3
```

`count` is not global. Each call to `createCounter` creates a new, private variable. Closures are
used for callbacks, middleware (code that runs around a request), "remembering" configuration, and
many patterns inside NestJS.

## Destructuring and spread

**Destructuring** pulls values out of arrays and objects into named variables. The **spread**
operator, written `...`, does the opposite: it expands an array or object into a new one. Both are
shortcuts for code you could write by hand.

```js
const person = { name: 'Ada', age: 36, city: 'London' };

const { name, city } = person;
const { age: years } = person;          // rename

const numbers = [10, 20, 30];
const [first, second] = numbers;
const [head, ...tail] = numbers;        // head 10, tail [20, 30]

console.log(head, tail);
```

Destructuring is everywhere in backend code, from function parameters to database results:

```js
function createUser({ email, password }) {
  return { email, password };
}
```

## Modules

A **module** is a file with its own scope. Modules export values and import values from other
modules. This keeps code organised and prevents name collisions.

### ES Modules (modern)

```js title="math.js"
export function add(a, b) {
  return a + b;
}

export const PI = 3.14159;
```

```js title="app.js"
import { add, PI } from './math.js';

console.log(add(2, 3)); // 5
console.log(PI);        // 3.14159
```

To use this syntax in `.js` files, add `"type": "module"` to `package.json`, or name the files
`.mjs`.

### CommonJS (older, still found in Node projects)

```js title="math.cjs"
function add(a, b) {
  return a + b;
}

module.exports = { add };
```

```js title="app.cjs"
const { add } = require('./math.cjs');
```

NestJS projects are written with ES module syntax in TypeScript. **ES modules** (ESM) are the modern
standard for splitting code into files. TypeScript compiles them to ESM or to **CommonJS**, the older
Node.js module format, depending on configuration. You will see both in the wild. Do not mix the two
styles in one file.

## Classes and prototypes

A **class** is a template for creating objects with shared behaviour. The function that runs when
an object is created from the class is called the **constructor**; it sets up the object's first
values.

```js
class BankAccount {
  #balance = 0; // private field

  constructor(owner) {
    this.owner = owner;
  }

  deposit(amount) {
    if (amount <= 0) throw new Error('Amount must be positive');
    this.#balance += amount;
    return this.#balance;
  }

  get balance() {
    return this.#balance;
  }
}

const account = new BankAccount('Ada');
account.deposit(50);
console.log(account.balance); // 50
```

- `#balance` is a private field. The `#` makes it inaccessible from outside the class, so callers
  cannot set the balance directly and skip the check in `deposit`.
- The constructor runs when `new BankAccount('Ada')` is called. It stores the owner's name on the
  new object with `this.owner`.
- `deposit` rejects zero or negative amounts, adds valid amounts to the balance and returns the new
  balance.
- `get balance()` is a **getter**. It looks like a property when used (`account.balance`) but runs a
  method behind the scenes, which keeps the private field read-only from outside.

Under the surface, JavaScript uses **prototypes**. Each class stores its methods on a prototype
object, and instances look up methods there instead of copying them. `class` is syntax over that
mechanism. You rarely need to touch prototypes directly, but when someone says "JavaScript uses
prototypal inheritance", this is what they mean.

```js
console.log(account instanceof BankAccount); // true
console.log(Object.keys(account));           // ['owner'] (private fields are not listed)
```

## Promises, async and await

Some operations take time: reading a file, querying a database, calling another API. Code that
waits for such work is called **asynchronous**. The opposite, **synchronous**, means the code runs
immediately, one step after another, and nothing else can run until it finishes.

JavaScript uses **promises** to represent a future result. A promise is an object with a `then`
method: you attach a function that should run when the value arrives.

A promise has three states:

- **pending**: the work is still running.
- **fulfilled**: it produced a value. The promise **resolved** successfully.
- **rejected**: it failed with an error. The promise **rejected**.

```js
function fetchUser(id) {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (id === 1) {
        resolve({ id: 1, name: 'Ada' });
      } else {
        reject(new Error('User not found'));
      }
    }, 100);
  });
}

fetchUser(1)
  .then((user) => console.log(user.name))
  .catch((error) => console.error(error.message));
```

`new Promise` takes a function with two callbacks. Calling `resolve` marks the promise as fulfilled
and provides its value. Calling `reject` marks it as rejected and provides the error. The
`setTimeout` simulates work that takes 100 milliseconds. `fetchUser(1)` resolves, so `then` prints
`Ada`; `fetchUser(2)` rejects, so `catch` prints the error message.

### `async` and `await`

`async` makes a function return a promise. `await` pauses that function until the promise settles,
without blocking the rest of the program.

```js
async function showUser() {
  try {
    const user = await fetchUser(1);
    console.log(user.name);
  } catch (error) {
    console.error('Could not load user:', error.message);
  } finally {
    console.log('Done');
  }
}

showUser();
```

`await` is not a replacement for `try/catch` when a failure is possible. In a NestJS service, an
unhandled rejected promise can crash the process or produce a vague `500` response.

### Running work in parallel

```js
const [user, orders] = await Promise.all([
  fetchUser(1),
  Promise.resolve([{ id: 1, total: 20 }]),
]);
```

`Promise.all` starts all the promises and waits for every one of them. The results keep the same
order as the input array, so destructuring assigns the user to `user` and the orders to `orders`.
This is faster than awaiting each promise one at a time when the operations do not depend on each
other. `Promise.all` fails as soon as one promise rejects. `Promise.allSettled` waits for all of them and
reports each result:

```js
const results = await Promise.allSettled([fetchUser(1), fetchUser(2)]);
// [{ status: 'fulfilled', value: ... }, { status: 'rejected', reason: ... }]
```

## The event loop

JavaScript runs one piece of code at a time on a single **call stack**, which is the list of
functions currently running: the newest function sits on top, and when it returns, it is removed.
So how can JavaScript wait for a database without freezing?

The answer is the **event loop**, supported by queues. A **queue** is a waiting line: work is added
at the back and taken from the front.

```mermaid
flowchart TD
    A["Call stack runs synchronous code"] --> B{"Stack empty?"}
    B -->|No| A
    B -->|Yes| C{"Microtask queue empty?"}
    C -->|No| D["Run next microtask"]
    D --> C
    C -->|Yes| E{"Task queue empty?"}
    E -->|No| F["Run next task"]
    F --> B
    E -->|Yes| G["Wait for new work"]
    G --> B
```

- **Synchronous code** runs immediately on the call stack.
- **Microtasks** include promise callbacks and `queueMicrotask`. They run before the next task.
- **Tasks** (also called macrotasks) include `setTimeout`, I/O callbacks and timers. They run after
  the microtask queue is empty.

```js
console.log('1');

setTimeout(() => console.log('2'), 0);

Promise.resolve().then(() => console.log('3'));

console.log('4');

// Output: 1, 4, 3, 2
```

Why? `1` and `4` are synchronous. Then the stack is empty, so all microtasks run (`3`), and only
then the timer task (`2`).

```mermaid
sequenceDiagram
    participant S as Call stack
    participant M as Microtask queue
    participant T as Task queue
    S->>S: console.log('1')
    S->>T: schedule timer
    S->>M: queue promise callback
    S->>S: console.log('4')
    S->>M: drain microtasks: log '3'
    S->>T: run timer: log '2'
```

!!! warning "Never block the event loop"

    A long synchronous loop, a huge JSON parse or a synchronous file read stops everything else,
    including other users' requests. Later chapters cover worker threads and offloading CPU-heavy
    work. For now, remember that "asynchronous" does not mean "runs in parallel automatically".

## JSON

**JSON** (JavaScript Object Notation) is a text format for data. JavaScript objects are not JSON.
To **parse** means to read text and turn it into a JavaScript value.

```js
const user = { id: 1, name: 'Ada', active: true };

const text = JSON.stringify(user);
// '{"id":1,"name":"Ada","active":true}'

const parsed = JSON.parse(text);
console.log(parsed.name); // Ada
```

`JSON.parse` throws on invalid input:

```js
try {
  JSON.parse('{ bad json }');
} catch (error) {
  console.error('Invalid JSON:', error.message);
}
```

In an API, incoming request bodies arrive as text and must be parsed and validated before use.

## Common mistakes

- Using `var` and being surprised by function scope.
- Comparing with `==` and accepting the type conversions it hides.
- Mutating an array while looping over it.
- Forgetting `return` in an arrow function with braces: `() => { value }` returns `undefined`.
- Assuming `const` makes an object immutable.
- Using `await` inside `forEach` and expecting it to wait. Use `for...of` or `Promise.all`.
- Forgetting that objects and arrays are compared by reference: `{} === {}` is `false`. Compared by
  reference means JavaScript checks whether they are the exact same object in memory, not whether
  they look equal.
- Catching an error and doing nothing, which hides the real failure.

## Best practices

- Use `const` by default, `let` when reassignment is real, and never `var`.
- Prefer `===` and `!==`.
- Keep functions small and give them descriptive names.
- Return early instead of nesting `if` statements deeply.
- Avoid changing function arguments; return new values instead. A value that is never changed is
  called **immutable**; creating a new value instead of editing the old one prevents surprising
  bugs.
- Use `async/await` for readability, but handle rejections.
- Use `Object.freeze` or immutable updates when sharing configuration objects.
- Run ESLint and Prettier so style stops being a discussion.

## Advanced knowledge

### The `this` keyword

`this` depends on how a function is called, not where it is defined. It is a reference to the object
that is currently being used to call the method.

```js
const counter = {
  count: 0,
  increment() {
    this.count += 1;
    return this.count;
  },
};

console.log(counter.increment()); // 1

const detached = counter.increment;
// detached(); // TypeError: Cannot read properties of undefined
```

`counter.increment()` calls the method with `counter` on the left of the dot, so `this` is
`counter`. The method changes `counter.count` and returns `1`. Assigning the method to `detached`
removes that connection. Calling `detached()` does not provide an object, so `this` is `undefined`
and reading `this.count` fails.

Arrow functions capture `this` from their surrounding scope, which makes them safe for callbacks:

```js
const obj = {
  count: 0,
  start() {
    setInterval(() => {
      this.count += 1;
    }, 1000);
  },
};
```

The arrow function inside `start` uses the `this` of `start`, which is `obj`. A normal function would
have its own `this` when the timer calls it, and that value would not be `obj`.

### Generators and iterators

An **iterator** is an object that provides the next value in a sequence when asked. A **generator**
is a function marked with `function*` that creates an iterator and can pause at `yield`, then
continue from that point later.

```js
function* countToThree() {
  yield 1;
  yield 2;
  yield 3;
}

for (const number of countToThree()) {
  console.log(number);
}
// 1, then 2, then 3
```

Each `yield` gives one value to the loop and pauses the generator. The next loop step resumes it at
the following line. This is **lazy**: values are produced only when requested, rather than building
a full list first. Generators are useful for custom sequences and some streaming APIs. You will not
need them often in NestJS, but this explains how libraries can handle large or endless sequences.

### Memory and garbage collection

JavaScript frees objects that the program can no longer reach. That automatic cleanup is called
**garbage collection**. A **memory leak** happens when something keeps a reference to data that the
program no longer needs, so the data cannot be cleaned up. For example, an array that grows on every
request or an event listener that is never removed can keep using more memory over time. The
performance chapter covers how to find these problems.

## Practice

!!! example "Exercise 4.1: Transform data"

    Given this array:

    ```js
    const orders = [
      { id: 1, customer: 'Ada', total: 120, paid: true },
      { id: 2, customer: 'Grace', total: 80, paid: false },
      { id: 3, customer: 'Ada', total: 200, paid: true },
    ];
    ```

    Produce the total amount paid by Ada, using `filter` and `reduce`.

<details>
<summary>Solution</summary>

```js
const total = orders
  .filter((order) => order.customer === 'Ada' && order.paid)
  .reduce((sum, order) => sum + order.total, 0);

console.log(total); // 320
```

</details>

!!! example "Exercise 4.2: Predict the output"

    Without running it, write down the output order:

    ```js
    console.log('A');
    setTimeout(() => console.log('B'), 0);
    Promise.resolve().then(() => console.log('C'));
    console.log('D');
    ```

<details>
<summary>Answer</summary>

`A`, `D`, `C`, `B`. Synchronous code first, then microtasks (the promise callback), then the timer
task.

</details>

!!! example "Exercise 4.3: Build a closure"

    Write a function `createGreeter(greeting)` that returns another function. The returned function
    should take a name and return a full greeting.

<details>
<summary>Solution</summary>

```js
function createGreeter(greeting) {
  return function (name) {
    return `${greeting}, ${name}!`;
  };
}

const hello = createGreeter('Hello');
console.log(hello('Ada')); // Hello, Ada!
```

</details>

## Summary

- Use `const` by default, `let` when the value changes, and avoid `var`.
- JavaScript has primitive types and objects; `typeof null` is a historical oddity.
- Arrays have powerful non-mutating methods: `map`, `filter`, `reduce`, `find`. Non-mutating means
  they return a new array instead of changing the original.
- Objects group data; optional chaining and nullish coalescing handle missing values safely.
- Functions, arrow functions and closures are the building blocks of behaviour.
- ES modules export and import values between files.
- Classes are syntax over JavaScript's prototype system.
- Promises represent future values; `async/await` makes them readable.
- The event loop runs synchronous code, then microtasks, then tasks.

## Related chapters

- Previous: [Environment Setup](../getting-started/development-environment.md)
- Next: [TypeScript](../typescript/from-zero.md): add types, interfaces and decorators
  on top of JavaScript.
- Later: [Request Lifecycle](../nestjs/lifecycle.md) explains how an asynchronous request
  travels through NestJS.
