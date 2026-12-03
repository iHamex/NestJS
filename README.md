# NestJS from Zero to Production

A plain-English guide to TypeScript, Node.js and NestJS (unofficial).

A free, beginner-to-advanced engineering book that starts at "what is a server?" and ends with
architecture, distributed systems and deployment. Built with MkDocs and Material for MkDocs.

Live site: https://ihamex.github.io/NestJS/

This is an unofficial guide. It is not affiliated with the NestJS project.

## Run locally

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
mkdocs serve
```

Open http://127.0.0.1:8000.

## Build

```bash
mkdocs build --strict
```

The generated site is written to `site/`.

## What is in the book

- 54 teaching chapters, from JavaScript and TypeScript to distributed systems and production recipes.
- A build-along [capstone](docs/capstone.md) in eight stages.
- A [glossary](docs/glossary.md), a [troubleshooting](docs/troubleshooting.md) page and a
  [companion code](docs/companion-code.md) layout with one folder per chapter.
- Three reference pages: [decorators](docs/reference/decorators.md), [packages](docs/reference/packages.md)
  and the [CLI](docs/reference/cli.md).

Every chapter explains the problem first, defines new terms in plain English, and labels code as complete,
complete but shortened, or an excerpt that points at a full file.

## Licence

MIT. See [LICENSE](LICENSE).

## Theme

The visual identity uses the official NestJS palette, taken from the NestJS documentation
stylesheet:

| Token | Light | Dark |
|---|---|---|
| Primary | `#ea2845` | `#f23551` |
| Accent | `#ea2868` | `#e23770` |
| Background | `#fdfdfd` | `#080606` |
| Surface | `#f7f7f7` | `#141112` |
| Elevated surface | `#f0f2f3` | `#1e1a1b` |
| Text | `#404040` | `#aca8a9` |
| Heading | `#151515` | `#f2eff0` |

Dark mode is the default. The palette toggle lets the reader switch to light mode and back.
All colors are defined once in `docs/media/custom.css`; components use those variables so both
schemes stay consistent.

## Writing rules

The full, authoritative version of these rules lives in [RULESET.md](RULESET.md). Read it before
editing the book. The short version:

- Plain, natural English. Before using a technical term, concept, pattern, decorator or piece of syntax, explain what it is, why it exists and show a small practical example. Never assume prior knowledge.
- Explain the code before asking the reader to read it, not only after.
- No en dashes or em dashes. Use a colon, comma, parentheses or a new sentence.
- Complete, runnable code with the file name shown.
- Never claim something is implemented without checking the source.
- Keep the chapter structure described in the book map.
- Do not add a new chapter or reference page until the user approves it.
