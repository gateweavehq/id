# Conventions

## Where code goes

There is no sync engine and no per-workspace Durable Object: identity data is relational, read at
sign-in and written rarely, so it lives in D1. The Durable Object only counts rate limits. Beside
`fetch`, the Worker has two handlers: cron triggers that retry failed Queue handoffs every five minutes
and delete expired sessions, verifications and tokens daily (`apps/web/src/server/db/prune.ts`),
and the consumer of the `LOGOUTS` queue, which tries
again the back-channel logouts an app missed (`apps/web/src/server/logouts.ts`, "Logouts an app
missed" in [docs/architecture.md](architecture.md)).

Wrangler commands that use the build output (`deploy`, `versions upload`, `preview`) must run
from the repository root, where the build leaves its pointer next to `wrangler.jsonc`. Use
`bun run wrangler …`, which does that.

## Deployments and accounts

Gateweave's own deployments are the `staging` and `cloud` environments in `wrangler.jsonc`:
`bun run --cwd apps/web deploy:staging` and `db:migrate:staging` for staging; production
deploys from a published release (`.github/workflows/deploy.yml`).

A deployment registers its first-party apps with `bun run --cwd apps/web apps:add`; see
"Registering an app" in [docs/architecture.md](architecture.md). `two-factor:remove` turns two-factor
sign-in off for someone who has lost every other way in, and `passkeys:remove` removes the passkeys of
someone who lost their only one; see "Two-factor sign-in" there.

## Code shared with Agents and Track

Auth, rate limiting, email, the Worker test harness and the UI primitives were copied from
[gateweavehq/agents](https://github.com/gateweavehq/agents) at `9644177` (v0.11.0), which took them
from Track, and are owned here now, the way shadcn/ui components are. When you fix a bug in one of
them, check whether the others have the same bug, especially in auth and rate limiting.
Files listed in `shared-parts.json` are copies: change them at their source, then run
`node scripts/shared-parts.mjs --update` here. It leaves a copy with a reason under `differs` alone:
carry the change into that one by hand.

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
- `apps/web/e2e` has browser tests: Playwright drives Chromium against the production build.
  Every worker has a server and an empty local database of its own, on ports 4732, 4832 and so on
  (`e2e/own-servers.ts`), as many as the machine has cores and memory for, at most eight.
  `ID_E2E_WORKERS` sets another number, `--workers` can only lower it, and `ID_E2E_PORT` moves the
  first port, so two checkouts can run at once. They cover what the other suites cannot: a page's Content Security Policy, because a
  blocked script leaves the same HTML. Every page they visit fails on a
  policy violation. `bun run test:e2e` builds and runs them; the first time, run
  `bun run --cwd apps/web playwright install chromium`. They are not part of
  `bun run verify`; CI runs them as the `e2e` job. A preview reads only the required secrets from
  `.dev.vars`, so `e2e/build.mjs` turns email and the provider on for these tests. `e2e/server.mjs`
  seeds what tests cannot make themselves (`e2e/fixtures.ts`), and answers for the app they play on
  port 4733, for all the servers, because `page.route` does not see where a redirect leads. It also answers for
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
  [docs/conformance.md](conformance.md).
- Every bug fix gets a test that fails without the fix. Never weaken or skip a test to make a
  change pass.
