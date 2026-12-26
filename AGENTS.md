# AGENTS.md

Guidance for AI coding agents (and humans) working in this repository. It is the single source
of truth for how the project is built; `CLAUDE.md` and other tool-specific files only add to it.

## The project

Gateweave ID is an OpenID Connect provider that runs entirely on Cloudflare, with no server to run:
one Worker, one D1 database and a Durable Object for rate limits. It is part of
[Gateweave](https://gateweave.com), next to [Gateweave Track](https://github.com/gateweavehq/track)
and [Gateweave Agents](https://github.com/gateweavehq/agents), which sign people in with it
on Gateweave Cloud.

It is early. Today it has accounts (sign-up, email verification, sign-in, passkeys, two-factor,
password reset and an account page), the OIDC provider, for first-party apps a deployment registers
itself and apps a workspace adds, and workspaces with members, invitations and groups.

Read [docs/architecture.md](docs/architecture.md) before changing sign-in, tokens or who may use an
app. A mistake in those places signs the wrong person in to someone else's app.

## Repository map

| Path              | What lives there                                                           |
| ----------------- | -------------------------------------------------------------------------- |
| `apps/web`        | The Worker: TanStack Start UI, Better Auth, rate limiting, email, D1       |
| `docs/`           | Architecture, including the values that may never change, and self-hosting |
| `scripts/`        | Repository tooling (`doctor`, `update-copy`)                               |
| `.claude/skills/` | Step-by-step playbooks for recurring tasks (plain Markdown, any agent)     |
| `wrangler.jsonc`  | The Worker's config, at the root because the Deploy button reads it there  |

There is no sync engine and no per-workspace Durable Object: identity data is relational, read at
sign-in and written rarely, so it lives in D1. The Durable Object only counts rate limits. Beside
`fetch`, the Worker has two handlers: cron triggers that retry failed Queue handoffs every five minutes
and delete expired sessions, verifications and tokens daily (`apps/web/src/server/db/prune.ts`),
and the consumer of the `LOGOUTS` queue, which tries
again the back-channel logouts an app missed (`apps/web/src/server/logouts.ts`, "Logouts an app
missed" in [docs/architecture.md](docs/architecture.md)).

Wrangler commands that use the build output (`deploy`, `versions upload`, `preview`) must run
from the repository root, where the build leaves its pointer next to `wrangler.jsonc`. Use
`bun run wrangler …`, which does that.

## Commands

Requirements: Node.js 26 (see `.node-version`; 22+ works) and Bun 1.5.0 (`packageManager` in
`package.json`). Bun installs and runs the scripts; Wrangler, Vite and the Worker tests still run
on Node. Wrangler does not support Bun's runtime. Run from the repository root unless noted.

| Command                    | Purpose                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `bun install`              | Install dependencies                                                                     |
| `bun run doctor`           | Check the local toolchain and setup, with fixes for anything missing                     |
| `bun run dev:setup`        | One-time: create `.dev.vars` and migrate the local D1 database                           |
| `bun run dev`              | Run the app on http://localhost:4730 (Workers, D1 and Durable Objects local)             |
| `bun run check`            | Biome lint and format check (`bun run format` fixes most findings)                       |
| `bun run typecheck`        | Type-check every package (regenerates Wrangler and route types first)                    |
| `bun run test`             | Run every test suite                                                                     |
| `bun run test:bun`         | The unit and root tests again under the Bun runtime (the Worker tests need Node)         |
| `bun run test:e2e`         | Build, then run the browser tests (Playwright, Chromium) on port 4732                    |
| `bun run test:conformance` | Build, then run the OpenID conformance suite against it (needs Docker)                   |
| `bun run build`            | Production build                                                                         |
| `bun run verify`           | Check, typecheck, test, test under Bun, build. CI also runs `audit:dependencies` and e2e |
| `bun run deploy`           | Build, apply D1 migrations, deploy                                                       |
| `bun run wrangler`         | The pinned Wrangler, run from the repository root                                        |

Gateweave's own deployments are the `staging` and `cloud` environments in `wrangler.jsonc`:
`bun run --cwd apps/web deploy:staging` and `db:migrate:staging` for staging; production
deploys from a published release (`.github/workflows/deploy.yml`).

A deployment registers its first-party apps with `bun run --cwd apps/web apps:add`; see
"Registering an app" in [docs/architecture.md](docs/architecture.md). `two-factor:remove` turns two-factor
sign-in off for someone who has lost every other way in, and `passkeys:remove` removes the passkeys of
someone who lost their only one; see "Two-factor sign-in" there.

Run a script of the app with `bun run --cwd apps/web <script>`, for example
`bun run --cwd apps/web test`. Run `bun run verify` before you consider a change done.

Gateweave's products use ports in the 47xx range locally: Track 4710, Agents 4720, ID 4730 (preview
4731). Never use a port from another product's block, or one in the 3000s.

## Invariants

These are load-bearing. Breaking one breaks users' data or security, usually silently.

1. **The check for who may sign in fails closed.** When it cannot name the app or the person, it
   refuses. Its tests always include someone who is refused: a version of it once let everyone
   through while every test for permitted people still passed.
2. **No account exists with an unverified address.** Apps and Cloudflare Access trust the `email`
   claim. An address is proven before its account exists, and a password comes only after that, so
   nobody can prepare an account on someone else's address. A sign-up code never opens an account that
   already exists. See "Sign-up" in [docs/architecture.md](docs/architecture.md).
3. **The permanent values change only by a deliberate, documented decision.** The issuer, the signing
   algorithm, pairwise subjects and their secret, token prefixes and the passkey `rpID` are in
   [docs/architecture.md](docs/architecture.md). Changing one signs everybody out of every app or
   breaks every integration. Record the decision there in the same pull request.
4. **A deployed Worker cannot fetch its own hostname.** Server code never fetches its own URL; it
   calls the code directly. The Worker tests fail every outbound request to catch this.
5. **Server code never reaches the browser bundle.** In server functions, import server modules
   dynamically inside the handler, as `apps/web/src/lib/session.ts` does.
6. **Migrations are append-only.** Generate them with Drizzle Kit and commit them. Never edit a
   migration that has been merged. When another branch's migration lands first, regenerate yours
   after it rather than renaming it. Follow `.claude/skills/schema-change/SKILL.md`.
7. **Secrets stay local.** Never commit `.dev.vars` or print its contents.
8. **Admin rights are granted, never assumed.** Never decide what only owners and admins may do by
   comparing a role with `member`; ask what the role is allowed (`can` in `apps/web/src/lib/workspace.ts`).
9. **The organization plugin is reached only through the gate.** Every path under `/organization/` needs
   a rule in `apps/web/src/server/auth/workspaces.ts`, with a strict body, or it answers 404. To someone
   outside a workspace, it does not exist. See "Workspaces" in [docs/architecture.md](docs/architecture.md)
10. **A caller decides nothing about an app but its name, its redirect URIs, which of its workspace's
    groups may use it, and what its library needs: how it sends its secret and whether it must use PKCE.**
    The provider's client endpoints stay closed (`clientPrivileges` is false), and `/workspaces/apps/*`
    writes a fixed row from `workspaceAppRow`. `skip_consent`, `metadata` and `reference_id` are what the
    check for who may sign in relies on, and nothing a caller sends reaches them. Every app has a secret,
    so `none` is never a way to send one. An app's host does not change. See "Apps a workspace adds" in the
    same document.
11. **A statement's text holds no value.** Everything that asks D1 goes through `createDb`, which
    logs a failed statement's text and throws an error without it ("When a query of D1 fails" in
    [docs/architecture.md](docs/architecture.md)). So values are bound: no `sql.raw` with anything
    but the code's own words. Never read a database error's message to decide an answer, and never
    show or log Drizzle's own error. A trigger that refuses with new words is added to `REFUSALS` in
    `apps/web/src/server/db/query-failure.ts`. Only a single `select` is ever sent again after a
    failure: what uses up a code or rotates a token is a write, and runs once.

Also: one Better Auth instance per isolate, built on first use (`getAuth()`). workerd forbids I/O in
global scope, and `test/startup-logs.test.ts` fails if a cold start logs an error.

## Code shared with Agents and Track

Auth, rate limiting, email, the Worker test harness and the UI primitives were copied from
[gateweavehq/agents](https://github.com/gateweavehq/agents) at `9644177` (v0.11.0), which took them
from Track, and are owned here now, the way shadcn/ui components are. When you fix a bug in one of
them, check whether the others have the same bug, especially in auth and rate limiting.

## Code style

- TypeScript is strict, with `noUncheckedIndexedAccess`. Avoid `any` and non-null assertions.
- Biome formats: tabs, 100 columns, double quotes. Don't hand-format; run `bun run format`.
- Validate untrusted input at the boundary with Valibot, through `apps/web/src/lib/schema.ts`, which keeps zod's words and behaviour where people or callers see them. Inside, trust the types.
- Prefer `#private` fields, named exports and small modules. Default exports only where a
  framework requires them.
- Comments explain why, not what. Match the tone and density of the file you are editing.
- Generated files are not edited by hand: `routeTree.gen.ts`, `worker-configuration.d.ts`,
  `apps/web/src/server/db/auth-schema.ts` (`bun run --cwd apps/web auth:schema`), and
  everything under `apps/web/migrations/`.
- Dependencies are pinned to exact versions. Shared ones go in the `catalog:` under
  `workspaces` in the root `package.json`. `bunfig.toml` refuses a version younger than 3 days
  when Bun resolves a new one. A frozen install, in CI too, takes what `bun.lock` already holds, so
  look at the newly locked versions when you review a pull request. A fix for a known security
  hole does not wait: its package goes into `minimumReleaseAgeExcludes` with the GHSA or CVE id
  in a comment, until that version is 3 days old. Only `esbuild`,
  `sharp` and `workerd` may run install scripts (`trustedDependencies`).
  `drizzle-orm` stays on 0.45 while 1.0 is a release candidate.
  Moving later is its own change: Wrangler reads 1.0's folder per migration through
  `migrations_pattern`, but the names each D1 has recorded and the tests' migration loader would
  have to follow.
  `patches/` holds several changes to `@better-auth/oauth-provider`, and an upgrade has to look at
  each of them again (see "A patched dependency" in the architecture notes).
- Dependabot's updates drop the fields of `bun.lock` that choose the right Linux binary, and
  `scripts/install-policy.test.mjs` fails on them. Start a branch from the latest `main` and run
  `bun run repair:lock <number>` with the pull request's number. It makes the lock again from
  `main`'s and stops at a version or hash that neither the pull request nor `main` has. Open the
  result as a pull request of its own.
- UI code copied into the repository (components, blocks, hooks) must come from an MIT or
  Apache-2.0 source, such as shadcn/ui, Magic UI or SmoothUI. Note the source and keep its
  copyright notice in a comment at the top of the file, and in `THIRD_PARTY_NOTICES.md`. Paid or
  restricted kits (Aceternity UI, shadcn.io blocks, shadcnstudio Pro) cannot ship in an AGPL
  repository.

## Testing

- Test behavior through public APIs, not internals.
- `apps/web` has unit tests in `src/` and `scripts/`, and Worker tests in `test/`. The Worker tests
  build the app and run it in workerd through Miniflare, with every outbound request failing as a
  deployed Worker's request to its own hostname does; see `test/id-worker.ts`. Email lands in an
  outbox the tests read. Give each person in a test a `cf-connecting-ip` of their own, or the rate
  limits will stop them. For a database that fails, `src/server/db/faulty-d1.ts` gives a unit test
  a real local D1 with a failure put in front of it, and a Worker test renames a table away
  (`without` in `test/query-failure.test.ts`).
- `apps/web/e2e` has browser tests: Playwright drives Chromium against the production build, its
  own empty local database and port 4732 (`ID_E2E_PORT` moves them, so two checkouts can run at
  once). They cover what the other suites cannot: a page's Content Security Policy, because a
  blocked script leaves the same HTML. Every page they visit fails on a
  policy violation. `bun run test:e2e` builds and runs them; the first time, run
  `bun run --cwd apps/web playwright install chromium`. They are not part of
  `bun run verify`; CI runs them as the `e2e` job. A preview reads only the required secrets from
  `.dev.vars`, so `e2e/build.mjs` turns email and the provider on for these tests. `e2e/server.mjs`
  seeds what tests cannot make themselves (`e2e/fixtures.ts`), and answers for the app they play on
  the next port, because `page.route` does not see where a redirect leads. It also answers for
  Turnstile's Siteverify, which the build asks in place of Cloudflare, so a sign-in never waits on a
  service outside the machine: it passes only Cloudflare's published always-pass secret. The widget's
  script is answered in the browser by the `test` of `e2e/base.ts`, so import `test` from there and not
  from Playwright; only `policy.spec.ts` loads the real one. The app takes a few
  seconds over a request whose `state` begins with `SLOW_STATE`, for tests of what a page does
  while the browser is leaving it; Chromium answers no `page.evaluate` or locator for that long,
  so such a test looks at requests instead. Sign-up codes land in local files that name the address
  in their text, so tests can wait for their own side by side.
  `e2e/authenticator.ts` gives a page Chromium's virtual authenticator. It answers the offer under
  the email field by itself, so once it holds a passkey, signing out signs that person back in.
  Say `withoutTheOfferInTheEmailField` first in any test that is about something else.
- `apps/web/conformance` runs the OpenID Foundation's conformance suite against the same build, over
  https on port 4734, and fails on any difference from `expected.ts`. It needs Docker, and is not part of
  `bun run verify`: CI runs it as its own workflow when the app's code changes. See
  [docs/conformance.md](docs/conformance.md).
- Every bug fix gets a test that fails without the fix. Never weaken or skip a test to make a
  change pass.

## Git and pull requests

- `main` is protected: changes land through pull requests with a green `check`, squash or rebase
  merged. Branch from `main` as `feat/…`, `fix/…`, `docs/…` or `chore/…`.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org), with a
  scope when it helps: `fix(auth): refuse a person removed from the workspace`. Explain why in the
  body.
- Commits, pull requests, comments and release notes carry no AI attribution: no
  `Co-authored-by` trailer naming an AI, no "Generated with" line and no session link. If your
  tool adds them, take them out before you push, and out of the message of a squash merge,
  which GitHub fills from the commits. History already merged stays as it is.
- Fill in the pull request template. A CLA bot asks first-time contributors to sign once.
- Follow `.claude/skills/open-pull-request/SKILL.md` for the full flow.
- Pull requests leave `CHANGELOG.md` alone, so parallel branches do not conflict there. A
  maintainer adds each version's entry when releasing: merge it to `main`, then publish a GitHub
  release of that commit with the same notes. Publishing deploys Gateweave Cloud's production.

## Playbooks

Each folder in `.claude/skills/` holds a `SKILL.md` for a recurring task. They are plain Markdown,
so any agent can follow them:

| Skill               | Use it to                                                  |
| ------------------- | ---------------------------------------------------------- |
| `schema-change`     | Change the D1 schema with a migration                      |
| `run-locally`       | Start the app and check a change in a real browser         |
| `open-pull-request` | Take a change from a branch to a merged-ready pull request |
