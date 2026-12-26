<p align="center">
  <img src=".github/logo.svg" width="96" height="96" alt="">
</p>

<h1 align="center">Gateweave ID</h1>

<p align="center">
  <strong>One sign-in for your team's apps, on one Cloudflare Worker.</strong><br>
  An OpenID Connect provider with passkeys and groups, and no server to run.
</p>

<p align="center">
  <a href="https://github.com/gateweavehq/id/releases/latest"><img src="https://img.shields.io/github/v/release/gateweavehq/id?label=release" alt="Latest release"></a>
  <a href="https://github.com/gateweavehq/id/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/gateweavehq/id/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/gateweavehq/id" alt="License: AGPL-3.0"></a>
</p>

<p align="center">
  <a href="https://gateweave.com/id"><strong>See what it does</strong></a> ·
  <a href="#running-your-own"><strong>Deploy your own</strong></a> ·
  <a href="docs/connect-an-app.md">Connect an app</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/signin-dark.gif">
  <img src="docs/images/signin-light.gif" alt="A browser signs in to Grafana with Gateweave ID. After the password, a page asks whether to allow Grafana, lists what it will see and says which workspace's admin added it. Back in Grafana, the profile shows the role Admin, which came from a group in that workspace.">
</picture>

<p align="center">
  A real sign-in to Grafana against ID's staging server, with the time spent loading cut out.
  Which role someone gets depends on the groups they are in.
</p>

<p align="center">
  <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/gateweavehq/id"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare"></a>
</p>

It runs entirely on Cloudflare: one Worker, one D1 database, a Durable Object for rate limits and a
Queue for logouts an app missed. It is meant to let people hold one account and sign in to any app
that supports OIDC.

Gateweave ID is part of [Gateweave](https://gateweave.com), the family of open-source business tools
that run on Cloudflare, next to [Gateweave Track](https://github.com/gateweavehq/track) and
[Gateweave Agents](https://github.com/gateweavehq/agents).

> **Status: early.** It is not certified. The OpenID conformance suite's Basic OP and Config OP plans
> pass, and [docs/conformance.md](docs/conformance.md) says what differs and why, so check that it does
> what you need before you rely on it. [docs/architecture.md](docs/architecture.md) describes what it is
> being built to be, including what is decided and what is still unproven. Interfaces may still change between releases.

## What works today

- **Accounts.** Sign up with a code sent to your email, sign in with a password, GitHub or a passkey,
  reset a password, and see an account page with its recent activity.
- **First-party apps.** Tokens for apps that a deployment registers itself. Gateweave's own products
  sign in through it, next to their own sign-in. When someone signs out of ID, an app that gave a
  back-channel logout address is told, and a logout it missed is tried again from a queue for about 20
  hours.
- **Workspaces.** People can make workspaces, invite each other and
  [connect their own apps](docs/connect-an-app.md), which only that workspace's members can use. Groups
  decide who in a workspace may sign in to which app, and an app can ask for them as a `groups` claim.
  A workspace can require two-factor sign-in, and its apps then only admit people who signed in with a
  passkey, or with a password and a code.
  These apps do not hear about a sign-out yet. One of them can be
  [Cloudflare Access](docs/cloudflare-access.md), which puts an internal app behind ID through a tunnel,
  with no server of your own to run. There are guides for [Grafana](docs/recipes/grafana.md),
  [Gitea](docs/recipes/gitea.md) and [Outline](docs/recipes/outline.md), each signed in to for real.
- **Your own server.** The first account owns it. Sign-up stays closed until you open it, and while it
  is closed only people who are invited, or on your list of addresses and domains, get in. It also runs without email, with less.

## Tech stack

[TanStack Start](https://tanstack.com/start) · React 19 · Tailwind CSS 4 ·
[Better Auth](https://better-auth.com) · [Drizzle ORM](https://orm.drizzle.team) ·
Cloudflare Workers, Durable Objects and D1 · TypeScript 7 · Vitest · Biome

## Running it locally

Requirements: Node.js 26 (22+ works) and Bun 1.5.0.

```sh
bun install
bun run doctor      # checks your toolchain and setup, and explains how to fix anything missing
bun run dev:setup   # creates .dev.vars with a random secret, migrates the local database
bun run dev         # http://localhost:4730
```

Sign up at `/signup`. Signing up takes a code sent by email, so `bun run dev:setup` turns email on.
Nothing is sent locally: each email is saved as a file under `apps/web/.wrangler/tmp/email`, and the
terminal that runs `bun run dev` prints its path. The code is in the `.txt` file.

To enable "Continue with GitHub", [create an OAuth App](https://github.com/settings/applications/new)
with the callback URL `http://localhost:4730/api/auth/callback/github`, then uncomment and fill in
`GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in `.dev.vars`.

`bun run verify` runs everything CI does: lint, types, tests and a build. See
[CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) for how the code is organized and
what must never break.

## Running your own

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/gateweavehq/id)

The [quickstart](docs/quickstart.md) takes you from a fresh clone to a first registered app, with no
custom domain and no email. [docs/self-hosting.md](docs/self-hosting.md) has the steps and every setting, including what you give
up without email. The first account owns a new server and sign-up closes behind it, so claim yours as
soon as it is up.

## Sponsors

[![Gateweave sponsors](https://gateweave.com/sponsors.svg)](https://gateweave.com/sponsors)

Support Gateweave through the [xgame92 GitHub Sponsors profile](https://github.com/sponsors/xgame92); public sponsors are listed on [Gateweave's sponsors page](https://gateweave.com/sponsors).

## License

[AGPL-3.0](LICENSE). Contributors sign a [CLA](CLA.md) once, which covers every Gateweave project.
Third-party code is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Report security
problems as [SECURITY.md](SECURITY.md) describes.
