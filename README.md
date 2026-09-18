# CoverageOS

A health-insurance agent that ingests documents, extracts coverage facts, and explains decisions.

## Prerequisites

- [uv](https://github.com/astral-sh/uv)
- [pnpm](https://pnpm.io)
- [Node.js](https://nodejs.org)
- [tesseract](https://github.com/tesseract-ocr/tesseract)

## Getting started

```bash
cp .env.example .env
make setup
make test
make dev
```

## Docs

- [Design spec](docs/specs/2026-09-17-coverageos-v1-design.md)
- [Implementation plan](docs/plans/2026-09-17-coverageos-v1-plan.md)
- [Task tracker](tasks/todo.md)
