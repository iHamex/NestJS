# Environment Setup

## What are we learning?

This chapter prepares the computer you will write code on. You will learn:

- How to use a terminal and move around folders.
- What environment variables are and why every backend uses them.
- How to install Node.js and npm, the tools that run and manage JavaScript.
- How `package.json` describes a project.
- How to install an editor and the extensions that catch mistakes early.
- How to use Git to save and share your work.
- How to debug a program when it does not behave as expected.

Do not skip this chapter if any of those words feel unfamiliar. Every later chapter assumes this
setup exists and works.

## Why does it exist?

A backend developer uses several tools that cooperate:

- **Node.js** runs JavaScript outside the browser, which is what a server needs.
- **npm** downloads libraries (reusable code written by other people) and records them.
- **A terminal** is how you run commands, start servers and use tools that have no buttons.
- **An editor** helps you write code with fewer mistakes.
- **Git** records the history of your project so you can go back, work in branches (independent
  lines of work) and collaborate.

These tools existed long before NestJS. Learning them once means every project afterwards starts
smoothly.

## The terminal

A **terminal** is a text interface to your computer. You type a command, press Enter, and the
computer runs it and prints the result. The program that reads and executes those commands is called
a **shell**; **command line** is another name for this way of working.

A **command** is the name of a program, optionally followed by **arguments** (extra information) and
**flags** (options starting with `-` or `--`).

```bash
node --version
```

- `node` is the program.
- `--version` is a flag asking for the version number.

The command runs in the current working directory unless its documentation says otherwise. If a
command reports that it cannot find a file, check both the command spelling and the directory you
are in.

### Where am I?

The terminal always has a **working directory**: the folder commands operate in. Your prompt often
shows it, for example `~/projects/api $`. The `~` symbol means your home folder.

| Task | macOS / Linux | Windows (PowerShell) |
|---|---|---|
| Show the current folder | `pwd` | `Get-Location` or `pwd` |
| List files | `ls` | `dir` or `ls` |
| Enter a folder | `cd projects` | `cd projects` |
| Go up one folder | `cd ..` | `cd ..` |
| Go home | `cd ~` | `cd $HOME` |
| Create a folder | `mkdir api` | `New-Item -ItemType Directory api` |
| Show a file | `cat file.txt` | `Get-Content file.txt` |
| Remove a file | `rm file.txt` | `Remove-Item file.txt` |
| Clear the screen | `clear` | `cls` |

!!! tip "Git Bash on Windows"

    When you install Git for Windows, it includes **Git Bash**, a terminal that understands Unix
    commands such as `ls`, `rm` and `pwd`. Many tutorials, including this book, use those commands.
    Opening Git Bash instead of PowerShell avoids most cross-platform confusion. If you use PowerShell,
use the commands in its column instead of copying a Git Bash command blindly.

### Paths

A **path** is the address of a file or folder.

- An **absolute path** starts from the root of the file system: `/Users/ana/projects/api` on macOS,
  `C:\Users\ana\projects\api` on Windows.
- A **relative path** starts from the current folder: `src/main.ts` means "inside `src`, inside the
  current folder".

Two special relative paths appear constantly:

- `.` means "this folder".
- `..` means "the parent folder".

### Files and extensions

A filename usually ends with an **extension** that hints at its content:

An **extension** is the part of a filename after the last dot. It hints at what kind of file it is:

| Extension | Meaning |
|---|---|
| `.js` | JavaScript source file |
| `.ts` | TypeScript source file |
| `.json` | JSON (a text format for data) or configuration |
| `.md` | Markdown (a simple text format for documentation) |
| `.env` | Environment variables file |
| `.yml` / `.yaml` | YAML (a configuration format), used by Docker Compose (a tool for running several containers) and MkDocs (the tool that builds this site) |

Extensions do not change what a file is; they help tools and humans recognise it.

!!! warning "Hidden files matter"

    Files starting with a dot (`.env`, `.gitignore`, `.git`) are hidden by default in file
    explorers and in `ls`. Use `ls -a` to see them. Some of the most important project files are
    hidden.

## Environment variables

An **environment variable** is a named value that lives in the environment your program runs in,
outside the code itself. Programs read these values at startup. This assignment shows the shape of a
database connection address, but a real password in it must never be shared or committed.

```bash
DATABASE_URL=postgresql://app:secret@localhost:5432/app
```

The same code can then run in development and production (the live environment users use) without
changing a single line, because the value comes from the environment.

### Reading and setting them

=== "macOS / Linux / Git Bash"

    ```bash
    export API_PORT=3000
    echo $API_PORT
    # 3000
    ```

    This only affects the current terminal session. To make it permanent, add the line to
    `~/.bashrc` or `~/.zshrc`.

=== "Windows PowerShell"

    ```powershell
    $env:API_PORT = "3000"
    echo $env:API_PORT
    # 3000
    ```

    This also lasts only for the current window. Permanent variables are set through
    "Edit environment variables for your account" in the Windows start menu.

### The `PATH` variable

`PATH` is a special environment variable containing a list of folders. When you type `node`, the
terminal searches those folders in order until it finds a program named `node`.

This is why "command not found" usually means "the program is not installed, or its folder is not in
`PATH`". It is rarely because the program is broken.

### `.env` files

A `.env` file stores variables for one project:

```bash title=".env"
DATABASE_URL=postgresql://app:secret@localhost:5432/app
AUTH_SECRET=change-me-in-production
PORT=3000
```

Rules that prevent real damage:

1. **Never commit `.env` to Git.** To commit means to save a snapshot of files in Git's history. The
   file contains **secrets**: passwords, API keys (passwords for programs) and tokens (small
   strings that prove identity) that must stay private.
2. Commit a `.env.example` with the same keys and fake values instead.
3. Add `.env` to `.gitignore` before your first commit.
4. In production (the real environment where users run the software), set variables through the
   hosting platform, not through a file in the repository (the project folder tracked by Git).

```gitignore title=".gitignore"
node_modules/
dist/
.env
```

!!! danger "Secrets in Git are forever"

    Deleting a secret from a file does not remove it from Git history. Anyone with the repository
    can read old commits. If a real key is committed, revoke it immediately and create a new one.

## Installing Node.js

Node.js is the **runtime** that executes JavaScript on your computer. A runtime is the program that
loads your code, provides features such as file access and networking, and keeps it running. Choose
the **LTS** (Long Term Support) release. LTS versions receive fixes for years and are what
production systems use.

### Option 1: the official installer

1. Open [nodejs.org](https://nodejs.org).
2. Download the LTS installer for your operating system.
3. Run it and accept the defaults.
4. Open a new terminal and verify:

```bash
node --version
# v24.11.0 (your exact number can differ)

npm --version
# 11.6.0
```

If both commands print a version, you are done.

### Option 2: a version manager (recommended for long-term work)

Projects sometimes require different Node.js versions. A **version manager** lets you install and
switch between them without uninstalling anything.

=== "macOS / Linux"

    Install **nvm** (Node Version Manager) with the script from its official repository (the
    project's code folder, usually hosted on GitHub):

    ```bash
    curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
    ```

    Close and reopen the terminal, then:

    ```bash
    nvm install --lts
    nvm use --lts
    node --version
    ```

=== "Windows"

    Use **nvm-windows**:

    1. Download the installer from
       [github.com/coreybutler/nvm-windows/releases](https://github.com/coreybutler/nvm-windows/releases).
    2. Install it.
    3. Open a new terminal:

    ```bash
    nvm install lts
    nvm use lts
    node --version
    ```

!!! note "Which version does this book use?"

    Node.js 24 LTS, updated to at least 24.15. Current NestJS releases require Node.js 20.19 or
    newer, and the CLI generators require Node.js 22.22.3 or newer on the 22.x line, 24.15 or newer
    on 24.x, or 26 or newer. If a command in a later chapter fails with a strange syntax error, check
    `node --version` first.

## npm, npx and packages

**npm** is the package manager that ships with Node.js. A **package manager** is a program that
downloads reusable code and records which versions a project uses. A **package** is that reusable
piece of code, published to the **npm registry** (a public library of packages). NestJS itself is a
collection of packages.

### What npm does

- Downloads packages into a `node_modules` folder.
- Records exact versions in `package-lock.json`.
- Runs scripts defined in `package.json`.
- Checks for known security problems in dependencies.

### npm versus npx

| Command | What it does |
|---|---|
| `npm install express` | Downloads a package into the current project. |
| `npm install --global @nestjs/cli` | Installs a command-line tool for your user account. |
| `npx @nestjs/cli new my-app` | Runs a package's command without installing it permanently. |
| `npm run build` | Runs the `build` script from `package.json`. |

`npx` is useful for one-off tools. It downloads the package to a cache, runs it, and leaves your
project untouched.

### Installing globally versus locally

A **local** package is installed inside one project and recorded in that project's `package.json`.
A **global** package is installed for your whole user account.

Install project libraries locally. Install command-line tools globally only when you use them across
many projects. Too many global packages cause version conflicts that are hard to diagnose.

!!! tip "Prefer `npx` over global installs"

    Instead of `npm install -g @nestjs/cli`, you can often run `npx @nestjs/cli new my-app`. The
    NestJS CLI (command-line interface: a tool used by typing commands) is convenient globally, but
    `npx` guarantees you use the version the project expects.

### Creating a project with npm

```bash
mkdir my-first-project
cd my-first-project
npm init -y
```

`npm init -y` creates a `package.json` using the defaults (`-y` means "yes to all questions").

### `package.json`

This file is the identity and instruction sheet of a JavaScript project.

```json title="package.json"
{
  "name": "my-first-project",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node src/index.js",
    "dev": "node --watch src/index.js"
  },
  "dependencies": {
    "express": "^5.1.0"
  },
  "devDependencies": {
    "typescript": "^5.7.3"
  }
}
```

| Field | Purpose |
|---|---|
| `name` | The project name. Lowercase, usually with hyphens. |
| `version` | Follows **semantic versioning**: `MAJOR.MINOR.PATCH`. |
| `private` | Prevents accidentally publishing the project to npm. |
| `type` | `module` enables modern `import` syntax (the newer way to load code from another file). Without it, Node.js treats `.js` files as CommonJS, an older module format. |
| `scripts` | Saved commands you run with `npm run <name>`. |
| `dependencies` | Packages the application needs while it runs. Each one is a **dependency**, meaning something the project depends on. |
| `devDependencies` | Packages needed only while developing, such as test runners and TypeScript. |

For example, `npm run dev` looks up the `dev` entry under `scripts` and runs
`node --watch src/index.js`. The `--watch` flag restarts Node.js when the file changes. This is why
scripts are useful: the project records its usual commands in one place instead of making everyone
remember them.

### Semantic versioning and the caret

Versions look like `5.1.0`: major, minor, patch.

- **Major** changes may break existing code.
- **Minor** changes add features without breaking.
- **Patch** changes fix bugs.

A caret (`^5.1.0`) means "5.1.0 or any later 5.x version, but not 6.0.0". A tilde (`~5.1.0`) means
"5.1.x only". Exact pins (`5.1.0`) allow no updates at all.

`package-lock.json` is a **lockfile**: it records the exact version of every installed package,
including indirect dependencies. Commit it. It makes installs reproducible on other machines and in
CI (continuous integration, an automated service that builds and tests your code).

### Installing and updating

```bash
npm install            # install everything listed in package.json
npm install zod        # add a dependency needed while the app runs
npm install -D vitest  # add a development dependency
npm update             # update within the allowed version ranges
npm outdated           # show packages with newer versions
npm audit              # report known vulnerabilities
npm audit fix          # apply safe fixes
```

`npm install` reads `package.json` and the lockfile, then creates `node_modules` with the packages.
`npm install zod` also records Zod as an application dependency. The `-D` in `npm install -D vitest`
means "development dependency": Vitest is for running tests while developing, not for serving user
requests. `npm audit` reports known security advisories; review what it proposes before applying
changes with `npm audit fix`.

!!! warning "Commit the lockfile, not `node_modules`"

    `node_modules` can contain tens of thousands of files and must never be committed. Add it to
    `.gitignore`. Anyone can recreate it with `npm install` using `package.json` and
    `package-lock.json`.

## The editor: VS Code

**Visual Studio Code** is a free editor with excellent TypeScript support. Download it from
[code.visualstudio.com](https://code.visualstudio.com).

Open a project from the terminal:

```bash
code .
```

### Extensions worth installing

| Extension | Why |
|---|---|
| **ESLint** | Shows code problems as you type. |
| **Prettier** | Formats code consistently. |
| **Error Lens** | Prints errors next to the line that causes them. |
| **Prisma** | Syntax highlighting and formatting for Prisma schemas. |
| **Docker** | Manage containers and inspect logs. |
| **GitLens** | See who changed a line and why. |
| **REST Client** | Send HTTP (the web request format) requests for a REST API (a resource-oriented API style) from a `.http` file inside the editor. |

These are optional editor add-ons, not required software packages for your application. Install only
the ones that help with the tools you use. ESLint checks code against rules, while Prettier changes
its formatting; they solve different problems.

### Useful settings

Open the command palette with ++ctrl+shift+p++ (++cmd+shift+p++ on macOS) and choose
"Preferences: Open User Settings (JSON)":

```json title="settings.json"
{
  "editor.formatOnSave": true,
  "editor.defaultFormatter": "esbenp.prettier-vscode",
  "editor.codeActionsOnSave": {
    "source.fixAll.eslint": "explicit"
  },
  "files.eol": "\n"
}
```

`files.eol` forces Unix line endings, which avoids noisy Git diffs when Windows and macOS developers
work on the same repository.

## Git and GitHub

**Git** records snapshots of your project. A project folder tracked by Git is called a
**repository**. **GitHub** is a website that hosts repositories online. They are different things:
Git works without GitHub.

### First-time setup

```bash
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
git --version
```

Use the same email as your GitHub account if you plan to contribute there.

### The essential workflow

A **commit** is a saved snapshot with a message. A **branch** is an independent line of work. A
**remote** is another copy of the repository, usually on GitHub. To **stage** a change means to
choose it for the next commit; only staged changes are saved.

The first command sequence initializes a repository, checks its state, stages the files and saves a
commit. The second sequence creates a separate branch for a change and later merges that branch into
`main`. A **merge** combines the changes from one branch into another. In a team, this lets people
work on separate features before combining them.

```bash
git init                      # start tracking the current folder
git status                    # see what changed
git add .                     # stage all changes
git commit -m "Initial commit"  # save a snapshot
git log --oneline             # list commits
```

```bash
git switch -c feature/login   # create and enter a branch
# make changes
git add .
git commit -m "Add login endpoint"
git switch main               # return to the main branch
git merge feature/login       # bring the changes into main
```

To publish to GitHub, create an empty repository on the site, then:

```bash
git remote add origin https://github.com/YOUR-NAME/YOUR-REPO.git
git branch -M main
git push -u origin main
```

!!! note "What belongs in `.gitignore`"

    Source code, configuration templates, tests and documentation belong in Git. Generated and
    secret files do not. `node_modules/` contains downloaded packages, `dist/` contains compiled
    output, `coverage/` contains test reports, `.env` may contain secrets, and `.DS_Store` is a macOS
    folder-view file:

    ```gitignore
    node_modules/
    dist/
    coverage/
    .env
    .DS_Store
    ```

## Debugging basics

A **bug** is behaviour that does not match your intention. Debugging is the process of finding its
cause.

### Start with `console.log`

```js
function calculateTotal(items) {
  console.log('items:', items);
  return items.reduce((sum, item) => sum + item.price, 0);
}
```

Print the input, not only the output. Most bugs are caused by data that is not what you assumed.

### Read the error message

An **error message** is the program's description of what failed. A **stack trace** is the list of
function calls that led to the failure. In this example, the first useful line names the problem,
and the next line points to the file and line where it happened.

```text
TypeError: Cannot read properties of undefined (reading 'price')
    at calculateTotal (/app/src/total.js:2:31)
```

Read it from the top:

- **What failed:** reading `price` of `undefined`.
- **Where:** `total.js`, line 2.
- **Why:** one item in the array has no `price`. The array itself exists; an element does not.

### Use a real debugger

In VS Code, click the **gutter** (the narrow strip just left of the line numbers) to set a
**breakpoint**, which is a marker that tells the debugger to pause there. Press ++f5++ and choose
"Node.js". Execution pauses at that line, and you can inspect every variable.

For a program you start manually:

```bash
node --inspect-brk src/index.js
```

Then attach the VS Code debugger to the running process.

### Common beginner errors

| Error | Usual cause |
|---|---|
| `Cannot find module 'express'` | The package is not installed, or you are in the wrong folder. |
| `EADDRINUSE: address already in use :::3000` | Another process (running program) is already using port 3000, the numbered doorway that program listens on. |
| `SyntaxError: Unexpected token` | Invalid JavaScript or JSON, often a missing bracket. |
| `command not found: node` | Node.js is not installed or not on `PATH`. |
| `Permission denied` | You are trying to write somewhere protected, or a file is in use. |

!!! tip "Port 3000 is busy"

    Find and stop the process using the port.

    === "macOS / Linux"

        ```bash
        lsof -i :3000
        kill <PID>   # PID is the process ID number printed by lsof
        ```

    === "Windows (PowerShell)"

        ```powershell
        Get-NetTCPConnection -LocalPort 3000
        Stop-Process -Id <PID>
        ```

## Understanding a project directory

A **project directory** is the set of folders and files that belong to one application. Most
JavaScript backend projects share a similar shape:

```text
my-project/
  src/            application source code
  test/           end-to-end tests
  package.json    dependencies and scripts
  package-lock.json
  tsconfig.json   TypeScript compiler options
  .env            local secrets (never committed)
  .env.example    documented variable names without secrets
  .gitignore
  README.md       how to install and run the project
```

When you open an unfamiliar repository, read `package.json` first, then `README.md`, then `src/`.
The scripts tell you how to run it, the README explains its purpose and setup, and `src` contains the
application's source code. `test/` holds automated checks, and `tsconfig.json` controls how
TypeScript is checked and compiled. Keep `.env` private because it usually contains secrets, and use
`.env.example` to show the required variable names without real passwords.

## Practice

!!! example "Exercise 3.1: A project from scratch"

    Create a folder called `env-check` with your terminal. Inside it:

    1. Run `npm init -y`.
    2. Create `src/index.js` that prints your Node.js version and the value of an environment
       variable called `GREETING`.
    3. Add a script named `start` that runs the file.
    4. Run it with and without the variable set.

<details>
<summary>One possible solution</summary>

```json title="package.json"
{
  "name": "env-check",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "start": "node src/index.js"
  }
}
```

```js title="src/index.js"
const greeting = process.env.GREETING ?? 'no greeting set';
console.log(`Node ${process.version}`);
console.log(greeting);
```

```bash
npm run start
# Node v24.11.0
# no greeting set

GREETING="hello" npm run start
# Node v24.11.0
# hello
```

On Windows PowerShell, set the variable first with `$env:GREETING = "hello"`, then run the script.

</details>

!!! example "Exercise 3.2: Protect a secret"

    Create a `.env` file containing `API_KEY=test123`, add `.env` to `.gitignore`, and confirm with
    `git status` that Git does not see the file.

<details>
<summary>Why this matters</summary>

`git status` should list `.gitignore` and the other project files but not `.env`. If `.env` appears,
your ignore pattern is wrong or the file was already tracked. Removing an already tracked file
requires `git rm --cached .env` in addition to adding it to `.gitignore`.

</details>

## Summary

- The terminal runs commands in a working directory; paths can be absolute or relative.
- Environment variables hold configuration outside the code, and `.env` files must never be
  committed.
- Node.js runs JavaScript outside the browser; install the LTS release.
- npm installs packages, records versions, and runs scripts from `package.json`.
- `package-lock.json` belongs in Git; `node_modules` does not.
- VS Code plus ESLint and Prettier catches many mistakes before you run anything.
- Git saves snapshots; GitHub hosts them.
- Debugging starts with reading the error and printing the inputs.

## Related chapters

- Previous: [Backend Basics](backend-development.md)
- Next: [JavaScript](../javascript/fundamentals.md): variables, functions, objects
  and the event loop.
- Later: [NestJS Intro](../nestjs/introduction.md): create your first project with
  a framework (tools and rules that give an application structure).
