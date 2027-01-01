# AGENTS.md

Gateweave ID is an OpenID Connect provider that runs entirely on Cloudflare: one Worker
(`apps/web`) with one D1 database, a Durable Object for rate limits, a Queue and cron triggers.
People sign in to many apps with one account, so a mistake here signs the wrong person in to someone
else's app.

Read [docs/architecture.md](docs/architecture.md) before changing sign-in, tokens or who may use an
app, and [docs/conventions.md](docs/conventions.md) before writing code or tests.

## Commands

Node.js 26 (`.node-version`; 22+ works) and Bun 1.5.0. Run from the repository root.

| Command                    | Purpose                                                       |
| -------------------------- | ------------------------------------------------------------- |
| `bun install`              | Install dependencies                                          |
| `bun run doctor`           | Check the toolchain and setup                                 |
| `bun run dev:setup`        | One time: create `.dev.vars`, migrate the local D1            |
| `bun run dev`              | Run on http://localhost:4730                                  |
| `bun run check`            | Lint, format and shared-copy check                            |
| `bun run lint`             | Type-aware lint: promises nobody waits for                    |
| `bun run format`           | Fix most lint and format findings                             |
| `bun run typecheck`        | Type-check every package                                      |
| `bun run test`             | Unit, Worker and script tests                                 |
| `bun run test:bun`         | Unit and script tests again under Bun                         |
| `bun run test:e2e`         | Build, then browser tests on port 4732                        |
| `bun run test:conformance` | Build, then the OpenID conformance suite (needs Docker)       |
| `bun run build`            | Production build                                              |
| `bun run verify`           | Check, typecheck, test, test:bun and build: run before "done" |

One package: `bun run --cwd apps/web test`. CI also runs `audit:dependencies` and the browser tests.

## Invariants

Breaking one breaks users' data or security, usually silently. Read the full text in
[docs/invariants.md](docs/invariants.md) before touching what one covers.

1. **The check for who may sign in fails closed**, and its tests always include someone refused.
2. **No account exists with an unverified address.**
3. **The permanent values** (issuer, signing algorithm, pairwise subjects and their secret, token
   prefixes, passkey `rpID`) change only by a decision recorded in the architecture notes.
4. **A deployed Worker cannot fetch its own hostname.** Call the code directly.
5. **Server code never reaches the browser bundle.**
6. **Migrations are append-only** and generated (`.claude/skills/schema-change/SKILL.md`).
7. **Secrets stay local.** Never commit `.dev.vars` or print it.
8. **Admin rights are granted, never assumed** (`can` in `apps/web/src/lib/workspace.ts`).
9. **The organization plugin is reached only through the gate**
   (`apps/web/src/server/auth/workspaces.ts`).
10. **A caller decides nothing about an app** but its name, redirect URIs, groups and what its
    library needs.
11. **A statement's text holds no value.** Ask D1 only through `createDb`.

Also: one Better Auth instance per isolate, built on first use (`getAuth()`).

## How a change lands, ships and goes back

- `main` is protected: a pull request with a green `check`, squash or rebase merged. Branch as
  `feat/…`, `fix/…`, `docs/…` or `chore/…`, and fill in the pull request template
  (`.claude/skills/open-pull-request/SKILL.md`). A CLA bot asks first-time contributors to sign.
- Every green build of `main` deploys to staging (`id-staging.gateweave.com`).
- A maintainer releases: merges the version's `CHANGELOG.md` entry to `main`, then publishes a
  GitHub release of that commit with the same notes, which deploys `id.gateweave.com`.
- To go back, revert through a pull request, then release again. Deploys apply D1 migrations and a
  revert does not undo them, so old code must be able to run on the new schema.
- Pages stay open across a release. The server takes a new field one release before the page sends
  it, and keeps a renamed server function for one release, so a page from before still works.

## What waits for the owner

Merging, publishing a release, deploying, changing a permanent value, and changing Gateweave
Cloud's secrets, settings or legal texts. Do not do these unless a maintainer asks.

## Traps

- Always `bun run <script>`: `bun test` and `bun build` are Bun's own commands, and Wrangler does
  not support Bun's runtime.
- Run Wrangler as `bun run wrangler …`: the build leaves its pointer at the repository root.
- Bindings are not inherited between Wrangler environments: add one at the top level and in both
  `staging` and `cloud` of `wrangler.jsonc`.
- Some files are copies from another product and `check` fails when one changes here
  (`shared-parts.json`, `scripts/shared-parts.mjs`). A copy with a reason under `differs` is not
  compared any more: read such a change yourself.
- A dependency version must be 3 days old, and a frozen install does not check that. Only the fix
  for a known security hole goes sooner ([docs/conventions.md](docs/conventions.md#code-style)).
- `patches/` changes `@better-auth/oauth-provider`: an upgrade has to look at each change again.
- Ports are 47xx, and ID's start at 4730. Never use another product's block or one in the 3000s.

## How we build

- Make the smallest change that fixes the cause. Every bug fix gets a test that fails without it;
  never weaken or skip a test.
- [Conventional Commits](https://www.conventionalcommits.org), with the reason in the body. Pull
  requests leave `CHANGELOG.md` alone.
- Commits, pull requests and comments carry no AI attribution: no `Co-authored-by` trailer naming
  an AI and no "Generated with" line. No session link either, in these or in release notes.
- Playbooks in `.claude/skills/`: `schema-change`, `run-locally`, `open-pull-request`.
