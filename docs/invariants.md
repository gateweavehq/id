# Invariants

These are load-bearing. Breaking one breaks users' data or security, usually silently.

1. **The check for who may sign in fails closed.** When it cannot name the app or the person, it
   refuses. Its tests always include someone who is refused: a version of it once let everyone
   through while every test for permitted people still passed.
2. **No account exists with an unverified address.** Apps and Cloudflare Access trust the `email`
   claim. An address is proven before its account exists, and a password comes only after that, so
   nobody can prepare an account on someone else's address. A sign-up code never opens an account that
   already exists. See "Sign-up" in [docs/architecture.md](architecture.md).
3. **The permanent values change only by a deliberate, documented decision.** The issuer, the signing
   algorithm, pairwise subjects and their secret, token prefixes and the passkey `rpID` are in
   [docs/architecture.md](architecture.md). Changing one signs everybody out of every app or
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
   outside a workspace, it does not exist. See "Workspaces" in [docs/architecture.md](architecture.md)
10. **A caller decides nothing about an app but its name, its redirect URIs, which of its workspace's
    groups may use it, and what its library needs: how it sends its secret and whether it must use PKCE.**
    The provider's client endpoints stay closed (`clientPrivileges` is false), and `/workspaces/apps/*`
    writes a fixed row from `workspaceAppRow`. `skip_consent`, `metadata` and `reference_id` are what the
    check for who may sign in relies on, and nothing a caller sends reaches them. Every app has a secret,
    so `none` is never a way to send one. An app's host does not change. See "Apps a workspace adds" in the
    same document.
11. **A statement's text holds no value.** Everything that asks D1 goes through `createDb`, which
    logs a failed statement's text and throws an error without it ("When a query of D1 fails" in
    [docs/architecture.md](architecture.md)). So values are bound: no `sql.raw` with anything
    but the code's own words. Never read a database error's message to decide an answer, and never
    show or log Drizzle's own error. A trigger that refuses with new words is added to `REFUSALS` in
    `apps/web/src/server/db/query-failure.ts`. Only a single `select` is ever sent again after a
    failure: what uses up a code or rotates a token is a write, and runs once.

Also: one Better Auth instance per isolate, built on first use (`getAuth()`). workerd forbids I/O in
global scope, and `test/startup-logs.test.ts` fails if a cold start logs an error.
