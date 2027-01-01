# Architecture

Gateweave ID is an OpenID Connect provider that runs entirely on Cloudflare, with no server to run.
It is in the space of Pocket ID and authentik. People hold one account, and any app that supports
OIDC signs them in with it.

Read this before changing sign-in, tokens or who may use an app. A mistake in those places signs the
wrong person in to someone else's app.

## The shape

One Worker, one D1 database, a Durable Object for rate limits and cron triggers.

Identity data is relational, read at sign-in and written rarely. Nobody edits it offline or
watches it change, so ID has no per-workspace Durable Object and no sync engine, unlike Track.
Building on Track's sync engine here would add moving parts and solve nothing.

| Piece       | Holds                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------- |
| D1          | Accounts, sessions, passkeys, workspaces, groups, apps, tokens, audit log                         |
| RateLimiter | Durable counters for sign-in and code attempts, as in Track                                       |
| Cron        | Retries stored logout handoffs every five minutes; prunes expired rows and old audit events daily |

## Accounts, workspaces and apps

There is one issuer per deployment. Gateweave Cloud's is `https://id.gateweave.com`.

- **An account** is global, with one verified email address.
- **A workspace** is a Better Auth organization, behind a gate of ID's own (see "Workspaces"). It owns
  apps and groups. What its owners and admins may do is decided with `can`, never by comparing a
  role with `member`.
- **An app** is an OAuth client. A workspace's are made through ID's own endpoints, which put the
  workspace in the app's `metadata` (see "Apps a workspace adds"). The provider's own way,
  `clientReference`, reads the session's active workspace, which a person cannot see and ID does not use.
- **A first-party app** has no workspace. The deployment registers it. Track and Agents are
  first-party in Gateweave Cloud. Anyone with an account may use one, because the product checks its
  own membership afterwards.

Sign-up is open in Gateweave Cloud, behind Turnstile. A strange account gains nothing, because every
workspace app refuses non-members. On a self-hosted deployment, the first account owns the instance
and sign-up then closes, leaving invitations as the way in, unless the owner opens it.

## Sign-up

**The address is proven before the account exists, and the password comes after that.**

The usual form takes a name, an address and a password, then emails a link. That allows pre-account
hijacking: a stranger signs up with someone else's address and their own password. When the real owner
opens the link, the account is verified, and the stranger knows its password. Better Auth's link
verification does not clear that password, so this form cannot be made safe by adding to it.

So signing up has three steps, and only the last two touch the database's accounts:

1. The person gives a name and an address, and ID emails a 6-digit code. The code is stored hashed, for
   10 minutes and three tries.
2. The code comes back. Only now does the account exist, and it is verified from its first row.
3. The person chooses a password at `/welcome`. Leaving before this is fine: a password reset gives
   the account its first password.

Better Auth's `email-otp` plugin does steps 1 and 2. It is also a way to sign in, which ID does not
want, because signing in with only a mailbox would skip the password and two-factor.
`apps/web/src/server/auth/sign-up.ts` holds it to signing up:

- **A code never opens an account that exists.** An existing address gets an email that says so, with
  no code. If a right code does arrive, because an account appeared while it was still good, it is
  refused.
- **Every other way in is closed.** `/sign-up/email`, link verification and the plugin's other paths
  answer 404, and a database hook refuses any account that is not verified, which is what stops a
  GitHub account whose address GitHub has not verified.
- **Outside, an address with an account looks like one without.** Asking for a code and getting one
  wrong answer the same. "Expired" and "too many attempts" would give it away, so they use the same
  words too. Asking for a code, entering one and asking to reset a password all take at least a second,
  whatever the answer, which is more than the work behind them normally takes, so the time says nothing
  either.
- **Codes per address are capped** before a code is stored, because each new code resets the attempts.
  That holds the guesses against one address to about one chance in 33,000 a day, however many clients
  ask.
- **Notices about a person's own account have a cap of their own.** A changed password or address, a change
  that was asked for, spent password tries and a deleted account never share it with the emails anyone else
  can start for an address.

The first password goes through `/account/first-password`, which needs a session from the last day.
Setting a password outlasts a stolen cookie, so an old session cannot do it.

Changing a password takes the current one, at five tries a minute from one client address
(`auth/password-change.ts`). It ends every session whatever the request asks, since whoever knew the old
password may be why it is changing and may be the one asking, and it emails the person, which may be how they
first hear of it. Choosing a first password sends no such email, because it is the next step of signing up.

Removing a password takes the password, as changing one does, though no page offers it yet. Better Auth's
`/unlink-account` would take a recent session alone, and a password removed that way could be replaced through
the path above. So `auth/password-removal.ts` asks for it there, with five tries a minute from one client address.
Disconnecting GitHub still takes only the recent session.

A limit per address does little against a stolen cookie sent from many, so every path where a session shows a
password also shares an allowance per person (`auth/password-tries.ts`): 10 at once, refilling over an hour, within
30 that refill over a day. Those are changing or removing a password, turning two-factor on or off, replacing
recovery codes and deleting the account. It counts only requests with a session for that account, so nobody can lock
a person out with their address alone, and signing in is not part of it. Whoever holds the cookie can use it up, but
signing out everywhere asks for no password and a reset asks for no session. When it runs out the person gets an
email saying so and what to do, at most once a day and only at an address they have verified, because anyone can
sign up with a stranger's. The refusal does not wait for it.

Better Auth's `/verify-password` is closed. It would tell anyone with the cookie whether a password is right, with
only the default limit and no audit row, and nothing here uses it. `/get-access-token`, `/refresh-token` and
`/account-info` are closed too, since an account keeps none of a provider's tokens for them to give.

`apps/web/src/server/auth/routes.test.ts` lists every route that answers, so a Better Auth upgrade that adds one fails
until someone decides whether it stays open.

## Who owns a deployment

**On a new server, the first account owns it and sign-up closes behind it.** Someone who deploys ID for
their team should not find later that anyone could make an account there, and apps and Cloudflare Access
may trust whoever has one.

One row in `deployment` says who the owner is and whether sign-up is open. `apps/web/src/server/auth/deployment.ts`
asks it, and the triggers in `0014_deployment_hold.sql`, `0015_workspace_way_in.sql`,
`0018_sign_up_allow_way_in.sql` and `0028_inviter_still_may.sql` hold it.

- **Closed means an address needs a way in:** a place on the owner's list, an invitation from the owner, or a
  pending one from a workspace the owner runs, as its owner or an admin, whose sender may still invite
  there. Neither invitation lasts past its expiry, and an owner's goes with the account it made.
- **The owner's list is a way in that does not run out.** `sign_up_allow` holds addresses, lowercased, and
  domains written with a leading `@`. A domain covers addresses at exactly that domain: `@example.com` lets in
  `ada@example.com`, and not `ada@mail.example.com` or `ada@notexample.com`. Unlike an invitation, an entry is
  not used up by the account it let in, since the list is the owner's to change and nothing else reads it.
  Taking an entry away stops the next account and leaves those already made. At most 5,000 entries, held by
  the trigger `sign_up_allow_is_capped` as well as the endpoint, and a note of at most 200 characters, held by
  a `CHECK`. It is a way in only while sign-up is closed, and only checked where an account is made, so it
  adds nothing to the sign-in path. **It is personal data about people who may have no account:** the page
  that shows it is the owner's alone, the audit log records that an entry was added or removed and of what
  kind (`address` or `domain`), and never the entry, and the owner's note is their own words.
- **The database refuses the rest, whatever makes the account.** The hook in `auth/config.ts` asks first so
  that the answer has words, including at the sign-in page for someone coming back from GitHub. A way of
  making accounts added later that forgets to ask still cannot make one. A missing row counts as closed.
- **Outside, an address with no way in looks like any other.** Asking for a code gets the same answer in
  the same time, and nothing is stored or sent. That comes before the cap on codes per address, so a stranger
  cannot use up someone's codes ahead of their invitation, or learn from the cap who has been invited. The
  address is asked about as the plugin will read it, lowercased first, since the Kelvin sign is only a `k` then.
- **A code does not outlast the way in.** If the invitation goes while a code is on its way, the right code
  is refused, and so is the second of two people who asked while the server had no accounts.
- **On a closed server, only the owner makes workspaces, and only those the owner runs can invite.** A
  workspace's invitation is a way in, so anyone who could make a workspace could let in anyone at all. Those
  the owner makes admins of a workspace can invite to it. One made while sign-up was open is its maker's, so
  closing sign-up closes it: it can invite nobody, whoever they are, which tells its admin nothing about who
  has an account, and what it already sent makes no accounts. Someone with an account can still accept. Its
  admins cannot make the server's owner an admin of it either, which would open it again with no word from them.
- **An upgrade changes nothing for a deployment that has accounts.** It stays open, with its oldest account
  as the owner, and only the owner's name is new.

Two people cannot both be first: D1 runs writes one at a time, and the second finds an account there. Until
the first account exists, though, the first to arrive is the owner, whoever they are, so a new server should
be claimed as soon as it is up, as [self-hosting.md](self-hosting.md) says.

**The owner has a page, `/server`, linked from their account,** and its paths under `/deployment/` answer
everyone else with a 404, as if they were not there. Opening sign-up and making an invitation also want a
recent sign-in, because each lets others in and would outlast a stolen cookie. So does adding or removing
an entry on the list, whose paths are `/deployment/allow/list`, `/deployment/allow/add` and
`/deployment/allow/remove`. The list shows, for each entry, whether an account with that address or at that
domain exists, which only the owner can ask, and the page searches it in the database, not in the browser.

**A closed server can say where to ask for an account.** `SIGN_UP_REQUEST_URL`, an https address, makes the
sign-up and sign-in pages show "Ask for access" while sign-up is closed. Anything that is not https, or has a
name and password in it, is left out, as the legal pages' addresses are. Gateweave Cloud sets it to
`https://gateweave.com/waitlist`.

**An invitation from the owner is a link, `/join#<token>`.** The token is 32 random bytes, of which only the
SHA-256 is kept. In the part after the `#` a browser sends it to nobody, and the page reads it with a POST,
so no URL in a log or a Referer holds it. It works once, for 7 days, and asking again replaces it. Whoever
opens it chooses a name and a password in one go, and the account exists only then. With email the link goes
to the address, so opening it proves the mailbox as a code would, and that address can use a code or GitHub
instead. An address that already has an account cannot be invited.

**A server that sends no email has no way to prove an address.** So there the owner's word stands in for it:
the owner gets the link to pass on, and whoever opens it has an account verified as that address. That is
the owner's to answer for, as they could write the row themselves. And the first account of a server with
neither email nor GitHub is claimed at `/signup` with a name, an address and a password, a path that answers
404 once there is an account and on any server that can prove an address.

**Nor can it send anyone a reset link, so the owner can make one.** `/deployment/password-link` writes the row a
reset email's link leads to, so what the person does next goes through `/reset-password` as anyone's reset does:
the breached-password check, one use, and every session ended, which tells the apps. Two-factor sign-in and
passkeys stay as they were, so where the person has them the link alone gets nobody in. It is a way into someone
else's account, so it holds to more than an invitation does:

- It answers 404 on a server that sends email, where people can do this for themselves. So Gateweave Cloud's
  operator has no such thing.
- It wants the owner's password, where they have one, as well as a recent session, and spends the same allowance
  per person as the other paths where a session shows a password. A stolen cookie is not enough.
- The link lasts 24 hours rather than a week. Asking again deletes the earlier one in the same batch that writes
  the new one, or one gone astray would stay good after the person had used the new one.
- The person's activity names the owner, and says so again when the password changes. The row is the owner's to
  write anyway, as they run the database, so what this adds is that the person can see it.

Better Auth stores only a SHA-256 of a reset token's identifier and hashes what it is given the same way when
looking it up, as invitations do. The row is kept as `reset-password-sha256:` and the hash, a non-secret prefix,
so asking again can take the earlier link away. It is not `reset-password:` and the hash: when the hashed lookup
misses, Better Auth also looks a token up under its plain identifier, `reset-password:<token>`, so sending the hash
read from such a row as the token would reach it. Nothing a caller sends is looked up under the prefix used now.
Upgrades ended every reset link stored a former way, which is safe because whoever holds one asks for another.
Whoever can read the database no longer gets a usable token, though the owner could write one on a server like
this because they run the database.

## Signing in with GitHub

GitHub is a second way to prove an address, under the same rule: no account without a verified one.

- **ID asks for `user:email` and nothing else.** That is enough to read someone's verified addresses,
  and it keeps the consent screen short. Each environment has its own OAuth App, since one has a single
  callback URL. An OAuth App rather than a GitHub App, because signing in with a GitHub App asks to
  "act on your behalf", and ID does not.
- **ID keeps none of GitHub's tokens.** It asks who someone is once per sign-in and never calls GitHub
  for them afterwards, so a token it does not store cannot leak.
- **A verified address that matches an account signs in to it.** An account's address is always
  verified, so both sides have proven it, and Better Auth links them. An address GitHub has not verified
  neither makes an account nor reaches one. On a server that sends no email the account's side rests on the
  word of whoever opened a link, so nothing links: otherwise whoever held a stray link would keep a password
  to the account of the person it was for, who would see nothing wrong.
- **The link is to the GitHub account, not its address.** Someone who changes their address on GitHub
  stays the same person in ID, with the address ID already has.
- **A refusal comes back to `/login` as a code,** because it ends in a redirect. The page turns known
  codes into its own words and shows nothing from the URL, or a link could put any text on the page.

## Passkeys

Passkeys need no address first: the button on the sign-in page, or the browser's own offer under the
email field. They are off on a deployment without `BETTER_AUTH_URL`, like the issuer, because each one
is bound to that host for good and cannot be moved.

Better Auth's passkey plugin does the WebAuthn. What it does by default falls short of being the way in
to everything else a person uses, so ID differs in these places:

- **User verification is required,** not `preferred`, so a stolen security key with no PIN will not do.
  The browser is told so too, or it could skip the fingerprint reader and be refused with no way to put
  it right. Before 1.7.16 the plugin ignored this when checking, so `test/passkeys.test.ts` holds it to it.
- **The credentials are discoverable,** since there is no address to look someone up by first.
- **The expected origin comes from settings, and is the only one.** Without that the plugin also takes
  any trusted origin the browser reports.
- **A credential id is unique across all accounts,** as the specification asks. The plugin keeps a plain
  index and looks passkeys up by that id alone.
- **A new passkey is named from its authenticator or the device,** not by the person. The name the plugin
  asks for would also replace the address in the operating system's list of passkeys, where people need
  to tell their accounts apart.
- **A registration cannot start a session.** The plugin offers `createSession`, but a passkey is added
  from an account page, by someone already signed in.
- **Removal goes through ID's own endpoint.** The plugin's would let someone remove their last way to
  sign in. ID's is one conditional `DELETE`, so that removing two passkeys at once cannot get past the
  rule. Another passkey counts, a password counts, and so does GitHub on a deployment that still has it.
- **Adding and removing need a recent sign-in,** so that someone at an unlocked computer cannot make
  themselves a way back in or take away the owner's. Removing one, and adding one to an account that
  already has a second factor, also need a session that showed two: see "Adding a second factor" and
  "Taking a second factor away". Renaming one needs neither.
- **Names have a limit, and each step has a rate limit of its own.** The plugin has neither.

A passkey is a way to sign in like any other: someone whose only one is a passkey is not sent to choose a
password on the way to an app, and is still subject to "Who may sign in", after which they carry on to
it as they would after a password.

### One sign-in per page

The sign-in page offers a password, GitHub and a passkey at once, and the browser's offer under the email
field waits for as long as the page shows. On the way to an app that is longer than it looks: GitHub, ID
and the app answer each other with redirects, so the page is still there, and still running, until the
app has answered. A passkey chosen in that time used to sign the person in a second time. The provider
answered it with a second code for the same request, the page set off for the app again, and that
cancelled the first return after the app had used up its one-time `state`: the person landed on the app's
error page, signed in to nothing.

So a page runs one attempt at a time (`lib/sign-in-latch.ts`). Whatever starts one takes the page's
latch: a button, the form, or the request that sends a passkey's answer to be checked. While it is taken
the offer in the field is ended and the buttons are off. It is given back only when the attempt has
failed, which brings the offer back too. An attempt that worked keeps it, since the browser is leaving,
and a page the browser brings back as it was left (`pageshow` with `persisted`) starts free again.

- **A page that is leaving says so.** A browser has no event for someone pressing Stop on the way, or for
  an app that never answers, and the buttons are off. So the page shows "Taking you there…", and after
  five seconds "Still here? Reload the page to try again." with a button that does.
- **It gives itself back only where nothing came of the attempt.** GitHub is the one way that hands the
  browser to someone else before anyone is signed in. Fifteen seconds after it left, a page that is
  still showing, in a tab someone is looking at, asks ID whether the session is the one it began with
  (usually none). If so it stops the browser from following that trip any further, asks once more, and
  on a second yes frees the latch: GitHub's answer had not reached ID when the trip was stopped, so no
  code was made and no app has heard of it. Leaving takes about two seconds when it works, so fifteen is
  someone who has waited, and being right does not depend on the number. With a new session the page
  stays taken and the browser is left alone, because a code may be with the app. For the same reason a
  password, a passkey and a second factor never give the page back: they leave with someone signed in.
- **The check that a person is there holds only "Sign in".** The page is taken for a password when its
  request is about to be sent, after Turnstile has answered. It can ask for a click or never answer, and
  GitHub and the passkey work meanwhile. One of them started in that time drops the password.
- **The email field asks for a passkey only while the page is free.** Its `autocomplete` loses `webauthn`
  while an attempt has the page, without which the browser's offer cannot start. An offer whose options
  were still on their way when the passkey button was pressed would otherwise start after the button's
  ceremony and end it, since a browser runs one.

- **Ending the ceremony is not what stops a second sign-in.** `WebAuthnAbortService.cancelCeremony()`
  only ends a request the browser has waiting. It does nothing to an offer whose options are still on
  their way, which starts when they arrive, nor to one the authenticator has just answered. The plugin's
  client has no way to end either. What it does take is a hook on the request that sends the answer, so
  the latch is asked there, and an answer that arrives while another attempt has the page is never sent.
- **The provider would still answer twice.** It keeps nothing about a request it is waiting on: the
  request is the signed query in the page's address, good for ten minutes, and any response that sets a
  session cookie while a page sends it back is followed by the authorization. Refusing the second would
  take a row per signature, with a unique index to make the first use win, written inside the plugin's
  own hook between the session and the code. That is a migration and one more change to a patched
  dependency for something only ID's own page could do, so it is not done. What went wrong was the page
  setting off twice, and the latch is what stops that.

## Two-factor sign-in

Someone who turns this on is asked for a code from an authenticator app every time they sign in with a
password. A passkey with user verification is already two factors, and GitHub has its own sign-in, so
neither asks. That is also why only someone with a password is offered it: it would protect nothing else
they have. The account page says what it covers, since a person choosing it should know.

Better Auth's two-factor plugin does the TOTP. ID differs from what it does by default in these places:

- **It runs before the provider.** Hooks run in plugin order, and the provider's carries on to the app when
  it sees a session being set. The plugin's is what takes the session away while a code is owed. In the
  other order a password alone would make a code for the app, which `test/two-factor.test.ts` checks by
  counting codes in the database, because the response alone would not show it.
- **A code works once.** The plugin takes one for as long as it is valid, a minute and a half with the
  step either side, so anyone who saw it could use it again, and RFC 6238 says a verifier must not.
  `RateLimiter` holds each person's code for two minutes, and it is claimed before it is checked, because
  checking first would let two requests with one code both through. A wrong code claimed this way harms
  nothing: it gets the same answer as any wrong code, and a repeat of it costs no attempt.
- **A code from a session only confirms a new authenticator.** Once two-factor is on,
  `/two-factor/verify-totp` with a session is refused with 403. A sign-in's code is entered without one,
  and showing a factor inside a session is `/account/confirm-factor/totp`, which counts tries per person
  and takes each code once.
- **No device is remembered.** The plugin offers 30 days without a code, which is a password alone for 30
  days.
- **Nothing goes by email.** A mailbox already resets a password, so one mailbox would be both factors.
  For the same reason a reset by email leaves two-factor on, and the next sign-in asks.
- **The key is shown once.** The plugin's `get-totp-uri` would show it again to anyone with the password
  and a session, and that is a second authenticator the person never hears of.
- **Turning it off and replacing the recovery codes take a session that showed two factors,** on top of the
  password the plugin asks for: see "Taking a second factor away".

Recovery codes are encrypted, not hashed as you might expect. The plugin compares them after decrypting,
and the authenticator key beside them has to be readable and guards the same thing, so hashing them would
add little. Both are encrypted with `BETTER_AUTH_SECRET`, like the signing keys, so replacing that secret
outright makes them unreadable, and everyone with two-factor on could then not sign in with a password
until `two-factor:remove` is run for them. They have one case and nothing that looks like something else,
since they may be read off paper, at some cost in length: about 50 bits each, against the limits below.

Guessing is held down at three levels: three tries per 10 seconds from one client address, through the
durable limiter; five tries at one challenge before the password is wanted again; and ten wrong codes in a
row, across challenges, lock out codes for that person for 15 minutes. A challenge lasts 10 minutes, and
is not a session: nothing that needs one accepts it.

Turning it on or off replaces the session, which is how the plugin does it. Apps signed in from the old
session get a back-channel logout, and the page says they will ask the person to sign in again. Replacing
recovery codes does not.

**Someone who has lost their authenticator** has a recovery code, then a passkey or GitHub if they added
one. A recovery code or a passkey also lets them turn two-factor off and set it up again. GitHub signs them
in to ID and no more than that: its session showed one factor, and does not turn two-factor off. Someone
with no recovery code and no passkey needs whoever runs the deployment, on purpose:

```sh
bun run --cwd apps/web two-factor:remove --env cloud --email someone@example.com
```

Whoever runs it has to be sure who is asking, which ID cannot help with, and the person's activity says it
was done for them. Their sessions stay, since they lost a device and nobody said someone else has it.

**Someone who has lost their only passkey,** and has no authenticator, is in the same place: removing a
passkey takes a session that showed two factors, and they have none to show. `passkeys:remove` takes the
same arguments and removes every passkey they have, since whoever runs it cannot tell one from another.
Their activity says so in one line, their sessions stay, and with no second factor left they add a new
passkey from an ordinary sign-in. It asks the same care: this is what stands between a stolen password and
the account. "An ordinary sign-in" means they still have another way in: a password, GitHub or a code
by email. The script makes none. Someone whose passkey was their only way in has to get one first, which
is not this script's work: whoever runs the server checks which ways of signing in it offers them before
removing the passkeys, and leaves the passkeys alone if there is none.

```sh
bun run --cwd apps/web passkeys:remove --env cloud --email someone@example.com
```

**Apps cannot be told how someone signed in.** The provider strips `amr` from custom claims and always sends
`acr: "0"`, so no app can require a second factor through its tokens. A rule that does lives in ID's own
check at authorization: see "A workspace that requires two-factor sign-in".

## Workspaces

A workspace is a group of people who will share apps. Better Auth's organization plugin keeps the rows,
and `apps/web/src/server/auth/workspaces.ts` decides what reaches it. A workspace has a name, an address,
members, invitations, apps and groups.

**Every request to the plugin goes through a gate first.** Ten paths have a rule. Anything else answers
404, including the plugin's teams and custom roles and whatever a later version adds, so an upgrade
opens nothing. Each rule has a strict body and names the workspace in it, so a field the plugin would
accept and no page sends, such as `metadata` or `userId`, is refused. The session's "active workspace" is
not used: a person cannot see it, so a request that leans on it can act somewhere they did not mean.

`can`, in `lib/workspace.ts`, says who may do what, and the server and the pages both ask it. Rights are
granted by name, so a role this build has not heard of has none.

|                                              | Owner  | Admin            | Member |
| -------------------------------------------- | ------ | ---------------- | ------ |
| See the workspace and its members, and leave | Yes    | Yes              | Yes    |
| Rename, invite, see and withdraw invitations | Yes    | Yes              | No     |
| Add and change apps, make and manage groups  | Yes    | Yes              | No     |
| Require two-factor sign-in for its apps      | Yes    | Yes              | No     |
| Change a role, remove someone                | Anyone | Anyone but owner | No     |
| Make someone an owner                        | Yes    | No               | No     |
| Delete the workspace                         | Yes    | No               | No     |

- **To someone outside, a workspace does not exist.** One that exists answers them with the same 404 and
  the same words as one that does not. A member who lacks a right gets a 403, since they can see it.
- **Reads are ID's own endpoints** (`/workspaces/list`, `/workspaces/get`, `/workspaces/invitation`), which
  name their columns, so that a new column stays in the database. Writes stay on Better Auth's endpoints,
  for its origin check. A cookie that is only `SameSite=Lax` would not stop another `*.gateweave.com` host.
- **A workspace always has an owner,** because nobody could fix one without. The gate says so in words, the
  plugin counts too, and triggers in the `0006` migration refuse the change in the database, which holds
  when two owners leave at once and for anything else that ever touches a row. Whoever loses that race
  gets a 500, and trying again gets the proper refusal.
- **Deleting goes workspace first.** The plugin deletes the members first, which the triggers refuse, so a
  hook deletes the workspace and lets the database's cascade take the rest.
- **Deleting needs a sign-in from the last day.** It cannot be undone and takes everyone's place with it,
  so like a first password it has to outlast a stolen cookie.
- **Limits are on owning, not belonging.** One person can own 10 workspaces and be invited to any number,
  because nobody chooses their invitations. A workspace holds 500 members.

**An invitation goes to an address, and only an account that has proven that address can see or take it.**
For anyone else it answers 404, like one that does not exist. Someone with no account follows the link to
the sign-in page, and from there to making an account, with the address already filled in. The sign-up
above proves it, and the invitation is waiting.

- **An invitation makes an admin or a member.** An owner is made afterwards, by another owner, so that a
  mistyped address cannot hand a workspace to a stranger.
- **The email can reach anyone, so it can say little of what a stranger chose.** The subject is fixed. The
  workspace's name cannot hold a link or characters that hide text, and the sender appears by the address
  they proved, never by the name they chose. When this workspace requires two-factor sign-in for its apps,
  the email tells an invitee who already has a passkey or authenticator to sign in with it before opening
  a connected app. Someone without either is sent to their account page to set one up after joining.
  A workspace without that rule gets no extra step. A failed read of the rule omits the optional guidance
  but still sends the invitation, so re-inviting does not cancel the old link without sending its replacement.
- **Sending is limited** to 30 an hour and 100 a day per person and 3 a day per address, whoever sends
  them. That last one sits well under what an address can be sent in all, so nobody can use up what it has
  left for a sign-up code or a password reset by inviting it.
- **It lasts 7 days.** Asking again replaces it, and the old link stops working. The cron deletes expired
  ones, since an address in one may have nothing to do with this deployment.
- **It counts only while the person who sent it may still invite there**, as an owner or admin. Once they
  leave the workspace or lose that role, it is no longer offered, and taking it answers that it no longer
  counts and to ask an owner or admin there for a new one. Declining it still works. Admins can see and
  withdraw it as before.
- **The page does not claim that the email went.** It is sent after the answer, so the page cannot know. Each
  open invitation has its link to copy, for those who may invite. It is the link the email carries, and no
  use to anyone who has not proven the address.
- **On a deployment that sends no email, an invitation waits to be found.** It is under Workspaces for
  someone once they have an account with that address, and the page tells whoever made it to say so
  themselves. See "Who owns a deployment" for how someone gets an account there.

## Changing the email address

**The account keeps its old address until a code sent to the new one comes back.** `auth/email-change.ts`
does it, at `/account/email/request` and `/account/email/confirm`. Better Auth's `/change-email` and the
`email-otp` plugin's two change paths stay closed: a session or a mailbox alone would be enough for them,
and a mailbox must never be a way around the password and two-factor.

- **A cookie is not enough.** Both steps need a session from the last day. An account with a passkey or an
  authenticator also needs a confirmation (above) at both steps, however the session was made. An account
  with a password shows it when asking, out of the allowance every password path shares. An account with
  neither, such as one made with GitHub alone, has the recent sign-in only, as deleting it does.
- **The code** is 6 digits, stored as an HMAC under the server's secret, good for 10 minutes and three tries,
  counted by the statement that reads it. It works only in the session that asked. Asking again replaces it.
  An account may ask 3 times an hour and 6 a day.
- **The address the account has is told** when a change is asked for, and again once it is made.
- **Another account's address answers as a free one does.** No code is sent to it, and its owner is told
  that someone tried. No account can move to an address that has one: the update says so itself.
- **On success** every other session ends, through the path that tells apps, and the account's OAuth tokens
  are revoked except those of the session that stays. Reset links sent to the old mailbox stop working.
- **The account is the same account.** The pairwise `sub` does not change, so products that key their users
  by it keep them; `email` is a claim that can change. Passkeys, the password and a GitHub connection stay.
  ID tokens already issued keep the old address until they end. Invitations sent to the old address stay
  with that address. The sign-up list and invitations decide who may make an account, not who keeps one.
- **It is offered only where ID sends email** and has a `BETTER_AUTH_URL`, without which nobody could
  confirm a factor.

## Deleting an account

**Someone deletes their own account on the account page, and it goes at once.** `auth/delete-account.ts` does
it, at `/account/delete`.

- **It takes a session from the last day, and the password if the account has one.** So a stolen cookie is not
  enough wherever there is a password to ask for, and removing the password first takes the password too. Five
  tries a minute from one client address and the allowance per person hold down guessing, as on the other paths
  that ask for one. An account
  with only GitHub or a passkey has a recent session and nothing else to show.
- **Two people have to stay.** The only owner of a workspace hands it over or deletes it first, and the answer
  names each one. Whoever runs the server stays until someone else does, as [self-hosting.md](self-hosting.md)
  says. The answers have words because the code asks first. The triggers `member_delete_keeps_an_owner` and
  `deployment_keeps_its_owner` hold it whatever asks. The page asks the same two questions before it shows a
  field for the password (`/account/delete/check`, which reads, about whoever asks), and says what stands in
  the way with a link to each workspace. That is a courtesy: deleting asks again, since either answer can
  change in between.
- **Better Auth's `/delete-user` stays off.** Its `internalAdapter.deleteUser` removes the sessions, then the
  ways of signing in, and the user last, so a trigger refusing that last step would leave someone with no way
  back. This ends the sessions through the adapter, so that the provider's hooks send back-channel logouts,
  and then deletes the user in one statement. Foreign keys take everything else with it, or a trigger refuses
  all of it. That can happen if someone else leaves a workspace in the moment between. The request fails with
  no reason given, and by then the person is signed out and the apps have been told. They still have their
  account, and signing in again gets them the reason. When two devices ask together, only the request that
  removed the row writes it down and sends the email.
- **Apps keep their own copy.** Every app's tokens go with the account. A first-party app signed in through a
  session that is still alive also hears that it ended. One whose session with ID had already ended does not,
  and neither does a workspace app, since those have no back-channel logout yet, so someone can stay signed in
  there until the app's own session runs out. What an app holds about the person is its own: on a self-hosted
  server it is out of ID's reach, and Track and Agents keep their own accounts on purpose. The page and the
  email say so.
- **What stays:** the audit log's rows, which have no foreign keys and last their 90 days, and an app's
  `added_by`, as the app list expects of someone who has left. A workspace keeps the apps they added and the
  groups they were in. Each workspace they left gets a `member_left` row, for the view its admins will have.
- **What goes that others might notice:** invitations they sent that nobody has taken, since
  `invitation.inviter_id` cascades. Leaving a workspace is different, as above.
- **The address is free afterwards.** A new account with it starts from nothing, and on a closed server it
  needs a new way in.

## Who may sign in

Three rules, in this order:

1. **The address is verified.** No account exists without that, as above, and the check stands
   anyway. Apps and Cloudflare Access trust the `email` claim, and rules such as "anyone at acme.com"
   depend on it.
2. **The person belongs.** A workspace's app admits only that workspace's members.
3. **The app's rule passes.** An admin can narrow an app to some of its workspace's groups.

**The check fails closed.** If it cannot name the app or the person, it refuses. This is not a
style preference. The first version of the check, in the proof below, read the client id in the
wrong form, got nothing, and let everyone through while its tests for permitted people still passed.
Every test of this check must include a person who is refused.

It runs in two places:

- **At authorization,** in `postLogin.shouldRedirect`, which runs on every path to a code. The client
  id comes from `getOAuthProviderState()`, whose `query` is a serialized query string, not an object.
  A refused person goes to a page that explains why and gets no code. `prompt=none` gets
  `interaction_required`, and continuing past the page runs the check again.
- **At every token,** in `customTokenResponseFields`, which can throw `invalid_grant` and runs before
  any token is made. Authorization does not run on refresh, so without this a removed person keeps
  their access, and a code issued a moment before someone was refused would still work. This hook sees
  the client's metadata and not its id, so every app carries its own id in `metadata.app`.

Someone out of a workspace also loses what they already hold from its apps, in the same statement: a
trigger on `member` deletes their access tokens, refresh tokens and consent for them. Without that, an
access token would carry on for up to an hour. A token request that passes the check at the very moment
someone is removed writes its tokens after they have gone, with no consent behind them, and the trigger
in "Taking an app back" deletes each one as it arrives.

**Consent.** First-party apps skip the consent screen. Workspace apps never do, because `skip_consent`
on them would let any workspace's admin receive a member's address silently. The screen names the app,
the workspace that owns it and the host it sends people back to, from the app's own row, and says that
nobody has checked who runs it. Asked about an app they cannot use, it tells a person nothing.

### A workspace that requires two-factor sign-in

An owner or admin can say that their workspace's apps only admit people who signed in with a second factor.
It is off unless someone turns it on, and a workspace that has not is asked nothing new. It is a fourth
rule, after the three above, and it stands beside `maySignIn` rather than inside it (`signedInAsAsked`,
in `who-may-sign-in.ts`), because the answer is different: someone it refuses does belong, and is told what
to do about it, where someone who does not belong is told nothing.

- **The session remembers how it was made.** `session.sign_in_method` holds the audit log's word for it:
  `password`, `totp`, `recovery_code`, `passkey`, `github`, `code`, `invitation` or `claim`. A database
  hook writes it as the row is made, from the path that made it (`session-method.ts`). It takes no input, so
  `/update-session` cannot set it.
- **What counts as two factors:** a passkey, since user verification is required of every one; a code from an
  authenticator; and a recovery code. Those last two are only ever taken after the right password. A recovery
  code counts because it is what ID already takes in place of the authenticator's code, and works once:
  refusing it would let someone who lost their phone into their account and keep them out of their apps.
- **GitHub does not count by itself.** GitHub has its own second factor, and ID cannot see whether the person
  turned it on or was asked. Someone who came in through GitHub passes once they sign in here with a passkey,
  or with a password and a code. The pages say so. A provider is recorded by its own name, and one named
  like a way of signing in that counts as two is recorded as nothing, so that it could never pass for it.
- **Nothing counts as one factor.** A session made before the column has no method, and neither does one
  from a path nobody has decided about. Those are refused, so the person signs in again. Letting them through
  would undo the rule for as long as a session can be kept alive.
- **Sessions that replace one.** Confirming an authenticator to turn two-factor on makes the new session
  `totp`: the password was asked for and a code was shown. Changing a password keeps what the session it
  replaces had. Turning two-factor off makes a `totp` or `recovery_code` session `password`, and leaves a
  passkey's alone. A passkey removed later does not change the session it made.
- **Where it runs:** wherever the check above does. At authorization, in `postLogin.shouldRedirect`, by the
  session asking. At every token, in `customTokenResponseFields`, by the session behind the code or the
  refresh token, which the provider does not pass by itself (see "A patched dependency"). So a code handed
  out a moment before the rule was turned on buys nothing, and neither does a refresh token from a sign-in
  with one factor. It fails closed: a workspace it cannot read, or no session to go by, refuses.
- **A refresh lasts as long as the session behind it, where the rule is on.** A session that has ended
  cannot say how it was made, and the provider clears it from the token. So in a workspace with the rule on,
  signing out of ID, or a session running out after its seven days, ends what `offline_access` gave, and the
  app sends the person back to sign in. Off, a refresh token outlives the session as before, with three
  exceptions that hold either way: a changed password, a reset and "Sign out of everything" revoke the
  account's OAuth tokens except those of a session still signed in, as an address change does. Keeping the
  method on the token itself would lift this, and is not done.
- **What is already held is not taken away.** Turning the rule on deletes nothing: an access token from
  before it runs out within the hour, and a refresh token from a sign-in with one factor, or from a session
  that does not say how it was made, is refused the next time it is used. One from a sign-in with two
  factors goes on working while that session lasts, since it already meets the rule.
- **The workspace always says yes or no.** `organization.require_two_factor` is `NOT NULL` and defaults to
  false, and the check takes anything but a plain false as asking.
- **The page.** The provider knows one page for a refusal, `/no-access`. That page sends a member who lacks
  only the second factor on to `/second-factor`, which names the workspace and the app, says what counts
  and that GitHub alone does not, and leads to the account page to add a passkey or turn two-factor on.
  Someone who already has one is offered "Sign in again", which asks the provider for the app's request
  with `prompt=login`, so nobody is signed out to do it. Someone outside the workspace still sees
  `/no-access`, and asking `/second-factor` about an app they cannot use gets them the same. So does a
  member asking about a workspace that has not turned the rule on, or the page would say that it asks.
- **Turning it on or off** is `/workspaces/require-two-factor` (`workspace-two-factor.ts`), the only thing
  that writes `organization.require_two_factor`: the column takes no input, and the gate's bodies are strict.
  It wants a recent sign-in, since on it can end everyone's access and off lets a password alone back in.
  **And the admin's own session has to pass the rule, in both directions.** Otherwise an admin would be
  turned away from their own apps the moment it was on, and whoever held a cookie the rule refuses could
  take the rule away. The workspace's page says so before anyone presses anything.
- **Apps with no workspace are not asked about.** Nobody could ask on their behalf, and the products check
  their own membership.

### Adding a second factor

The rule goes by how a session was made, so whoever can add a passkey or an authenticator to an account can
pass it. What may be added, and from where, is decided in `another-factor.ts` and held to in hooks on the
plugins' own endpoints, not only on the account page.

- **Someone who already has a second factor adds another only from a session that showed two.** Once
  two-factor sign-in is on, or the account has a passkey, a session that is not `passkey`, `totp` or
  `recovery_code` is refused with 403 at both steps of adding a passkey
  (`/passkey/generate-register-options`, `/passkey/verify-registration`), at `/two-factor/enable`, and at
  confirming an authenticator (`/two-factor/verify-totp` with a session, while two-factor is still off).
  Without this, one factor would be enough to make the other: whoever held only a member's GitHub account
  could sign in with it, add a passkey of their own and sign in with that, and whoever held only the
  password of someone whose second factor is a passkey could turn two-factor on with it. Both steps of a
  passkey are checked so that what a session with two factors began, one without cannot finish. The account
  page says so in place of the button.
- **A first second factor is taken on trust.** Someone with neither adds one from a session with one factor:
  there is nothing else they could show, and nobody could otherwise ever meet the rule. So **the rule does
  not mean that one stolen factor is never enough.** It means that every sign-in an app gets used two. For an
  account that has no second factor yet, whoever holds its password or its GitHub account can enrol their
  own and pass. A workspace that needs more has to see its members enrolled before it relies on the rule.

### Taking a second factor away

An account with no second factor takes its next one on trust, so whoever can remove a person's second factor
can then enrol their own. Taking one away is therefore held to the same rule as adding one, in the same
hooks.

- **A session that showed one factor takes no second factor away.** Removing a passkey
  (`/account/remove-passkey`), turning two-factor off (`/two-factor/disable`) and replacing the recovery
  codes (`/two-factor/generate-backup-codes`) are refused with 403 unless the session is `passkey`, `totp`
  or `recovery_code`. This is on top of what each already asks: a recent sign-in and another way in for a
  passkey, the password for the other two. Without it, whoever held only the password or the GitHub account
  of someone whose second factor is a passkey could remove the passkey and add their own. And a device
  signed in with the password before two-factor was turned on, or GitHub's session with the password
  typed in, could turn it off or hand itself new recovery codes.
- **Any passkey, not only the last.** A person with two passkeys is not asked less. Renaming one takes
  nothing away, and needs no more than a session.
- **Only what is there.** Someone with two-factor off who asks to turn it off gets the plugin's own answer,
  and someone with no passkey who names one gets the 404 a missing passkey gets.
- **Nothing else removes one.** The passkey plugin's own `/passkey/delete-passkey` and the two-factor
  plugin's `/two-factor/get-totp-uri` are closed. A password reset signs nobody in, leaves two-factor on
  and touches no passkey. Deleting the account takes them with it, and leaves nothing to sign in to.
- **The account page says so in place of each control,** as it does for adding.

**Someone who has lost their second factor** can still sign in to ID with what is left. What they lose is
the workspace's apps and, as an owner or admin, changing the rule, since both want a session with two
factors. Nobody can turn the rule off to let themselves in, and that is the point of asking the admin's own
session. The ways back, in the order to try them:

- **A recovery code,** after the password. That is a session with two factors: it reaches the apps, may
  change the rule, may add or remove a passkey, and may turn two-factor off. To move to a new
  authenticator, turn it off and on again: with no second factor left, the new one is a first.
- **Another second factor they still have,** such as a passkey on another device, or the authenticator
  for someone who lost a passkey. From that session they remove what they lost and add its replacement.
- **Nothing left but a password or GitHub:** whoever runs the deployment, who has to be sure who is asking.
  `two-factor:remove` turns two-factor off for someone with no authenticator and no recovery codes, and
  `passkeys:remove` removes the passkeys of someone who lost the only one ("Two-factor sign-in" above).
  What is left then signs them in, and they set up a second factor again, as a first one.

So losing one's only second factor costs a request to the operator, where it used to cost nothing. That is
the price of the rule meaning anything once a person has enrolled.

### Confirming a second factor in place

A person signed in with one factor could always reach the account page, but everything on it that
manages a second factor used to be out of reach: the gates above want a session that showed two, and
getting one meant signing out and in again. Confirmation closes that gap without loosening the
gates. At `/account/confirm-factor/passkey-options` and `/account/confirm-factor/passkey`, or at
`/account/confirm-factor/totp`, someone shows a factor they already have — a passkey of their own,
or a code from the authenticator that is actually on — inside the session they already hold. When it
checks out, the server writes a timestamp onto that session's row, and for the next ten minutes the
gates above treat the session as one that showed two factors. Nothing else follows.

- **Confirmation is not sign-in.** The endpoints never create, replace or rotate a session and never
  send a cookie, so they go nowhere near `/passkey/verify-authentication` or the sign-in branch of
  `/two-factor/verify-totp`, which do. How the session was made stays what it was: a workspace that
  requires two-factor sign-in still goes by `signInMethod`, and a confirmed password session does
  not pass it, does not satisfy the OIDC provider, and does not move the freshness check in
  `workspace-access.ts` or anything a password, a provider link or deleting the account asks.
- **Only the factor-management paths open.** Adding or removing a passkey, turning two-factor on or
  off, confirming the enrollment code and replacing recovery codes: those gates read the timestamp
  and step aside while it is within ten minutes, checked on every request. Using the window never
  extends it, so a ceremony that outlasts it fails its second step. The same ten minutes also stand
  in for a recent sign-in on the three passkey paths alone — registration's two steps and removal —
  because showing a second factor just now is proof of the same kind as a fresh sign-in. The
  session's own times are never rewritten to get this.
- **The account comes from the session only.** Nothing a request carries may name the person, a
  credential or an address. Every failure answers the same "could not confirm", so which factors an
  account has is no easier to learn with a stolen cookie than without. A passkey ceremony uses
  discoverable credentials with an empty `allowCredentials`, so it leaks no credential ids; the
  challenge is stored against the session's own id, is spent as it is read, and lives five minutes.
  The server then wants the credential's row to belong to the person and the user handle to match —
  another account's passkey signs fine and still fails — and user verification is required, as at
  registration. Registration derives the handle with HMAC-SHA-256 under `PASSKEY_HANDLE_SECRET`,
  so knowing the account id alone cannot reveal it. Rotating this secret requires re-enrollment of
  earlier passkeys for in-place confirmation. Signing in only needs the credential id and its proof.
- **A code is claimed before it is checked.** At sign-in the claim runs under the challenge cookie,
  which an in-session request does not have, so without this a code offered from a session could be
  replayed for its ninety seconds. Confirmation claims `${userId}:${code}` first, in the same store,
  and two-factor must actually be on: a secret left over from before it was turned off is not a
  factor anyone has.
- **Tries are per person, not only per address.** Better Auth counts per client and path, which
  guesses spread across many addresses slip past. Confirmation attempts share one durable allowance
  per person across both factors, spent before anything is checked, on top of the per-path limit
  every auth path has. Failures are written to the audit log with their factor class, and show on
  the person's activity page as failures do.
- **The column cannot be offered and is never inherited.** `factorConfirmedAt` takes no input, so
  `/update-session` cannot set it, and the session-create hook writes null on every new row: a
  replacement session, as changing a password or confirming an authenticator's code inside a session
  makes, starts without a confirmation whatever the session it replaces held. Turning two-factor off
  replaces nothing: the session it happened in keeps whatever window it had, which the ten minutes
  still end. The gates read the database row itself, so
  nothing a cached session says can widen them.

## Signing in to an app

An app sends someone to the authorization endpoint, and the provider decides where they go next. Each
page it sends them to gets the app's request in its query, signed, and the auth client's
`oauthProviderClient` sends that query back with every POST from the page. The provider's answer says
where to go, and the auth client goes there. So the pages have three duties, all in `lib/oauth-flow.ts`
and `lib/search.ts`:

- **Keep the query as it is.** The signature covers each value. The router's default reads values as
  JSON and writes one value per name, so `state=1e5` came back as `100000` and the repeated `ba_param`
  as a JSON array, and it rewrites the URL to match. So `router.tsx` parses queries as plain text, and
  these pages validate with `z.looseObject`, since `z.object` would strip the request out of the URL.
- **Take it along.** Links between `/login` and `/signup` carry it, and so does GitHub's way back when
  someone is refused. A session is no reason to leave these pages either: someone signed in only reaches
  them when the app asked, with `prompt=login` or `max_age`.
- **Do not navigate.** The auth client is already on its way, and a second navigation would cancel it.

| Page         | When the provider sends someone there                                               |
| ------------ | ----------------------------------------------------------------------------------- |
| `/login`     | Nobody is signed in, or the app asked them to sign in again.                        |
| `/welcome`   | They have only proved an address, so have nothing to sign in with next time. Or the |
|              | app sent `prompt=create`: signed out, this page passes them to `/signup`; signed in |
|              | with a way to sign in, it tells the provider they are done.                         |
| `/consent`   | The app sent `prompt=consent`. Workspace apps will always come here.                |
| `/no-access` | The check above refused them. They can use another account, or go back to the app,  |
|              | which gets `access_denied`. A member who lacks only the second factor their         |
|              | workspace asks for goes on from here to `/second-factor`.                           |

The check does not depend on any of this. A page that sends the wrong thing gets a bad signature, and
a person who skips a page runs into the same checks at the next one.

**The signature runs out after 10 minutes,** which an open page can outlive. No retry can help then,
so the provider's error becomes a "Start again" link, which asks for the app's request afresh.

**Resetting a password leaves the flow.** The link arrives by email, often in another tab or on another
device, so it ends at the account page. The way back is the tab the person left: the app asks again, and
now they pass straight through. The email saying an address already has an account does the same.

**A form cannot be sent before the page's script runs.** Sent that early, the browser would submit it
itself as a GET, with the password in the URL, where history and logs keep it. Pages reached by a full
navigation, which all of these are, have that moment on every load, so `LiveButton` arrives disabled.
A browser will not submit a form whose default button is disabled, not even with Enter.

## Tokens

These values are permanent once real apps depend on them. Changing one signs everybody out of every
app or breaks every integration, so each is decided here and not left to a default.

| Value            | Decision                                                               | Why                                                                                     |
| ---------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Issuer           | The bare origin, with discovery at `/.well-known/openid-configuration` | It is typed into customers' app settings. `/api/auth` is an implementation detail.      |
| Signing          | RS256 (`jwks.keyPairConfig.alg`)                                       | OpenID Connect requires it, and libraries expect it unless told otherwise.              |
| Subjects         | Pairwise for every app (`pairwiseSecret`)                              | With one shared issuer, a public `sub` would let unrelated customers match a person up. |
| `pairwiseSecret` | Generated once, never rotated                                          | Rotating it changes every subject, so every app would see new people.                   |
| Token prefixes   | `gwid_at_`, `gwid_rt_`, `gwid_cs_`                                     | Better Auth's docs call them effectively immutable.                                     |

**A deployment is a provider only when it says so:** `BETTER_AUTH_URL` and `OIDC_PAIRWISE_SECRET` both
set. The issuer is the origin of the first. It is never taken from a request, whose Host header belongs
to whoever sent it. Without both, discovery and every provider path answer 404, so a deployment that
has not set them up has no provider rather than a wrong one. The secret stands alone, and is not derived
from `BETTER_AUTH_SECRET`, so that replacing the session secret leaves every subject where it is. A
Worker's secrets cannot be read back through Cloudflare's API, and deleting the Worker deletes them, so
keep a copy of this one somewhere else when you generate it.

Other rules:

- **A subject is derived from the host of the app's first redirect URI** and the person's id. Moving an
  app to a new host therefore gives everybody a new subject in it, so register the host it will keep.
  `test/oidc.test.ts` pins the derivation, so that an upgrade of Better Auth cannot change it unnoticed.
- **Signing keys rotate** every 90 days, and an old key stays published for 30 more, which is longer
  than any ID token lives. Private keys stay encrypted at rest with `BETTER_AUTH_SECRET`. A new key signs
  as soon as it exists, because Better Auth has no way to publish one first. So an app that fetched the
  JWKS in the seconds before a rotation can fail to verify one sign-in until it fetches again, which
  clients do when they meet an unknown key. Four times a year, this is accepted.
- **Changing the signing algorithm takes more than ID.** An app learns what it may accept from discovery.
  ID makes a key of the new algorithm when discovery, the keys or a token is first asked for, so that an app
  that has read the new answer never gets anything else. An app that read the old one is not so lucky: Track
  and Agents read discovery when an isolate starts, and keep the answer for as long as it lives. Until then
  they refuse every token of the new algorithm, logout tokens too, which ID does not try again. So redeploy
  them straight after ID, and again after rolling ID back over such a change.
- **Access tokens for people are opaque, and `resource` is refused for user grants.** A JWT access
  token for a person would subject the real user id to whatever API its audience allowed, whatever the
  app's subject type. Registering no resources is not enough: the provider always accepts its own
  userinfo endpoint as one, so any app could ask for a JWT by naming it. So a user grant that names any
  resource gets `invalid_target`, at authorization and at the token endpoint. Machine clients are the
  one exception below: their tokens have no person in them.
- **`/token`, the JWT plugin's own endpoint, is closed** for the same reason.
- **The ID token carries `email`, `email_verified`, `name` and `picture`** through `customIdTokenClaims`
  when their scopes are granted. They are not there by default, and Cloudflare Access reads the ID token.
- **`picture` is never an address someone typed.** It comes from GitHub or is absent: `/update-user` and a
  sign-up code refuse an `image`. An app's pages have other people's browsers fetch it, so whoever chose the
  address would learn who is looking and from where.
- **`amr` and `auth_time` are the provider's own.** Reserved claims are stripped from custom claims,
  so `amr` cannot be added that way and `acr` is always `"0"`. Do not promise an app that it can tell
  how someone signed in until this is solved.
- **Refresh tokens rotate,** and reusing an old one revokes the newer one too.
- **A second code for one authorization request does not revoke the first.** RFC 9700's replay rule
  is about presenting the same code again, not about two distinct codes. The `state` only correlates
  the app's own request and is not the secret: the code and, where required, the PKCE verifier are
  what are redeemed. This is deliberate, since two tabs can share one sign-in request.
- **Apps need exact redirect URIs, and PKCE unless they say they cannot.** There is no open dynamic
  client registration: admins choose apps. A pairwise app's redirect URIs must share one host. RFC 9700
  lets an app with a secret use a nonce in place of PKCE, and not every library can do PKCE, so an app can
  be registered without it. The provider still wants one or the other for `offline_access`, and refuses a
  verifier for a code that was asked for with no challenge. Whether the app really sends and checks a
  nonce is for the app.
- **HTTP callbacks are only for exact loopback hosts.** Registration and the provider both accept
  `http://localhost` and `http://127.0.0.1`, including when ID's own issuer uses HTTPS. This lets an
  admin connect an app running on their own machine; other HTTP hosts are refused. The redirect URI
  still has to match the registered URI exactly for web clients.
- **`sid` is the session's own id, in the ID token and the logout token,** so two apps can match up a
  person for as long as one session lasts. Workspace apps (who may
  not trust each other) need this looked at before they get `backchannel_logout_uri`.
- **Limits on the token and userinfo endpoints are high on purpose,** at 600 a minute per address, because
  apps' servers call them, and a cloud's customers can share an address.
- **A Worker is counted by its zone, not its address.** Every Worker reaches another zone from one address,
  anyone's, so counting by that let any Worker on Cloudflare stop people signing in to Track and Agents. The
  `cf-worker` header says which zone, and a Worker cannot change it: both were measured on 2026-11-05, as was the
  harm. Nothing else is told by that header, as anyone can send it. Track and Agents share a zone, and so a limit,
  which only their own Workers can spend. Apps on another cloud can still share an address and a limit.
- **Being limited costs an app little.** Track and Agents keep no tokens from ID, so nobody is signed out: a
  sign-in fails and works when tried again. A refresh that was limited was never read, so its token still works.

## Registering an app

First-party apps are registered by whoever runs the deployment, and only they can add one. Signed-in
people get no client endpoint (`clientPrivileges` is always false), and Better Auth's admin function can
only run inside the Worker, which no route offers:

```sh
bun run --cwd apps/web apps:add --env staging --app track --name "Gateweave Track" \
  --redirect-uri https://track-staging.gateweave.com/api/auth/callback/oidc \
  --backchannel-logout-uri https://track-staging.gateweave.com/api/auth/backchannel-logout/oidc
```

It writes the row with `wrangler d1 execute`, keeps only a hash of the secret, and prints the secret once.
Since this writes what the provider would, `src/server/auth/app-row.ts` is the one part of ID that knows
the provider's table. `test/oidc.test.ts` signs in through a row it builds, so an upgrade that changes what
the provider reads fails there.

## Apps a workspace adds

An owner or admin can add an app from the workspace's page, and [connect-an-app.md](connect-an-app.md) is
what they read next. `workspace-apps.ts` has four endpoints, to add, change, replace a secret and delete.
The provider's own client endpoints stay closed, because they take fields from the caller. These take a
name and redirect URIs, in strict bodies, and write a fixed row that `workspaceAppRow` builds. So nothing
anyone sends can decide `skip_consent`, `metadata` or `reference_id`, and the row is what the check for
who may sign in trusts.

They also take what the app's library needs, because many real apps offer no choice about it: how it sends
its secret, from a list that leaves out `none`, and whether it must use PKCE. Neither has any part in who may
sign in. Both are about how the app proves itself, and an admin who can add an app already decides where its
codes go. Turning PKCE off still asks for a recent sign-in, since a stolen cookie should not weaken what
protects the members who use the app.

- **Two columns say whose an app is.** `reference_id` finds a workspace's apps, and the triggers below use
  it. `metadata.workspace` is what the token hooks can see of the same fact, as they get the client's
  metadata and not its row. Both are written once, together.
- **Who added an app outlasts them.** An app stays when the admin who added it leaves, and if they run its
  host, the members who allowed it can still reach it. So `added_by`, a column of ours on the provider's
  `oauth_client` (`migrations/0012_app_added_by.sql`, read with raw SQL because the provider's schema is
  generated), holds their user id, with no foreign key. The app list shows who added each app and when,
  and when they are no longer a member it says so and suggests replacing the secret or deleting the app.
  The provider never writes the column. Apps added before it have none.
- **An app stays on its host.** People agreed to that host, and it is where their `sub` comes from. If it
  could change, an admin could move everyone's consent to a host they never saw, and every person would
  look new to the app there. Paths on the host can change. To move, add a new app.
- **A code never comes back here.** No app may send people to this server, on any port, because whatever
  this host serves could read the code. On a machine running everything locally, other ports are other
  programs, so they are allowed.
- **Nobody is sent to one of these apps until they are known to be a member.** Anyone with an account can
  add one, so where it goes is anyone's to choose, and the provider redirects to it for a wrong request or
  `prompt=none` before it has looked at who someone is. That would make a link to this server a link to
  anywhere (RFC 9700, section 4.11.2). A hook checks the provider's answer, not the request, so it holds
  for every way of sending someone: anyone signed out stays here, and anyone outside goes to `/no-access`.
  A request sent with POST, which OpenID Connect allows, is first turned into the same request sent with
  GET, so everything here has one place to look. That goes by the request's own address, because the
  provider goes through the same endpoint itself after a sign-in, when the body is what someone typed.
  `prompt=none` for someone signed out asks them to sign in rather than answering `login_required`, which
  OpenID Connect would have it do, because that answer could be sent to anyone. A member can still be sent
  there by a wrong request, which is no more than an admin of their workspace could do anyway. The same
  goes for a member's signed link in someone else's hands: neither answer on the page sends them there.
- **A name is whatever an admin chooses,** so the screen always says whose the app is and where it goes,
  and it reaches only people who accepted an invitation to that workspace. It only takes the names people
  already trust off the table: no workspace or app can hold `Gateweave`, because they also go into
  invitations from this domain, and no app can take a first-party app's name. Both compare after folding
  away what merely looks different. It is not a defence against every lookalike.
- **What people are asked about is what an app gets.** The page lists scopes, so the `claims` parameter
  is dropped before the provider sees it, for every app, which would add to what an app gets without the
  page saying so. OpenID Connect lets a provider leave out what it is asked for that way, and discovery
  says it is not supported.
- **The secret is shown once.** Only its hash is kept, and the app list reads named columns, so the hash
  stays out of it too.
- **Adding, replacing a secret and deleting want a recent sign-in,** as deleting a workspace does. A new
  secret gets at every member who agrees, so it should outlast a stolen cookie. Making someone an admin
  or owner wants one too, or that cookie could make its thief an admin with a new session. Renaming does
  not.
- **No `sid`, and no logout URIs.** `enable_end_session` is off, so ID tokens hold no `sid`, which two
  apps that do not trust each other could use to match someone up across a session. Back-channel logout
  for these apps is ID-20. Introspection would tell an app the same thing, whatever its ID tokens leave
  out, and nothing here uses it, so `/oauth2/introspect` is closed for every app and left out of discovery.
  `auth_time` stays, because `max_age` needs it. To the second, it is a weaker way of doing the same, and
  we accept that.
- **`/oauth2/public-client` and `-prelogin` are closed.** They name any app to anyone who has its id.
  What a person may be told about an app is on the consent page, and it depends on who they are. The same
  rule holds in someone's own activity: an app a workspace added is named only to its members, so being
  refused by one tells nobody what it is called. Its id alone means nothing to anyone, so it is not shown
  in its place.

An app belongs to its workspace, so it stays when the admin who added it leaves. If they run its host,
the members who agreed to it can still reach it until someone deletes it.

### Machine clients

A workspace can also hold service clients for machines, only on a deployment with
`OIDC_MACHINE_CLIENTS` set to `"1"`. Without that setting the endpoints are not registered, discovery
lists neither `client_credentials` nor `private_key_jwt`, and the grant is closed. These clients are not
apps people sign in to: they have no redirect URIs, no consent, no refresh token and no ID token.

An owner or admin makes one through the workspace endpoint, with a name, an owner who is a
member, audiences, scopes and the public half of its JWK Set. As with apps, the endpoint writes a fixed
row: no shared secret, `private_key_jwt` as the only token-endpoint method, `client_credentials` as the
only grant, and the workspace in `metadata` and `reference_id`. The private key never reaches ID; a JWK
with private material is refused. Making or deleting one wants a recent sign-in and is written to the
audit log. The owner in metadata names who is operationally responsible. The workspace owns the
credential, so the client survives when that person's account is deleted. A deleted client cannot
authenticate its next token request.

The provider checks the assertion's signature against the registered public keys, its issuer, subject,
audience and expiry, and spends each `jti` once. A token request must name exactly one audience linked
to the client, so a token never stands for every API the client may call. Its scopes are the requested
subset of the client's `client_credentials` scopes; asking for more is refused. A machine client cannot
have `openid`, `profile`, `email` or `offline_access`, and a token carries none of them even where a client
was saved with one. Because the token acts
for no person, the pairwise-subject rule for user access tokens does not apply. It is a JWT for that
one audience and lives at most 15 minutes (`m2mAccessTokenExpiresIn` says 900 seconds, as do the
resource rows this endpoint makes).

**An API checks whose machine is asking.** An audience is a name the workspace chose, and ID does not check
who runs the API behind it, so the audience alone does not say who a token came from. Each machine token has
a `workspace_id` claim. An API that accepts these tokens checks it against the workspace it serves, besides
the signature, issuer, audience, expiry and scopes. It can check `client_id` as well, to accept only the
machine clients it knows.

### Groups

A group is part of a workspace, and an admin can narrow an app to some of them. Apps can also ask which ones
someone is in. These are three tables of our own (`workspace_group`, `workspace_group_member` and
`workspace_app_group`), not the organization plugin's teams: those add columns to every session and
invitation for an "active team" nothing here would read, and hold a team's member to the workspace only in
code, in a transaction D1 does not give it.

- **One workspace, by foreign key.** A person's place in a group and an app's use of one each carry the
  workspace, in foreign keys over two columns, so nothing can put someone in another workspace's group or
  name it on an app. Someone leaving a workspace leaves its groups by the same keys, and comes back in none.
- **Who gets in.** `maySignIn` is still one query: a member, and either the app names no groups or the member
  is in one it names. So it holds at authorization, at the consent page and on every refresh, and a group with
  nobody in it admits nobody. Being an owner or an admin lets nobody in. The page that asks and someone's own
  activity go by the same check, so someone an app is kept from does not hear its name from them.
- **A group an app names stays.** No row in `workspace_app_group` means every member, so an app's last group
  going would open the app to everyone with nobody having chosen that. The trigger
  `group_an_app_names_stays` refuses to delete a group any app names, and the endpoint says which apps. So
  deleting a group never changes who can use anything, and an app opens to everyone only when an admin says so.
  A workspace being deleted has gone by the time its groups follow, so they are free to go, as members are.
- **Losing access is immediate.** Someone taken out of a group loses what they hold for the apps it opened,
  unless another of their groups opens them too: the trigger `group_member_delete_ends_app_access`, on the
  same three tables as the one for members. Narrowing an app does the same for those it leaves out, in the batch
  that changes its list, because a trigger on each row would see each step, and narrowing to two groups would
  first strand everyone in the second. Consent goes as well, so they are asked again if they come back, and a
  token that was on its way as this happened goes as it arrives, for want of a consent.
- **A page left open.** Saving an app's list says what the page was showing, and a list that has changed since
  is refused. Otherwise a page from before someone narrowed the app would say "Everyone", and saved as it stands
  would open the app, with nobody having chosen that. Two admins at the same millisecond can still pass this.
- **A recent sign-in.** Renaming a group, putting someone in one and changing an app's list want someone who
  signed in recently, as making an admin does, since each can hand out what an app gives or end everyone's access.
  Making a group, deleting one and taking someone out give nobody anything, as removing a member does not.
- **The claim.** `groups` is a scope on the row of a workspace's app and no other, since a first-party app has
  no workspace to speak of. The claim holds the names of the person's groups in the workspace on the app's row,
  which only the server writes, in the ID token and at userinfo. It holds names because they are what an admin
  sees and what apps can be set up to match, and names within a workspace cannot pass for each other
  (`comparable_name`). Renaming a group therefore changes what apps see, the next time they look.
- **Who sees them.** Admins see every group and who is in it. A member sees only the groups they are in, since
  an app can be told those, and of the people in them only themselves.

### Taking an app back

Someone can see the apps they allowed on their account page and take one back, which ends its access
without leaving the workspace. `allowed-apps.ts` has a list and a take-back, for this person's own consents
to a workspace's apps. First-party apps do not ask, so they are not on it, and the same answer comes back
for an app that does not exist, is someone else's to take back or was never allowed, so nobody learns which.

The first-party apps someone has signed in to are on a list of their own, "Products you use", which
only reads: `/account/products` in the same file. It goes by the person's own `app_sign_in` rows, so it
covers the ninety days the log keeps, and it offers no taking back, since the next sign-in would undo one.
Its link back to an app is the origin of a redirect URI the app is registered with, and never anything a
sign-in carried: the first https one, or the first http one where there is no https, so an app registered
for a developer's machine as well does not send everyone to `localhost`. An app registered only at
something else, such as a custom scheme, gets no link and no host. An app that is switched off, or whose
metadata the check for who may sign in cannot read, is left out.

- **All of it, at once.** The take-back deletes the person's access tokens, refresh tokens and consent for
  that app in one batch, the same three tables as the trigger below. The provider's `/oauth2/delete-consent`
  removes only the row, and a refresh never reads it, so that path is closed. `get-consent`, `get-consents`
  and `update-consent` are closed too, as nothing here uses them.
- **A code handed out earlier buys only what they agree to again.** Tokens take their scopes from the code,
  not from the consent, so the token hook also asks whether the consent covers those scopes, for a workspace's
  app. A code the app has not exchanged yet is refused, unless they have since allowed it at least those
  scopes, when it gets what they have just agreed to. A code is good for ten minutes and for one try. The
  check for who may sign in cannot do this, as it also runs before anyone has been asked.
- **A token that crosses with it goes as it arrives.** The hook reads the consent before the provider writes
  the tokens, so a take-back can land in between. Migration `0008` has triggers that delete any token of a
  workspace's app written with no consent behind it. The app is told of a token that does not work, as every
  use reads its row, and nothing is left that nobody could see on their list or end. The ID token in the same
  answer still arrives, and says only what the app was allowed a moment before.
- **The list says what the app holds.** The provider leaves older tokens at their old scopes when someone
  answers again, so an app could ask for less, look harmless on the page and keep what it had. So in the same
  migration, a consent whose scopes change ends the tokens from the old one, and the answer's own code buys
  new ones. The same scopes in another order count as a change. A request caught at the very moment of that
  change can fail, or leave a token at its old scopes for up to an hour, whose refresh is refused.
- **One answer for each person and app.** Nothing in the provider stops two answers at once from making two
  rows, and the list would then show the app twice, one of them wrong. So the same migration adds a unique
  index, and the second of two answers at once fails.
- **A link cannot make it fail.** The auth client sends a signed query back with every POST from the page it
  is on, and an app can link to any page with one made up, which the provider would refuse until the address
  changed. Pages no flow comes to drop it (`carriesASignature`).
- **What it does not reach.** The app is not told, because back-channel logout for these apps is ID-20. What
  it has seen stays with it, and so does any session it keeps of its own. The page says so before anyone
  agrees to it.

**Removal is in the database, not in hooks.** Migration `0007` has a trigger on `member` that ends what
someone holds, and one on `organization` that deletes its apps, whose tokens and consents follow by their
foreign keys. A hook would hold only for the paths someone remembered, and cascades from deleting a user
or a workspace would pass it by. Migration `0008` is there for the same reason: only the database can see
both sides of a crossing.

## A patched dependency

`patches/` changes two things in how `@better-auth/oauth-provider` sends back-channel logouts, and one in
what it tells the token hook. A fourth change, for a `redirect` mode that Workers refuse, is in the provider
itself since 1.7.27. Bun only warns when a patch no longer has its version and installs the package
unpatched, so `scripts/install-policy.test.mjs` fails until the patch names the locked version: an upgrade
has to look at each again, drop what upstream has fixed, and move the rest.

- **One try, of five seconds.** Track once took longer than that on production, for a reason its logs do not
  show, and whoever had signed out of ID stayed signed in to it. An app now gets three tries, two seconds
  apart, when the answer is a failure of the app's (5xx), a timeout or rate limit (408, 429) or no answer at
  all, and all of them fit in the 30 seconds Workers give work after a response. That is the recoverable case
  the specification allows sending again for (section 2.5). Any other answer that is not a success would only
  repeat, so it is counted as refused ("Job health"). The token is the same each time, and a person already
  signed out counts as a success (section 2.7). An app down for longer than that is handed on (below).
- **`backchannelLogoutUndelivered`,** an option of ours, which the provider calls when all three tries of
  a logout failed that way, or it could not sign the token, with the app's client id, the `sub` and the
  session's id. The queue signs a new token for each try.
- **`backchannelLogoutRefused` and `backchannelLogoutLost`,** two more of ours: the first hears the client id
  and status of a refusal, and the second of a logout that cannot be handed on, because the plan's query or
  an app's `sub` failed.
- **`sessionId` for `customTokenResponseFields`.** The hook is told the code's session and nothing of a
  refresh token's, and a workspace that requires two-factor sign-in goes by the session behind either. One
  line passes what the provider already has. Without it the hook gets no session, which refuses everyone
  in such a workspace and nobody else, and `test/require-two-factor.test.ts` fails.

## Signed out as a whole

A logout that names a session (`sid`) means that one session ended: one browser signed out, or a
session was taken back. An app ends what hangs on that session, and nothing else of the person's.
After a password reset, a password change, "Sign out of everything" (not "the other browsers") and
an account deletion, ID also sends each app the person used, and that takes back-channel logouts, one
logout with `sub` and no `sid` (Back-Channel Logout 1.0, section 2.4). An app then ends all of the
person's sessions, and what keeps acting for them without a browser, such as a connected assistant.
The same app may get both kinds for one event; the second changes nothing. "Used" means ID holds a
consent or a token of theirs for the app when they are signed out, so an app whose rows the nightly
cleanup has already removed is not told. It goes straight to the queue below, so a deployment without
the binding does not send it.

## Logouts an app missed

Signing out of ID promises to end the person's session in every app, so a logout an app missed goes on
a Cloudflare Queue (`LOGOUTS`, `apps/web/src/server/logouts.ts`) rather than only a warning in the log.
Before handing it to the Queue, ID writes the client, subject and session to a D1 outbox. If the Queue
rejects the send, the row remains. A five-minute cron retries up to 100 retained rows older than one
minute per run. A refused row does not block younger rows. The row is removed only after the Queue
accepts the message. A row can also remain when the
Queue accepts it but D1 cannot remove it; a later duplicate is safe because an app already signed out
answers successfully. If D1 cannot store the row, ID still tries the
Queue; failure of both systems cannot be recovered automatically, and is logged and counted as lost if D1
takes the count. Every firing of the
cron, the five-minute one included, deletes outbox rows older than 24 hours, near the Queue's own
retry horizon, so session identifiers are not held past that if the Queue or its binding remains
unavailable. With the daily run alone, a row written just after it would stay for nearly two days.
The daily cleanup prunes the outbox first and each table on its own, so a failure elsewhere does not
keep them, and the retry skips rows past
that age rather than give them a fresh retry window on the Queue. A failed prune does not hold back
the retries of the same firing either; its error is raised after them.
The message holds who and which session, not the token: a logout token lives two minutes and apps refuse
old ones, so each try signs a new one with the same `iss`, `aud`, `sub` and `sid`, where it names one,
and a new `jti`. The
queue tries again after a minute, then twice as long each time up to six hours, for about 26 hours. A refusal
(any answer that is not a success, a 5xx, 408 or 429) is counted and ends it, as it would only repeat, and so
does an app that was deleted or no longer takes logouts. Then
the person's session in that app is left to run out. Normal delivery retries use the Queue, since the
daily cron is too slow. Retrying from D1 every five minutes adds 288 indexed reads of an empty table
per day, where Queue-only delivery had avoided a frequent cron for a rare failure; this cost keeps
rejected handoffs recoverable. A deployment without
the binding cannot try again: it logs a warning and counts the logout as lost.

Each message of a batch stands alone. One that throws, as when D1 is away for a moment, waits as long as a try
the app missed, and the rest go on: an error left to the Queue would try the whole batch again at once, and a
short fault would use up every retry. After twelve tries it is given up and counted as lost, whichever way they
failed: with the longest pause, six hours, that is at most three days, and a message older than the queue's
retention (four days unless set) is deleted without reaching the dead-letter queue. While even the count cannot be
written, the message is tried again at least hourly until its twenty retries are over, and then goes to the
dead-letter queue. Its consumer writes it to `logout_dead` and counts it in one batch, once however often it is
delivered, and the row is deleted after 24 hours, as the outbox's rows are. A logout given up after its tries, deleted from the outbox or dead-lettered is counted as
lost.

## Job health

`GET /health/jobs` lets a monitor outside see that the background work is done, without an account. It answers
`{"ok":…,"jobs":[{"name":…,"ageMinutes":…,"state":"ok"|"late"|"failed"}]}`, 200 when every job is ok and 503
otherwise, also with an empty list when D1 cannot be read. It may be cached for a minute. The `job_run` table
holds a row for each job, with no address and no error text.

| Job               | `failed`                               | `late`                      |
| ----------------- | -------------------------------------- | --------------------------- |
| `logout-cleanup`  | The five-minute prune threw            | Not run for 25 minutes      |
| `logout-handoff`  | A row could not be handed to the Queue | Not run for 25 minutes      |
| `daily-cleanup`   | The daily prune threw                  | Not run for 48 h 15 minutes |
| `logout-delivery` | A logout was lost in the last 24 hours | Never                       |
| `code-mail`       | The last mail with a code was not sent | Never                       |
| `invitation-mail` | The last invitation was not sent       | Never                       |
| `turnstile`       | The last check could not be made       | Never                       |

A job is late after twice its interval and 15 minutes. The migration counts the cron jobs as just run, so a new
deployment is not late before their turn. `logout-delivery`, `code-mail` and `invitation-mail` are
listed only once something has happened to them, and `turnstile` only once it has failed. A failed run that cannot be written is tried once more, as it would otherwise read as the
last run's ok.

**Refused logouts.** Each is logged and counted per app and status in `logout_refusal`. One app that refuses
is that app's own fault, such as a wrong logout address, and changes no job. Two or more apps answering with
the same status within 24 hours point at ID (its token, its key or its issuer), so the later ones are counted
as lost and `logout-delivery` fails. A deployment with one app that takes logouts therefore sees such a fault
only in the log and the count.

`code-mail` covers sign-up codes, password reset links and the code for a change of address,
and goes only by what the email service accepted, not by what arrived. An address it refuses by itself, such as one
that bounced, changes nothing. A failure older than 24 hours no longer shows, since a mail is sent only when
someone asks: a lasting outage shows again with the next one. With `EMAIL_FROM` set to something that is no
address, email is off and both mail jobs are failed. `invitation-mail` goes by the same rules, for the invitations to
a workspace and to the server.

`turnstile` is failed when Siteverify refuses the secret, answers with a fault of its own or does not answer. The
guarded forms then let nobody through and say that the check is not working. The log has the reason, and the
answer of `/health/jobs` does not. A refused token changes nothing, and the next check that gets a verdict makes
it ok. Like the mails, it is asked only when someone fills in a form, so a failure older than 24 hours no longer
shows.

## Products as clients

Track and Agents use Better Auth's `generic-oauth` plugin. Without an issuer in their configuration,
nothing changes for them, and they accept any OIDC provider, not only ID. They keep their own users,
sessions and workspaces. See [ecosystem.md in Track](https://github.com/gateweavehq/track/blob/main/docs/ecosystem.md#identity-and-workspaces)
for why this replaced a shared session.

- **Linking an existing account** happens only when ID says the address is verified and the product's
  own account is verified too (`requireLocalEmailVerified`, on by default). ID must never be added to
  `trustedProviders`, which skips the first of those checks.
- **Signing out everywhere** is back-channel logout: ID posts a signed `logout+jwt` to the product's
  `backchannel_logout_uri`. Better Auth sends it. The receiving endpoint is the product's to build,
  since `generic-oauth` has none. It has to finish even when ID stops waiting for the answer, which on
  Workers takes `waitUntil`, or that request is cancelled along with the logout. And when it cannot fetch
  ID's keys at that moment it answers 503, not 400, so that ID tries again.

## Legal pages

A deployment's legal notice, privacy policy and terms are its own, so ID ships none and never links
to Gateweave's. `LEGAL_NOTICE_URL`, `PRIVACY_POLICY_URL` and `TERMS_URL` are unset by default; any
that is set, and is an http(s) address, is linked from every page, through the root route's loader,
which runs once per visit. Where an account can be made (sign-in and sign-up, as GitHub and a
passkey can make one too), `TERMS_URL` also adds that continuing means agreeing to them, since terms
bind only someone told of them. Links open in a new tab with no referrer: some of these pages carry
a token or an app's signed request in their address. Track and Agents have the same settings.

## When a query of D1 fails

Everything in the Worker that asks D1 asks through `createDb` (`apps/web/src/server/db/index.ts`):
Better Auth and its plugins (the provider, the signing keys, passkeys, two-factor, workspaces), the
provider's hooks and the check for who may sign in, the pages' server functions, the consumer of
the `LOGOUTS` queue and the daily run. It does two things to the database Drizzle makes. Track and
Agents have the same code, and the reasons are theirs too; what is ID's own is noted.

- **A read that fails for a moment is sent again**, up to three times in all
  (`apps/web/src/server/db/retry-reads.ts`), before a page, a session check or an app is told. D1
  can fail so, and so can the local runtime under load. Here one failed read of a session, an
  app's row or a signing key fails a sign-in to every app. Only a single `select` is sent again, on
  the database or on a session of it (`withSession`): a write may have happened although its answer
  was lost, and a batch, or a text with a second statement after a `;`, may hold writes. And only
  for a failure Cloudflare's D1 error list says to retry (a lost connection, the database's object
  reset or updated, a replica cut off, a node that could not be reached), or the local runtime's
  own. Everything else is the caller's at once: an overloaded database is not helped by more
  requests, and a failure nobody recognises is not known to be safe to repeat. The waits are about
  25 and 100 ms, each times a random factor between 0.5 and 1.5, so reads that failed together do
  not come back together. Each resend is logged by a fixed name for the failure and the attempt's
  number, never with D1's words, which can carry what a row held. A read that works is sent once
  and waits for nothing.
- **What is good once stays good once.** An authorization code, a sign-up code and a reset's token
  are used up by one `delete … returning` (the adapter's `consumeOne`), and a refresh token is
  rotated by one `update … returning` that only touches a row not yet revoked (`incrementOne`).
  Both are writes although they answer with rows, so they are sent once, and whoever's statement
  returns the row is the one that goes on. The read that finds a code's row before the delete may
  be sent again, which changes nothing: the delete names the row by its id. A code whose delete
  never ran, because the failure came before D1 got it, was not used, and is good for the next
  request, once. That is the case the tests make. When D1 ran the delete and only its answer was
  lost, the caller gets an error and the code is spent: from the error alone the two cannot be
  told apart, which is why the delete is never sent again. Either way a code buys tokens at most
  once. The daily run's deletes begin with `delete` and hold a `select`, and are sent once too.
- **A query that failed says nothing of its statement.** Drizzle's own error is `Failed query:
  select … params: …`, with every value the statement was given, and whoever catches an error
  tends to log it or show it. Better Auth logged a session read that failed, the token among its
  values, and logged every other failed query of an endpoint the same way: an app's id, the hash a
  code or a refresh token is stored under, a person's address. A page whose read failed showed the
  statement and its values. So `createDb` throws a `DatabaseError` instead
  (`apps/web/src/server/db/query-failure.ts`), whose message is `A database query failed
  (reference 1a2b3c4d)` and nothing else. It is made where Drizzle's session prepares a query, the
  one place every builder, `db.query`, `db.get`, `db.all`, `db.run` and a transaction go through; a
  batch fails in D1's words where the binding is asked, and gets the same there, so what fails
  while a batch is put together is thrown as it is.
- **The log has what the error leaves out**, once per failure: `d1: a query failed (<kind>),
  reference <reference>: <statement>`. The statement is the text with its `?`, cut at 600
  characters, never the values: the app writes no value into a statement's text, which has to stay
  so. A `sql` template binds what it is given, and the one `sql.raw`, in `workspace-apps.ts`, is
  given the column names of a row the code makes. The kind is D1's code at the start of its words,
  SQLite's at their end, a name for each thing D1 says in fixed words (the passing ones of
  `retry-reads.ts`, and `overloaded`, `queued-too-long`, `queue-full`, `cpu-reset`, `memory-reset`,
  `storage-timeout`, `response-too-large`, `too-many-api-requests`, `too-many-variables`,
  `syntax-error`), a constraint or a missing table or column by the schema's names, and what a
  trigger of the migrations refused with (`a workspace must keep an owner`, `a group an app names
  cannot be deleted`, `sign-up is closed here`, `a server must keep its owner`, `the sign-up list
  is full`). Those are quoted only right after D1's code: never D1's words as they came, since the
  same words further in may be what a row held. A trigger with new words is added to that list,
  which a test checks against the migrations.
- **Nothing reads a database error to decide what to answer.** An address that has an account, a
  workspace address or a group's name that is taken, a full sign-up list, a closed server and an
  only owner are asked about before the write, or the write is made so that a duplicate is no error
  (`onConflictDoNothing`). So the answers are what they were. Deleting an account is the one place
  a trigger can still refuse after the question was asked, when another owner leaves in between:
  that was a 500 with the account kept, and still is. The error's cause is an error that says the
  kind only, which Better Auth's oauth-provider would read to tell a database not migrated yet (`no
  such table`) from a real failure when it writes the resources it is given as it starts. ID gives
  it none, so it asks nothing then.
- **An app gets an error, never a token and never a person.** Most of the provider's endpoints
  catch no failed query, so Better Auth answers 500 with an empty body, as it did, and nothing of
  the database is in any answer. `/oauth2/authorize` leaves the browser here when the app or the
  check for who may sign in cannot be read. Where the provider catches a failed read itself, it
  answers in fixed words of its own. When the session or the person cannot be read, it takes that
  for nobody being signed in: it asks the person to sign in, here, and an app that asked quietly
  (`prompt=none`) is sent back `error=login_required` with `error_description=authentication
  required`, which fails closed, with no code. `/oauth2/end-session` answers 500 `server_error`
  with `Unable to read the current session` or `Unable to resolve the logout client`, and 401
  `invalid_token` with `The id_token_hint is invalid` when the keys cannot be read to check the
  hint; nobody is signed out by half. `/oauth2/token` gives nothing when
  the code or the refresh token cannot be looked up, when the tokens cannot be written (the code
  is spent by then) or when the check that runs again there cannot be read, since a check that
  fails closed has to fail closed on an error too. `/oauth2/userinfo`, the keys and discovery
  answer 500 and no part of what they hold.
- **A page shows no error's message.** `RouteError` says that the page could not be loaded, and
  the reference if the failure has one, which it looks for in the error's causes too. Only an
  error's message crosses from a server function to the browser. One whose reference is in a
  cause, as Better Auth's `Failed to get session` is, leaves with the reference added to its
  message (`apps/web/src/start.ts`). A form still shows the message of what a server function
  threw, which for a failed query is that sentence, and Better Auth's own endpoints give a form
  nothing to show but its fallback. That file is the app's start instance, and having one
  replaces the framework's defaults: without one, TanStack Start puts its guard against requests
  another site made in front of every server function, and with one it uses only the request
  middleware the instance lists. So `start.ts` lists the same guard
  (`createCsrfMiddleware`, for server functions only), and a server function still answers 403
  to a request whose `Sec-Fetch-Site`, `Origin` or `Referer` is not this origin's. The provider's
  endpoints are no server functions, and other origins call them by design.

None of what `query-failure.ts` reaches for is in Drizzle's public types. With a session it does
not know, `createDb` throws as the Worker starts, and with a prepared query sent some other way,
at the first query: either is better than the statements being in the errors again. A deployment
without a database (a branch's Preview) is left as Drizzle made it, so it starts and answers its
503. The schema generator's configuration (`auth/cli.ts`) asks nothing, and makes its database
without `createDb`, which refuses a stand-in that is no binding.

### When a guard cannot read the session

Some rules are held in hooks in front of an endpoint that is Better Auth's or a plugin's own, and
decide by the session the request came with: what a session that showed one factor may do to a
second factor ("Adding a second factor" and "Taking a second factor away"), the password asked
for before a password is removed, the tries at a password one person's sessions share, and
whether someone answering for a workspace's app is one of its members. Each leaves a request
with no session to the endpoint, which answers 401 by itself. So each has to know that nobody is
signed in before it steps aside, and reads the session through `sessionOf`
(`apps/web/src/server/auth/session-of.ts`):

- **No session cookie** is nobody, and the endpoint answers as it does. Nothing more is asked of
  the database.
- **A cookie whose session the database does not have, or has as ended,** is nobody too: the
  person signed out, or was signed out. That costs one more read, for a request that is refused
  anyway.
- **A cookie whose session could not be read** is refused with 500, like any other request whose
  query failed, and the reference is in the log. The endpoint is never reached, so nothing is
  changed.

With the database answering, a guard reads the session once, as before, and decides as before.
A hook that only writes to the audit log after an endpoint has answered still takes a session it
cannot read for nobody, and writes nothing: the answer has been given by then. The gate in front
of `/organization/` and every endpoint of ID's own refuse a request without a session
themselves, so a session they cannot read is refused there too.

## Security baseline

- The session cookie stays on ID's own host. Nothing is shared on a parent domain.
- The passkey `rpID` is ID's own host, for the same reason. Changing it invalidates every passkey, so
  it counts as a permanent value too.
- Every page sends a Content Security Policy with a new script nonce per response, `frame-ancestors
  'none'` and `no-store`, and every response sends `nosniff`, a referrer policy and HSTS. HSTS leaves
  out `includeSubDomains`, because a self-hosted deployment's other hosts are someone else's. Styles
  stay at `'unsafe-inline'`: Radix sets `style` attributes, and a style cannot run code.
- Turnstile sits in front of what costs money or invites guessing: sending a code, requesting a reset,
  and password sign-in. It is off unless `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are both set.
  The server requires success, the expected action and the expected hostname, and refuses when
  Siteverify cannot answer. Entering a code needs no pass, since the code is the proof.
- Rate limits are durable and keyed by `cf-connecting-ip`, or by zone for a Worker.
- Changing a password ends every other session, since whoever knew the old one may be why it changed.
  The account page lists a person's sessions, and they can end any of them. Ending several at once asks
  first, on the page, and then makes the request it always made. Each row says when the session was
  made and when it was last renewed, and not when it was last used: Better Auth moves a session's
  `updatedAt` only once a day has passed since the last time, so a session in use now, a copied one
  too, can show yesterday's date.
- The cookie keeps the session token away from scripts, so the session a page carries leaves it out.
- A password known from a breach is refused wherever someone chooses one. Only the first five
  characters of its SHA-1 go to Have I Been Pwned. It is on in Gateweave Cloud, and self-hosters opt in
  with `CHECK_BREACHED_PASSWORDS`, since it means calling another company. When the service cannot
  answer within three seconds the password goes through: a reset is how someone takes their account
  back, and another company's outage should not stand in the way.
- A person cannot remove their last way to sign in.
- Sign-ins, refusals, consents and admin changes go to an audit log from the first release. Exporting
  it is an `ee/` feature; recording it is not.

## Audit log

An identity provider has to be able to answer who signed in to what, and who changed what. `audit_event`
holds it, in D1.

- **Signing in:** `account_created` and `sign_in`, with how (`password`, `code`, `passkey`, `github`,
  `totp`, `recovery_code`), and `sign_in_failed`, for a wrong password, a passkey that did not hold up or a
  wrong code, against the account it was for. `two_factor_asked` is a right password with a code still
  owed, which is not someone signing in, though someone who did not enter it will want to know.
- **Apps:** `app_sign_in` when an app exchanges a code, the moment it learns who someone is, `refused`
  by the check at authorization or on refresh (its detail ends in `+two_factor` when a second factor was
  all the person lacked), `consent_granted`, `consent_denied`, `consent_revoked` when
  someone takes an app back, and `token_revoked` when an app revokes a token. That last one names no person: an app's server is asking, and tokens are
  stored hashed.
- **A wrong password from a session:** `password_refused`, since the person would want to know that someone with
  their session is guessing. The allowance per person bounds how many of these there can be.
- **Changes to an account:** `password_changed` (`first`, `changed`, `reset` or `removed`), `passkey_added`,
  `passkey_removed` (`operator`, once, when `passkeys:remove` did it), `two_factor_enabled`,
  `two_factor_disabled` (`operator` when `two-factor:remove` did it), `recovery_codes_replaced`, `provider_linked`, `provider_unlinked`, and `sessions_revoked` for
  someone ending a session elsewhere.
- **Workspaces:** `workspace_created`, `workspace_renamed`, `workspace_deleted`, `member_invited`,
  `invitation_canceled`, `invitation_accepted`, `invitation_declined`, `member_role_changed`,
  `member_removed`, `member_left`, `group_created`, `group_renamed`, `group_deleted`, `group_member_added`,
  `group_member_removed`, `app_groups_changed`, and `workspace_two_factor_changed` when an admin turns
  the rule on two-factor sign-in on or off, with which in `detail`.
- **The deployment:** `app_added`, from `apps:add`. Who ran it is between them and Cloudflare. The owner's
  changes to it are `deployment_sign_up_changed`, `deployment_invitation_created`,
  `deployment_invitation_canceled`, `deployment_allow_added` and `deployment_allow_removed`; the last two
  say `address` or `domain` and never which.

Each row has the time, and where it applies the account, the app's own id, the IP address and a device
name such as "Chrome on Windows". A workspace's rows also have its id, and its name and any role in
`detail`, which is all that is left of it once it is deleted. There, `user_id` is who it happened to and
`actor_id` who did it. A workspace's admins will see their workspace's events through an endpoint of its
own.

Not recorded: signing out, a refresh that changes nothing, and a refresh token reused, which the provider
answers and revokes with no hook to hear it. A refused refresh token is not rotated, so an app can send
it again and again: one `refused` row an hour stands for those, for each person and app. A request
stopped by the rate limit or Turnstile never gets this far, which is what bounds the rows a person's
account can collect.

**This is personal data**, so what it keeps is decided on purpose:

- **Ninety days.** The daily cron deletes older rows. That is long enough to look into something noticed
  late, and it is a constant, `AUDIT_RETENTION_DAYS`, because a promise about personal data should not
  vary by accident.
- **No addresses.** The account's id says who. A failed sign-in for an address with no account writes
  nothing at all: what someone typed may be a password in the wrong field, and there is no end to
  addresses with no account for a stranger to send. `member_invited` does not say who was invited, for
  the same reason.
- **No foreign keys.** A log someone can empty by deleting what it talks about is no log. Rows outlive
  an account until their ninety days are up, which the page that deletes one says, and a privacy policy
  has to.

A person sees their last 50 events on their account page: what happened to them, and what they did to
someone else. Where someone else did it, they see who, and not that person's IP address or device. Nobody
can read anyone else's. The page shows ten at a time, under the day they happened on. It leaves out a
`two_factor_asked` whose sign-in with a code followed within ten minutes from the same kind of device, since
the two are one sign-in. The address may differ, as a phone's does when it leaves the wifi, and where two
questions are open the one from the sign-in's own address is the one taken. A `two_factor_asked` that
nothing followed is the page's one alarm, in red, since it means someone has the password. A failed
sign-in and a wrong password from a session get a quieter mark. That is the page's arrangement
(`lib/activity.ts`): the endpoint still sends every row.

Every write happens after the response. A failed sign-in writes a row only for an address with an
account, so a response that waited for the write would say which addresses have one, as sending email
in the background already avoids. A write that fails stops nothing, and logs
`audit: could not record <type>` with the kind of error, and nothing about whose it was.

## What has been proven

**A new server, deployed, on 2026-11-05.** A clean clone under names of its own went through
[self-hosting.md](self-hosting.md) with no email and no GitHub: `bun run deploy` made the database, the queue and
the secret, then a person claimed it, invited someone who joined from the link in a phone-sized browser, and moved
the ownership with the guide's statement. With the provider turned on, an app registered with `apps:add` signed
someone in through a real authorization code flow, with its ID token checked against the published keys. Signing out
while that app could not be reached put the logout on the real queue, which tried again a minute later and two
minutes after that. The button itself was not pressed, though its form asks for what the guide says.

A throwaway Worker on workerd, driven by `oauth4webapi` and by Chromium's WebAuthn, checked these on
2026-11-04 with Better Auth 1.7.14. All of them were local, none on a deployed Worker:

- The issuer at the origin, which `oauth4webapi`'s discovery accepts, and ES256 ID tokens with a P-256
  key in JWKS. Signing has since moved to RS256, as the table above says.
- Apps owned by a workspace through `clientReference`.
- Pairwise subjects: two hosts see different values, one host always sees the same, and neither is the
  internal id.
- The check above: permitted, refused, `prompt=none`, continuing past the refusal page, and refresh
  after removal.
- Refresh rotation and reuse revoking the newer token.
- TOTP enrolment, and a passkey registering and signing in.

`apps/web/test/oidc.test.ts` now holds most of this against the built Worker, with `oauth4webapi` going
through discovery and the JWKS. It found two things the throwaway Worker had not: back-channel logout
never worked on Workers (see "A patched dependency"), and naming the userinfo endpoint as a `resource`
got a JWT with the real user id.

`apps/web/e2e/oidc.spec.ts` drives the pages in Chromium with `oauth4webapi` as the app's server,
through real redirects: making an account on the way to an app, signing in, each `prompt`, refusal, and
a page that has been open too long. It found the router breaking signed queries, and passwords reaching
the URL from forms sent before the page's script ran.

`apps/web/test/passkeys.test.ts` holds what the server takes and refuses, with a software authenticator
of its own that can sign what a real one never would. `apps/web/e2e/passkeys.spec.ts` drives the pages
with Chromium's WebAuthn and a virtual authenticator, which found someone with only a passkey being asked
for a password on the way to an app. That authenticator answers the browser's offer under the email field
by itself, so no test sees the list a person chooses from. It was looked at once by hand, on staging on
2026-11-04, with that authenticator in Chromium: the list names the address, choosing from it signs in, the
button does too, and a key whose signature counter went backwards is refused.

On 2026-11-04 Track's staging signed a browser in through ID's staging, both deployed Workers on Custom
Domains of one zone: discovery, the code exchange and the JWKS from Track to ID, a refused person landing
on `/no-access`, and signing out of ID ending Track's session through back-channel logout, which proves
that round trip to a product's own endpoint. The same day Agents' staging did all of that too, and the
button then signed someone in with no password while ID's session lasted.

On 2026-11-04 the same held on production: one sign-in through Track's button, then Agents' with no
password, each with its own session and no provider tokens kept, signing out of ID ending both, signing out
of Track leaving ID alone, and a refused person reaching `/no-access` from each. One run in between found
signing out of ID leaving Track's session in place (see "A patched dependency"), and this was run again and
held on ID 0.2.1, Track 0.26.2 and Agents 0.12.2, all on Better Auth 1.7.16. The first real account came
the same day, through Agents' button and GitHub: Agents and then Track each linked it to the account that
person already had, by its verified address, with no new user in either.

`apps/web/test/two-factor.test.ts` holds two-factor sign-in against an authenticator written from RFC 6238
rather than with the library ID uses, so that a pass says an authenticator app can use what ID hands out,
and not only that the library agrees with itself. `apps/web/e2e/two-factor.spec.ts` drives the pages,
including on the way to an app. On 2026-11-04 it held on staging and on production, through Track's button:
turning it on ending Track's session, a right password stopping at `/two-factor` with no session in Track, a
code going on to Track, the same code refused a second time within its window, a recovery code in capitals
working, and turning it off leaving no keys behind.

`apps/web/test/workspaces.test.ts` holds what the gate lets through and what the database refuses, for each
role and for someone from outside, and `apps/web/e2e/workspaces.spec.ts` drives the pages: two people from an
invitation to a removal, an invitation for someone else, a narrow screen, and signing in on the way to one.

`apps/web/test/workspace-apps.test.ts` holds who can add an app, who reaches one and what they get from it, and
`apps/web/e2e/workspace-apps.spec.ts` drives the pages. An independent read of the first version, before it was
released, found what all of its tests and its run on staging had not: anyone can add an app, and the provider
redirected to one before it knew who someone was, so a link to ID could lead anywhere. That read is worth having
before a release of anything like this.

On 2026-11-05 what came of it held on staging and then on production, on ID 0.4.0, with `oauth4webapi` outside
Cloudflare as the app's server and two people made for the run. Someone signed out or from outside stayed on ID
through a wrong link, `prompt=none` and a POST. A member signed in under a subject that was not their account's
id, and named claims got the app no more than its scopes. Signing in with a password on the way put nothing typed
into any address. Replacing a secret left people signed in, and removing someone stopped their access and refresh
tokens at once and left no rows. Deleting a workspace took its apps along, and a first-party app still signed
people in without asking.

Also on 2026-11-05, on staging, a sign-in to Track ended at `invalid_code` while a Worker with nothing to do with
Gateweave sent ID's token endpoint junk, and worked a minute later. The same run on the code that counts a Worker
by its zone signed in during the junk, while that Worker was refused: of 8,848 requests it sent, 7,463 got a 429.
That browser then held ID's session and passkey cookies and Track's session cookie, and no others.

On 2026-11-06 the OpenID Foundation's conformance suite ran against staging, with a person and apps made for the
run, and against a local build, as [The OpenID conformance suite](conformance.md) describes and CI repeats. Both
said the same. Config OP passed. Basic OP found nothing wrong with first-party apps, and for apps a workspace adds,
whose settings were chosen in the form, the one failure [that page](conformance.md) says is on purpose. The same
day, signing with RS256, a real sign-in to Track and to Agents on staging worked, and so did the back-channel
logout each of them got.

Also that day, a real Cloudflare Access signed people in to a small app behind a real tunnel, with staging as its
provider and an app added through the workspace form at its defaults, as
[Cloudflare Access](cloudflare-access.md) describes. It used HTTP Basic, PKCE and RS256. It sent no `nonce`, and in
12 sign-ins it fetched the keys each time and never called userinfo, so what it knows comes from the ID token. That
was through Cloudflare's API, not its dashboard.

`apps/web/test/require-two-factor.test.ts` holds a workspace that requires two-factor sign-in: what each way of
signing in leaves on the session, a password alone refused at authorization and on refresh and admitted after
a code, a passkey and a recovery code admitted and GitHub alone refused, a session with no method refused, and
an admin who could not pass the rule unable to turn it on or off. It also holds "Adding a second factor":
someone with an authenticator and only a GitHub sign-in refused a passkey, someone with a passkey and only a
password refused another and an authenticator, and a first one taken from someone who has none. It reads the
pages over HTTP. No browser has driven them, and none of it has run on a deployed Worker.

Still unproven:

- A workspace that requires two-factor sign-in, in a browser and on a deployed Worker.
- A real passkey, from Windows Hello or a phone, rather than a virtual authenticator.
- An invitation email sent by a deployed Worker.
- A workspace's app that someone runs, rather than one a script plays.
- Whether a provider made in Cloudflare's dashboard asks for the `groups` scope.
