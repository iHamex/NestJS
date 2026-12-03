# Agent Instructions

Read `RULESET.md` completely before changing this project. It is the authoritative, append-only
record of the user's requirements.

The short version:

1. Follow the user's latest instruction first.
2. Never use en dashes or em dashes. Use a colon, a comma or parentheses.
3. Teach, do not dump reference material. For every important term, decorator, pattern, table or code
   example, explain what it is, why it exists, a small example, the important parts of the code, and
   one real project use.
4. Never assume prior knowledge. Define a term before relying on it.
5. Keep the existing MkDocs Material design and the official NestJS light and dark palette.
6. Do not add a chapter or reference page until the user approves it. The current approval is
   recorded in `RULESET.md`; check the latest entry before starting new work.
7. Keep examples runnable and complete. Explain commands, imports and expected output.
8. Do not remove useful content or inflate pages with unnecessary theory.
9. Apply the chapter-completeness rule in `RULESET.md` section 3.7. Build a feature inventory before
   writing. Cover the common forms, configuration, ordering, errors, security, performance, adapter
   differences and testing for the topic. Do not mark a page available when a major feature of its
   own category is missing or only named.
10. Apply the topic-ownership rule in `RULESET.md` section 3.8. Keep each topic in the chapter that
    owns it. If another category must be mentioned, explain why it belongs to the current layer and
    name the chapter that owns the full treatment. Never paste an unexplained section or option dump
    from another category, and keep registration notes with the form they describe.
11. Follow `RULESET.md` section 3.9: check the official documentation for the baseline version before
    writing any technical claim. Prefer the project's own docs over tutorials or memory. Never state
    a guessed option, default or behaviour as a fact.

Before finishing, run:

```bash
python -m mkdocs build --strict
```

Run it from the project root, the folder that contains `mkdocs.yml`.

Also check internal links and anchors, and scan Markdown and YAML for en dashes and em dashes.
Report checks that failed or could not run. Never claim a visual check unless the page was actually
viewed in a browser.

When the user gives a new requirement, append it to `RULESET.md` before acting on it.
