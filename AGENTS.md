# AGENTS.md — Cuadre

Cuadre is an ERP for a small Venezuelan distribution business (single company), built primarily by AI agents from GitHub issues. This file is the source of truth for every agent; `CLAUDE.md` imports it.

> **Status:** MVP in progress, built slice by slice. Scope and build order live in [`docs/PLAN.md`](docs/PLAN.md).

## Read before working

1. [`docs/PLAN.md`](docs/PLAN.md) — scope, MVP flow, build order.
2. [`docs/GLOSSARY.md`](docs/GLOSSARY.md) — domain vocabulary. Use these names exactly; never invent synonyms.
3. [`docs/adr/README.md`](docs/adr/README.md) — architecture decisions index. If your change contradicts an ADR, stop and ask; do not reopen the debate in code.
4. The `AGENTS.md` inside the module you are touching _(one per module; `catalog` is the template)_.

## Repo map

```
apps/api/                 Hono + @hono/zod-openapi HTTP server hosting all modules
  src/auth/               Better Auth (email + password), session gate, role gate (deny by default), seeded users; cross-cutting, not a module
  src/modules/<module>/
    domain/               entities, value objects, pure rules — NO I/O imports
    application/          use cases, one per file
    infrastructure/       Drizzle tables + repositories owned by this module
    http/                 Hono routes
    index.ts              the ONLY public API of the module
    AGENTS.md             module-local rules
apps/web/                 React SPA (Vite, TanStack Router/Query/Table, shadcn/ui, Tailwind)
  src/components/ui/      shadcn components · src/lib/format: es-VE formatting · src/styles: semantic design tokens (`tokens.css`)
  test/                   hand-written-token scanner, boundary-rule fixtures
packages/contracts/       shared Zod schemas
packages/shared-kernel/   pure domain code shared by api and web (Money, Rate, Result); imports nothing outside the package; relative `.ts` imports + `erasableSyntaxOnly`
docs/                     PLAN, GLOSSARY, ADRs
```

Modules (MVP): `catalog`, `partners`, `purchasing`, `inventory`, `sales`, `billing`, `exchange-rates`.

## Commands

Requires Node 26 (`.nvmrc`) and pnpm (pinned in `package.json`).

```bash
docker compose up -d --wait               # Postgres on localhost:5433 (override with POSTGRES_PORT); no .env needed
pnpm db:migrate && pnpm db:seed           # migrate + seed dev DB (one user per role + demo data; safe to rerun)
pnpm dev                                  # api (http://localhost:3000, GET /health, /openapi.json) + web (http://localhost:5173)
pnpm test:unit                            # unit + property tests (no DB)
pnpm test:integration                     # Postgres integration tests (clones cuadre_test into cuadre_test_w1..w4 for parallel workers; single file: pnpm --filter @cuadre/api exec vitest run --config vitest.integration.config.ts <path>)
pnpm test:e2e                             # Playwright acceptance (uses cuadre_e2e) + browser component tests (PLAYWRIGHT_CHANNEL=msedge uses installed browser)
pnpm typecheck && pnpm lint               # TypeScript strict + Biome + dependency-cruiser (pnpm lint:boundaries)
pnpm verify                               # Postgres -> fresh cuadre_e2e -> migrate -> seed -> boot api + web -> smoke E2E (ADR-014); one run at a time per machine
pnpm --filter @cuadre/web exec tsr generate  # regenerate apps/web/src/routeTree.gen.ts after adding/renaming routes (checked in CI)
```

Seeded users (test values only, never real passwords): `admin@cuadre.test`, `ventas@cuadre.test`, `compras@cuadre.test`, `almacen@cuadre.test`, password `cuadre-demo-2026`. Every `/api` route except Better Auth's (`/api/auth/*`) needs a session; tests sign in with `apps/api/test/sign-in.ts` (integration) or `apps/web/e2e/support/auth.ts` (E2E).

`docker compose down -v` recreates the database volume (`cuadre_test` is created only on a fresh volume; `cuadre_e2e` is created by `db:e2e:prepare`). Each module declares its Drizzle tables in `src/modules/<module>/infrastructure/*.table.ts` (ADR-004); `drizzle-kit` picks them up from there.

## Design system in `apps/web`

- **Tokens:** `apps/web/src/styles/tokens.css` is the single source of truth for semantic tokens (ADR-012, amended 2026-11-21), with usage and contrast notes inline. Use semantic classes (`bg-primary`), never color literals or Tailwind's default palette (colors, radii and shadows are reset: only `rounded-sm|md|lg` and `shadow-popover|dialog` exist; `no-hardcoded-tokens.test.ts` enforces the color rule). Prefer Cuadre's `text-table`, `text-label`… styles over Tailwind's `text-sm`.
- **Components & boundaries:** Follow [`docs/design/shadcn.md`](docs/design/shadcn.md) when adding shadcn components (ADR-015). Primitives (`components/ui`, `lib`, `hooks`, `styles`) never import screens (dependency-cruiser). `erasableSyntaxOnly` is on for all of `apps/web`.
- **Formatting & errors:** All `es-VE` money, rates, dates and parsing live in `apps/web/src/lib/format` (never call `Intl` or `toFixed` in screens). All UI error messages live in the single message catalog (`apps/web/src/messages.ts`).
- **UI spec (ADR-012, [`docs/design/README.md`](docs/design/README.md)):** UI issues carry a lightweight Markdown UI spec (states, error code → Spanish message, glossary copy, focus/keyboard notes). If any detail is missing, ask the maintainer during planning before coding. Desktop ≥ 1280 px, keyboard/focus order, WCAG 2.2 AA basics (24×24 px targets), and copy are checked during `verify` and `REVIEW.md` item 8.

## Non-negotiable rules

- **Module boundaries:** import another module only through its `index.ts`. Never query another module's tables. Enforced by dependency-cruiser in CI.
- **Domain purity:** `domain/` never imports from `infrastructure/`, `http/`, Drizzle, Hono or any I/O.
- **Money:** never use `number` floats for money. Use `Money` (integer minor units + currency), `Rate` (exact 8-decimal rate) and `Result` from `packages/shared-kernel` (ADR-005).
- **Documents:** `Draft` then `Issued`; issued documents are immutable and freeze their exchange rate. IGTF applies to **receipts** in foreign currency, never invoices (ADR-005/006/013).
- **Errors:** domain and use cases return `Result` discriminated unions; throw only for truly unexpected failures (ADR-009).
- **Cross-module writes:** synchronous inside one DB transaction (ADR-008).
- **Language:** code, commits, issues, PRs and docs in English; UI copy in Spanish.
- **Tests:** domain rules test-first; use cases get Postgres integration tests; acceptance examples become tests; UI slices ship Playwright E2E for acceptance criteria; ADR-named invariants get fast-check property tests (pure domain only, keeping every counterexample as a fixed test).

## Verification

See ADR-014 and [`REVIEW.md`](REVIEW.md).

- **Cheap checks first.** The Stop hook runs typecheck, Biome and the touched packages' unit tests. Before opening a PR, also run integration tests and `pnpm verify` (a change is verified when run, not just compiled).
- **Three rounds, then escalate.** If a check still fails after three fix attempts, stop and explain in the issue or PR which check fails and why.
- **No flaky tests.** Never skip a test, add sleeps, or retry until green (Playwright runs with `retries: 0`). If you cannot find the root cause, delete the test and say why in the PR.
- **Do not weaken gates** (tool config, CI, `REVIEW.md`, `verify`, existing tests) to get green; justify any necessary gate change in the PR.
- **Stamp the PR.** Fill the template's **Verification** section and its `Verified-by:` trailer with what actually ran (`none — <reason>` if nothing did).

## Workflow

- Work comes from GitHub issues labelled `agent-ready`. One issue → one branch → one small PR. Conventional Commits, squash-merged into protected `main`.
- **Branch names:** `<type>/<issue>-<slug>` (e.g. `feat/5-design-tokens-formatting`, `fix/23-rate-lookup-weekend`; without an issue, `docs/prune-agents-md`). Rename an unpublished branch with `git branch -m <name>` before the first push (renaming after push closes the PR).
- **Standard flow:** the `implement-issue` skill from a git worktree (reviewed plan → implementation → `verify` → draft PR → `pr-reviewer` → ready PR; Antigravity plugin lives in `.agents/plugins/cuadre/`). Ask all questions during planning; none after approval until the final report.
- **Ambiguity & rules of the game:** ask in the issue instead of guessing (especially fiscal rules). Propose ADR, fiscal-rule or boundary changes; do not make them unilaterally.
- **Escaped defects & pruning:** a bug that reached `main` is labelled `escaped-defect` and closes with a new `REVIEW.md` item, test or hook besides the fix. Prune `REVIEW.md`, this file and slow/redundant tests as slices close.

## Agent skills

- **Issue tracker:** GitHub Issues on `Ruberoni/cuadre` via `gh` — see [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md).
- **Triage labels:** default triage roles, with `agent-ready` as the ready label — see [`docs/agents/triage-labels.md`](docs/agents/triage-labels.md).
- **Domain docs:** single-context (`docs/GLOSSARY.md` + `docs/adr/`) — see [`docs/agents/domain.md`](docs/agents/domain.md).
