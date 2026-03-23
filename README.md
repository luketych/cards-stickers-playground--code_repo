# Cards Stickers Playground — Code Repo

This repo contains the **tooling** for the split cards workspace.

It does not contain the actual card source files. Those live in the sibling repo:
- `../main_repo/cards/`

For the full workspace map, start at:
- `../workspace_repo/README.md`

## What lives here

### Playground server and UI
- `./scripts/card-front-playground-server.mjs`
- `./scripts/card-front-playground.html`
- `./scripts/card-front-playground.js`
- `./scripts/card-front-playground.css`

### Validation and automation
- `./scripts/visual-lint-cards.mjs`
- `./scripts/test-playground.mjs`
- `./scripts/test-image-controls.mjs`
- `./scripts/debug-playground.mjs`
- `./scripts/verify-card-front-layout.mjs`
- `./scripts/verify-card-front-fit.py`

### Architecture doc
- `./docs/architecture-c4.puml`

## Cards source path

By default the server now looks for cards in this order:
1. `CARDS_DIR` environment variable, if set
2. `./cards/` inside this repo
3. sibling workspace path `../main_repo/cards/`

That means the split multi-repo layout works out of the box when the repos are siblings.

## First-time setup

The Node package currently lives in `./scripts/`.

```bash
cd ./scripts
npm install
npx playwright install chromium
```

## Run the playground

From this repo root:

```bash
node ./scripts/card-front-playground-server.mjs
```

Default URL:
- `http://localhost:4321/`

Useful routes:
- `/<slug>`
- `/<slug>/front`
- `/<slug>/back`
- `/<slug>?mode=print`

## Run the visual lint

From this repo root:

```bash
node ./scripts/visual-lint-cards.mjs --card <slug>
```

Examples:

```bash
node ./scripts/visual-lint-cards.mjs --card inferior-medial-scapula-hotspot
node ./scripts/visual-lint-cards.mjs --side front
```

## Run direct checks

```bash
node ./scripts/verify-card-front-layout.mjs ../main_repo/cards/<slug>/card-front.html
python3 ./scripts/verify-card-front-fit.py ../main_repo/cards/<slug>/
```

## Related repos

- docs / recipes: `../descriptions_repo/`
- card source: `../main_repo/`
- workspace overview: `../workspace_repo/`
