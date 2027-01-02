# Changelog

Notable changes to Gateweave ID, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org).

Each version's [GitHub release](https://github.com/gateweavehq/id/releases) carries the same notes.
Publishing a release deploys it to Gateweave Cloud.

## [0.24.17] - 2027-01-02

- Eight cores for the jobs of Id, as in the sister repositories
- Every browser test worker gets its own server
- Let the checks run on faster machines when we switch them on
- Load one browser for the browser tests

## [0.24.16] - 2027-01-01

- Find sign-up list entries by their words in any order, and search the members of a workspace that has more than 20.

## [0.24.15] - 2027-01-01

- `/health/jobs` shows for an hour that the email service refused to send (not a refusal by one recipient), a GitHub sign-in that fails for the server's own reason, and a human check whose script does not run.
- Search engines may list only the home, sign-in, sign-up and forgot-password pages. Addresses that carry a token, and a whole staging copy, ask not to be listed.
- Shared links show a title and a description.

## [0.24.14] - 2027-01-01

A workspace's page opens with its content, and "tell whoever runs this server" says where they can be reached.

### Fixed

- **A workspace's page** arrives with the workspace in it. Until now an empty page came first and asked for it afterwards.
- **Emails and pages that ask you to tell whoever runs the server** link the server's legal notice, where it has one
  (`LEGAL_NOTICE_URL`). So does the two-factor page, for somebody without a recovery code. In English and Turkish.
- **The font** is Inter 6.0.1.

All in [#321](https://github.com/gateweavehq/id/pull/321), [#322](https://github.com/gateweavehq/id/pull/322) and
[#323](https://github.com/gateweavehq/id/pull/323).

### If you run your own

- No database migration and no new setting.

## [0.24.13] - 2027-01-01

An ID page that is open while ID is updated says so, instead of failing.

### Fixed

- **A page whose files are gone** loads the new version by itself once. It never does so while a field on it holds text; then it
  says that a newer version is available and offers a reload, in English and Turkish. This also holds where the browser blocks
  storage.

All in [#319](https://github.com/gateweavehq/id/pull/319).

### If you run your own

- No database migration and no new setting.

## [0.24.12] - 2027-01-01

ID works with the keyboard alone and with a screen reader, and its Turkish is complete where something stops you.

### Added

- **The refusal pages, the page that asks whether an app may use your account, and the server owner's settings** are shown in Turkish to people who use ID in Turkish. What the server answers there is too.

### Fixed

- **The focus** stays on a button that waits for an answer, and moves to what is new on the page where a keyboard or a screen reader expects it.
- **A page that could not be loaded and a wrong address** are shown in your language.
- **The new account form** says when a password is too long, instead of cutting it.

All in [#316](https://github.com/gateweavehq/id/pull/316) and [#317](https://github.com/gateweavehq/id/pull/317).

### If you run your own

- No database migration and no new setting.

## [0.24.11] - 2027-01-01

Account work that stops half-way is finished in one step, or shown.

### Fixed

- **An account made from the owner's invitation**, or by claiming a new server, is written together with its password. A
  stop between the two no longer leaves an account without one and the invitation used up.
- **Signing out and a new password** end an app's access and refresh tokens together.
- **Changing an address** ends the apps' tokens from other browsers in the same step, and the old mailbox is told first.
- **A whole-account sign-out** whose apps cannot be read counts as a lost one on `/health/jobs`.

All in [#313](https://github.com/gateweavehq/id/pull/313).

### If you run your own

- No database migration and no new setting.

## [0.24.10] - 2027-01-01

Machine tokens name their workspace, and a second authenticator cannot be set up over the first.

### Added

- **A machine token** carries the id of its workspace, and the architecture notes say what an API checks.

### Fixed

- **A machine client** cannot ask for the scopes that are for people. One saved with them before still gets its token,
  without them.
- **Setting up an authenticator** is refused while one is already on. A setup that was cut off can be finished.

All in [#310](https://github.com/gateweavehq/id/pull/310).

### If you run your own

- No database migration and no new setting.

## [0.24.9] - 2027-01-01

Notices about your own account always have room to go out.

### Fixed

- **A changed password or address, spent password tries and a deleted account** are told apart from the emails that others
  can start for an address, so those never use up what a notice needs.

All in [#308](https://github.com/gateweavehq/id/pull/308).

### If you run your own

- No database migration and no new setting.

## [0.24.8] - 2027-01-01

Deleting a workspace names what goes, and changing your address keeps this browser signed in to its apps.

### Fixed

- **Deleting a workspace** names its apps, groups and machine clients with their number, and says that nobody can sign in
  to its apps again.
- **Changing your address** ends the other sessions' access to apps and keeps this browser's.
- **Two-factor sign-in.** Turning it on or off says that some apps may ask you to sign in again.

All in [#306](https://github.com/gateweavehq/id/pull/306).

### If you run your own

- No database migration and no new setting.

## [0.24.7] - 2027-01-01

An invitation opens closed sign-up only while its sender may still invite, and new people are told what they need.

### Fixed

- **Invitations and closed sign-up.** A pending invitation lets its address make an account only while whoever sent it is
  still an owner or admin of that workspace.
- **First steps.** Forms that make an account say the password length before the press, and going back to use another
  address keeps the name. A workspace on a server without apps says why there are none.
- **Deleting an app** says what it ends: nobody can sign in through ID any more, and the app ends its own sessions.

All in [#303](https://github.com/gateweavehq/id/pull/303) and [#304](https://github.com/gateweavehq/id/pull/304).

### If you run your own

- One database migration, `0028_inviter_still_may.sql`. It replaces a trigger and changes no row.
- The quickstart now makes the second queue, `gateweave-id-logouts-dead`, before the first deploy.

## [0.24.6] - 2027-01-01

Signing out everywhere reaches your apps too, and invitations survive a change of account.

### Added

- **Copy an invitation's link.** Each open invitation has a button for it, for those who may invite.

### Fixed

- **Leaving reaches apps.** A new password, a reset and "Sign out of everything" also end what apps may renew, except for the
  browser that stays signed in. Apps are told about it also when their token has expired.
- **Invitations** count only while whoever sent them may still invite, and can still be declined. Opened in another account, the
  page offers to switch and comes back to the invitation.
- **When a service fails.** A refused invitation email no longer reads as sent, and a Turnstile check that is not working says so
  and does not blame the person. `/health/jobs` shows both.
- **Security notices** name the server and link the page where the password is reset.
- **Signing out** starts a new page, so nothing an earlier account had loaded shows to the next one.
- **Pages** no longer fail for everyone after a visitor left while the first one loaded.
- **Texts** say which apps hear about a sign-out and that a missed one is tried again for about 26 hours.

All in [#296](https://github.com/gateweavehq/id/pull/296), [#297](https://github.com/gateweavehq/id/pull/297), [#298](https://github.com/gateweavehq/id/pull/298),
[#299](https://github.com/gateweavehq/id/pull/299), [#300](https://github.com/gateweavehq/id/pull/300) and [#301](https://github.com/gateweavehq/id/pull/301).

### If you run your own

- No migration and no new setting.

## [0.24.5] - 2027-01-01

Names in any script keep their letters, and a code can be pasted with a space in it.

### Fixed

- **Workspace addresses.** "Đặng" gave `ang` and "Straße" `stra-e`. Vietnamese, German and Nordic letters now become
  Latin ones. A name without any Latin letter or digit gives no address, and the form says what it needs. Existing
  addresses do not change.
- **Group names.** Two Thai or Hindi names that differ only in a vowel or tone mark counted as one, so the second was
  refused. They are now two names. Stored names are not rewritten.
- **Sign-up list.** The search finds "Özge" however it is typed, with or without the accents and capitals.
- **Codes.** A code pasted as "123 456" lost its last digit. The fields now take out spaces and hyphens first.
- **Order by name.** Groups that begin with Ç, İ, Ö or Ş no longer come after Z.
- **Invitations.** The workspace page and the server page name the hour an invitation ends, in the reader's time zone.

All in [#292](https://github.com/gateweavehq/id/pull/292), [#293](https://github.com/gateweavehq/id/pull/293) and
[#294](https://github.com/gateweavehq/id/pull/294).

### If you run your own

- No migration and no new setting.

## [0.24.4] - 2027-01-01

The job health now also tells of logouts that an app refuses and of mail that cannot be sent at all.

### Fixed

- **Refused logouts.** An app that answers "too many requests", a timeout or a server error gets its logout again. Any other
  refusal is counted, where it used to pass as delivered. One app that refuses is its own matter; when several answer the same way
  within a day, `logout-delivery` shows as failed.
- **Lost logouts.** One that could not be signed goes to the queue, which signs it afresh. One that cannot be handed on is
  counted as lost.
- **Codes by mail.** An `EMAIL_FROM` that holds no address shows as failed at once. A single old failure stops counting after
  a day.

All in [#290](https://github.com/gateweavehq/id/pull/290).

### If you run your own

- Migration `0027` only adds a table and runs with the deploy. The version before still works on it. No new setting.

## [0.24.3] - 2027-01-01

A logout that an app never answered is no longer lost without a trace, and you can watch the background jobs from outside.

### Added

- **`GET /health/jobs`** says for each background job when it last ran and whether it worked: names, ages and states, nothing
  else. It answers 200 when all are well and 503 otherwise, so any monitor can watch it.

### Fixed

- **Logouts.** One that fails every retry now goes to a second queue and is counted, where it used to vanish. Retries wait at
  least a minute, so a short outage of an app no longer uses them up.
- **Codes by mail.** A code mail that could not be sent now shows in the job health. An address that the mail service
  refuses by itself does not count as a fault.

All in [#288](https://github.com/gateweavehq/id/pull/288).

### If you run your own

- **Create the second queue before you update**, or the deploy stops and names it:
  `bun run wrangler queues create gateweave-id-logouts-dead`. Use your own queue's name with `-dead` on the end.
- Migration `0026` only adds two tables and runs with the deploy. The version before still works on it. No new setting.

## [0.24.2] - 2027-01-01

One press makes one, also when two requests arrive at the same moment or an answer is lost.

### Fixed

- **First password.** Two first passwords set at once left one that silently did not work. The second is now told that a
  password is already set.
- **Two-factor.** Turning it on twice at once kept two secrets, and only one of them worked.
- **Invitations.** Two at once to one address sent two mails. There is now one open invitation for an address, and one that
  ran out makes way for a new one.
- **Apps and machine clients.** A form sent again after a lost answer adds nothing and says so, without the secret. The
  limit of 20 in a workspace holds for two requests at once too.

All in [#286](https://github.com/gateweavehq/id/pull/286).

### If you run your own

- Migration `0025` runs with the deploy. If your database already holds such twins, the first password, GitHub link and
  authenticator stay, which are the ones sign-in reads, and the later ones are deleted. Of two open invitations the one that
  lasts longest stays, and the others are marked canceled.
- No new setting.

## [0.24.1] - 2026-12-31

Pages say so when a request cannot be sent, and a sign-out that failed no longer looks like one that worked.

### Fixed

- **Sign-out.** On the account, invitation and "no access" pages, a sign-out that was refused or got no answer now says so
  and stays on the page. The session was still open before, too, but the page did not say it.
- **Sign-up list.** Without a connection, "Add" stayed disabled for good and removing said nothing. Both now say it.
- **Workspace page.** It says so when it could not read the workspace again after a change.

All in [#284](https://github.com/gateweavehq/id/pull/284).

### If you run your own

- No migration and no new setting.

## [0.24.0] - 2026-12-31

The workspace pages speak Turkish, and used sign-in assertions of apps no longer stay for good.

### Added

- **Workspace pages in Turkish.** Members, invitations, roles, two-factor rules, apps and groups, with the answers the
  server gives there. English is unchanged word for word. ([#282](https://github.com/gateweavehq/id/pull/282))

### Fixed

- **Used client assertions.** An app that signs in with a private key leaves a row that refuses a second use. The daily
  run now deletes it a minute after the assertion's own end, when it would be refused as expired anyway.
  ([#281](https://github.com/gateweavehq/id/pull/281))

### If you run your own

- No migration and no new setting.

## [0.23.0] - 2026-12-31

The account page speaks Turkish.

### Added

- **Turkish account page.** Profile, password, passkeys, two-factor sign-in, sessions, apps, activity, changing the
  address and deleting the account are shown in Turkish to people who use ID in Turkish. What an app was allowed to see
  and the workspace pages stay in English for now. ([#279](https://github.com/gateweavehq/id/pull/279))

### Changed

- **Mails and pages name a button the same way**, and the links to the terms and the privacy page are translated.
  ([#275](https://github.com/gateweavehq/id/pull/275))

### Fixed

- **Sign-in addresses.** A return address whose `..` parts lead to another host is refused where it is first read. The
  router already stopped it. ([#277](https://github.com/gateweavehq/id/pull/277))

### If you run your own

- No migration and no new setting.

## [0.22.1] - 2026-12-31

Names of workspaces and apps no longer turn into links.

### Changed

- **Names.** A new workspace or app name that holds a web address, such as `www.name.tld` or `name.tld`, is refused.
  Names with an ordinary dot, such as "Dr. Smith" or "Node.js", still pass. An app that already has such a name can
  still be changed. ([#273](https://github.com/gateweavehq/id/pull/273))

### If you run your own

- No migration and no new setting.

## [0.22.0] - 2026-12-31

Mails and sign-in pages now speak Turkish to people whose browser does.

### Added

- **Turkish mails.** Sign-up codes, password resets, invitations, and mails about a changed password or address, too
  many password tries and a deleted account come in Turkish when the request was made in Turkish. Without a known
  language they stay English. ([#270](https://github.com/gateweavehq/id/pull/270),
  [#271](https://github.com/gateweavehq/id/pull/271))
- **Turkish pages.** Choosing a password, joining, invitations and both two-factor pages follow the browser's
  language.

### Known limits

- The account page, the workspace pages and the legal footer are still in English.

### If you run your own

- No migration and no new setting.

## [0.21.1] - 2026-12-31

Messages on the sign-in, invitation and security pages now say what is true at that moment.

### Fixed

- **Sign-up and password reset** no longer promise a mail that the send limit may have held back.
  ([#268](https://github.com/gateweavehq/id/pull/268))
- **A lost connection is said** on the reset, welcome, join and server pages, with what to check before trying again.
- **A passkey or code past the limit** gives the real reason, not that it was wrong.
- **An invitation whose mail failed** is shown as made but not sent.
- **Turning off two-factor** explains why it is not possible with a passkey and a password sign-in.

### If you run your own

- No migration.
- A production release stops when a Turnstile key is missing.
  ([#266](https://github.com/gateweavehq/id/pull/266))

## [0.21.0] - 2026-12-31

### Added

- **You can change the email address of your account.** Your account keeps the old address until you enter the
  code we send to the new one. You need a sign-in from the last day. If you have a password you enter it, and if you
  also have a passkey or an authenticator you confirm with that as well. The old address is told. Your other sessions end, and apps you use keep knowing you as the
  same person. ([#264](https://github.com/gateweavehq/id/pull/264))

### If you run your own

- The change is offered only where your server sends email and has `BETTER_AUTH_URL`.
- `ws` is 8.23.4 and `js-yaml` 4.3.3, which close published advisories.
  ([#263](https://github.com/gateweavehq/id/pull/263))
- There is no migration, and no new variable, secret or binding, so you can go back to 0.20.5 and
  keep every account and address. There, a change still waiting for its code cannot be finished, and the
  activity list shows changes of address by their internal name.

## [0.20.5] - 2026-12-30

### Added

- **Copy an app's credentials one by one.** Each setting has its own copy button, and a screen reader
  hears that it worked without hearing the value. If the browser refuses, you can still select the text.
  ([#253](https://github.com/gateweavehq/id/pull/253))

### Fixed

- **Making a workspace survives a lost connection.** The name and address stay in the form, the page says
  what happened, and you can try again. ([#257](https://github.com/gateweavehq/id/pull/257))

### If you run your own

- Better Auth is now 1.7.32. ([#255](https://github.com/gateweavehq/id/pull/255))
- The settings table in docs/self-hosting.md now lists machine clients.
  ([#258](https://github.com/gateweavehq/id/pull/258))
- There is no migration, and no new variable, secret or binding, so you can go back to 0.20.4
  without losing anything.

## [0.20.4] - 2026-12-30

### Fixed

- **Sign-in pages refuse a malformed address cleanly.** Ten pages accepted an empty list where they
  expect named values. ([#246](https://github.com/gateweavehq/id/pull/246))
- **A wrong app id gets a short error that no longer repeats what was sent.**
  ([#245](https://github.com/gateweavehq/id/pull/245))

### If you run your own

- There is no migration, and no new variable, secret or binding, so you can go back to 0.20.3
  without losing anything.

## [0.20.3] - 2026-12-26

### Fixed

- **English pages write dates in English.** Until now a date could come in the language of your
  browser. Times are still in your own time zone.
  ([#243](https://github.com/gateweavehq/id/pull/243))

### If you run your own

- There is no migration, and no new variable, secret or binding, so you can go back to 0.20.2
  without losing anything.

## [0.20.2] - 2026-12-26

### Fixed

- **The owner can search the sign-up list for a long address.** The search failed when its text was
  longer than 48 bytes. ([#237](https://github.com/gateweavehq/id/pull/237))

### If you run your own

- There is no migration, and no new variable, secret or binding, so you can go back to 0.20.1
  without losing anything.

## [0.20.1] - 2026-12-26

Pages load less JavaScript.

### Changed

- **20 kB less JavaScript on every page**, compressed: the first file goes from 160.1 to 139.9 kB.
  Input is checked with Valibot instead of zod, with the same rules and the same words.
  ([#231](https://github.com/gateweavehq/id/pull/231))

### If you run your own

- There is no migration, and no new variable, secret or binding, so you can go back to 0.20.0
  without losing anything.
- ID is now built and tested with Node.js 26. ([#232](https://github.com/gateweavehq/id/pull/232))
- When Bun picks a new package version, it must be at least 3 days old, where it was 14. An install
  from the lock file keeps the locked versions.
  ([#233](https://github.com/gateweavehq/id/pull/233))

## [0.20.0] - 2026-12-25

Sign-up, password reset and the start page are now in Turkish for browsers that ask for it, as the
sign-in page already was. The tab no longer keeps the title of the page before it.

### Changed

- **Sign-up, password reset and the start page in Turkish**, where 0.19.0 had only the sign-in page:
  the claim, no-email and code steps of sign-up, and the request to reset a password. A sentence
  with the person's address puts it where Turkish word order wants it. Legal sentences stay in
  English, and so do the other pages. ([#228](https://github.com/gateweavehq/id/pull/228))
- **Dependencies:** Wrangler 4.173.1, which builds, deploys and tests ID.
  ([#226](https://github.com/gateweavehq/id/pull/226))

### Fixed

- **The tab names the page you are on.** After "Sign in" on the sign-up page, or "Back to sign in"
  on the password reset page, the tab still read "Create your account" or "Reset your password", and
  a screen reader announced that as the page's name. A page now gives the tab "Gateweave ID" back
  when it leaves. ([#229](https://github.com/gateweavehq/id/pull/229))

### If you run your own

- There is no migration, and no new variable, secret or binding, so you can go back to 0.19.0
  without losing anything.

## [0.19.0] - 2026-12-24

**Before you update a copy that Workers Builds deploys:** this release builds with Bun. If the build
command under the Worker's Settings › Build starts with `pnpm`, change it to `npm run build` and the
deploy command to `npm run deploy` first. Both also work with the release you run now. Otherwise the
build stops and your copy keeps its old version. See
[Updating](https://github.com/gateweavehq/id/blob/main/docs/self-hosting.md#updating).

ID is now installed and run with Bun 1.5 instead of pnpm, and the package that signs people in to apps
is updated. The sign-in page is now in Turkish as a whole.

### Changed

- **Built with Bun.** `bun install` and `bun run deploy` take the place of `pnpm install` and
  `pnpm run deploy`, and `bun run wrangler` that of `pnpm wrangler`. Node.js stays: Wrangler, the build
  and the tests run on it. A new version of a package still has to be 14 days old before an install
  takes it. ([#210](https://github.com/gateweavehq/id/pull/210))
- **The OAuth provider is 1.7.30**, from 1.7.25. ID still tries three times to tell an app that
  someone signed out. An app that drops `offline_access` when it refreshes now gets a token that ends
  with the person's session. Apps that keep the scope notice nothing.
  ([#219](https://github.com/gateweavehq/id/pull/219))
- **The whole sign-in page in Turkish** for browsers that ask for it: buttons, links and errors, where
  0.18.0 had five labels. The sentence about the terms and the legal links stay in English, and so do
  the other pages. ([#223](https://github.com/gateweavehq/id/pull/223))
- **Dependencies:** Wrangler 4.173.0 and Miniflare 5.20261208.1, which build, deploy and test ID.
  ([#218](https://github.com/gateweavehq/id/pull/218))

### If you run your own

- Install [Bun](https://bun.com/docs/installation) 1.5 if you deploy from the command line, then run
  `bun install` and `bun run deploy`. The first `bun install` replaces what pnpm put in
  `node_modules`.
- There is no migration, and no new variable, secret or binding, so you can go back to 0.18.1 without
  losing anything.

## [0.18.1] - 2026-12-24

A security fix: password reset links are stored so that someone who can read the database, a backup or
an export can no longer use one. One migration, which a deploy applies. Reset links that are open when
you upgrade stop working, and the person asks for a new one.

### Fixed

- **A stored reset link can't be used.** Since 0.17.0 ID stored a hash of each reset link's token, but
  the row could still be turned back into a working link. Reset links are now stored under their own
  prefix, which no link a person can send matches. Asking again still takes the earlier link away, and
  this holds for emailed links and for an owner's "Help someone back in" link.
  ([#207](https://github.com/gateweavehq/id/pull/207))

### Changed

- **Dependabot waits 14 days before proposing a version**, as the frozen install already did, and
  Paraglide is 3.5.1. ([#204](https://github.com/gateweavehq/id/pull/204),
  [#205](https://github.com/gateweavehq/id/pull/205))

### If you run your own

- **Migration 0024** deletes the reset links stored the old way: links that were open when you upgrade
  stop working, so the person asks for a new one. `pnpm run deploy` applies it before the new code goes
  live.
- The statement in [docs/self-hosting.md](https://github.com/gateweavehq/id/blob/main/docs/self-hosting.md)
  for letting a locked-out owner back in writes the new form; use the current one, not a copy you kept.

## [0.18.0] - 2026-12-24

A session that signed in with one factor can confirm a second factor it already has without signing in
again, and new passkeys carry a handle ID can check. The sign-in page speaks Turkish to browsers that
ask for it. Reset links and sign-up codes keep a quota of their own, so other email to an address can't
crowd them out, and the home page no longer offers a sign-up that takes accounts by invitation. One
migration, which a deploy applies: a nullable column on `session`.

### Added

- **Confirm a second factor in place.** On the account page, a session that showed one factor can
  confirm a passkey or an authenticator code the account already has. For ten minutes, that stands in
  for a fresh sign-in when adding or removing a passkey. It never signs anybody in, never creates or
  replaces a session, and never satisfies a workspace's two-factor rule or an app's sign-in.
  ([#180](https://github.com/gateweavehq/id/pull/180))
- **The sign-in page in Turkish.** `/login` picks English or Turkish from the browser's language
  preferences, for its first view and after it loads. This is a pilot of five labels, waiting for a
  native speaker's review. ([#174](https://github.com/gateweavehq/id/pull/174))

### Changed

- **New passkeys use a verifiable handle.** Registration gives the authenticator a handle derived from
  `PASSKEY_HANDLE_SECRET`, which in-place confirmation checks. Passkeys made before keep signing in;
  confirming in place with one is refused, so their owners sign in again or use their authenticator
  code. ([#182](https://github.com/gateweavehq/id/pull/182))
- **"Add a passkey" needs `PASSKEY_HANDLE_SECRET`.** Without it, the account page offers no way to add
  a passkey and the sign-in summary does not mention one. Signing in with an existing passkey still
  works. ([#200](https://github.com/gateweavehq/id/pull/200))
- **Dependencies are updated:**
  - `@simplewebauthn/server` 14.2.0;
  - Better Auth and its passkey plugin 1.7.30;
  - radix-ui 1.8.4, Paraglide 3.5.0, Vite 8.4.2, Wrangler 4.172.1 and Miniflare;
  - pnpm 12.28.0.

  A frozen install refuses any dependency version less than 14 days old.
  ([#187](https://github.com/gateweavehq/id/pull/187), [#199](https://github.com/gateweavehq/id/pull/199),
  [#198](https://github.com/gateweavehq/id/pull/198), [#197](https://github.com/gateweavehq/id/pull/197),
  [#192](https://github.com/gateweavehq/id/pull/192), [#193](https://github.com/gateweavehq/id/pull/193))

### Fixed

- **A reset link or sign-up code arrives however much other email an address got.** All email to one
  address shared a cap of 5 an hour and 10 a day. Anyone who tried to sign up with an address that has
  an account sent its owner a notice, used up that cap, and the owner's next reset link was dropped.
  Reset links and sign-up codes now count against a cap of their own.
  ([#201](https://github.com/gateweavehq/id/pull/201))
- **The home page follows the sign-up setting.** On a server that takes accounts by invitation, it says
  so and offers "Ask for access" when `SIGN_UP_REQUEST_URL` is set, in place of "Create an account".
  ([#202](https://github.com/gateweavehq/id/pull/202))
- **A freshness age of zero means freshness is off everywhere.** Setting a password and the workspace
  gates read zero the other way round, and refused every session.
  ([#184](https://github.com/gateweavehq/id/pull/184))

### If you run your own

- **Migration 0023** adds `session.factor_confirmed_at`, a nullable column. `pnpm run deploy` applies it.
- **Set `PASSKEY_HANDLE_SECRET`** (at least 32 random bytes, base64url, kept in your password manager)
  with `pnpm wrangler secret put PASSKEY_HANDLE_SECRET`. Without it, nobody can add a passkey. Changing
  it later leaves passkeys signing in, but they must be added again to confirm in place. See
  [docs/self-hosting.md](https://github.com/gateweavehq/id/blob/main/docs/self-hosting.md).
- Run `pnpm install` first, for the new dependency versions.

## [0.17.1] - 2026-12-09

Returning visitors reuse ID's files from their browser cache instead of checking for them again on
every visit, and the dependency audit now runs in CI. There is no migration in this release.

### Changed

- **Static assets are cached as immutable.** ID's fingerprinted files under `/assets/` are now
  served with `Cache-Control: public, max-age=31556952, immutable`, so a browser keeps them for a
  year instead of revalidating them on each visit. Pages, icons, manifests and other unversioned
  files are not covered by this rule. ([#177](https://github.com/gateweavehq/id/pull/177))
- **The dependency audit policy runs in CI.** A critical advisory always fails the check, and a
  high advisory passes only while it matches a reviewed entry in a checked-in policy file, which
  starts empty. An acceptance that no longer matches fails too, so it cannot linger as permanent
  cover. ([#175](https://github.com/gateweavehq/id/pull/175))
- **Dependencies are updated:** TanStack Router and Start, radix-ui, Tailwind Merge, Vite 8.4.1,
  Wrangler 4.171.0, the Cloudflare Vite plugin, the React plugin, Biome 2.6.10 and Playwright
  1.65.2. ([#176](https://github.com/gateweavehq/id/pull/176))

### If you run your own

No migration, variable, secret or binding. Deploy as usual, with `pnpm install` first so the new
dependency versions are installed.

## [0.17.0] - 2026-12-04

Workspaces can hold machine clients for services, and a quickstart walks a first deployment. This
release also hardens the links ID emails and the Turnstile guard. It has one migration, which a
deploy applies: outstanding password reset links end, and whoever holds one asks for a fresh link
after updating. The signing algorithm does not change.

### Added

- **Workspace-owned machine clients.** A workspace can hold service clients for machines: each
  client authenticates with its own private key (`private_key_jwt`), its tokens carry exactly one
  audience and no person in them, its access is scoped, and its credentials belong to the
  workspace rather than to anyone's account. The functionality is opt-in: a deployment turns it on
  with `OIDC_MACHINE_CLIENTS` set to `"1"`, and without that setting the endpoints are not
  registered, discovery lists neither `client_credentials` nor `private_key_jwt`, and the grant is
  closed. Machine clients are the optional resource-scoped path; user grants keep rejecting
  `resource`, as they did before this release.
  ([#149](https://github.com/gateweavehq/id/pull/149))
- **A quickstart for a first deployment.**
  [docs/quickstart.md](https://github.com/gateweavehq/id/blob/main/docs/quickstart.md) walks a
  self-hoster from a fresh checkout to a running copy.
  ([#147](https://github.com/gateweavehq/id/pull/147))

### Fixed

- **Production refuses to run on a published Turnstile test key.** The guard's bypasses are
  closed, the complete published test-key set is detected in either binding, the deploy's smoke
  checks the served site key, and the always-pass pair requires an explicit test mode outside
  production while real action and hostname checks stay in place for real keys.
  ([#152](https://github.com/gateweavehq/id/pull/152))
- **Reset links are read in the browser and cleaned up there.** ID reads new reset links in
  the browser, then clears the sensitive link value from the address bar. The existing legacy
  link format is still understood, while outstanding reset links issued before rollout are
  intentionally expired and whoever holds one requests a new one. The answer of a reset link a
  newer one replaced is ignored, and the server stores hashed reset identifiers.
  ([#153](https://github.com/gateweavehq/id/pull/153),
  [#164](https://github.com/gateweavehq/id/pull/164),
  [#165](https://github.com/gateweavehq/id/pull/165))
- **Unsent requests recover instead of hanging.** Invitation, first-password and account-making
  forms show the failure and re-enable their buttons, and the password help links show their
  refused copy. ([#157](https://github.com/gateweavehq/id/pull/157),
  [#158](https://github.com/gateweavehq/id/pull/158),
  [#150](https://github.com/gateweavehq/id/pull/150))
- **Sign-out activity distinguishes one browser from the others** and keeps historical rows
  readable. ([#170](https://github.com/gateweavehq/id/pull/170))
- **The `ws` security advisory is patched** by moving the affected transitive dependencies to a
  fixed version. ([#163](https://github.com/gateweavehq/id/pull/163))

### Changed

- **Dependencies moved,** including Better Auth and its passkey package
  ([#144](https://github.com/gateweavehq/id/pull/144),
  [#161](https://github.com/gateweavehq/id/pull/161)) and a wider refresh of framework and
  development tooling ([#145](https://github.com/gateweavehq/id/pull/145),
  [#162](https://github.com/gateweavehq/id/pull/162)). Read their release notes if you run your
  own copy; the generated schema is unchanged apart from the migration below.

### If you run your own

- **One migration applies automatically at deploy.** It ends outstanding password reset links:
  links asked for before reset identifiers were hashed cannot be carried over, so anyone in the
  middle of a reset asks for a fresh link after you update. Nothing else is needed.
- **Machine clients stay off unless you opt in.** The upgrade needs no new required setting;
  to use them, set `OIDC_MACHINE_CLIENTS` to `"1"` as a variable. The hosted cloud and staging
  configurations now supply their environment marker (`GATEWEAVE_ENVIRONMENT`), which the
  production Turnstile guard reads; a self-hosted copy needs nothing for it. No secret or binding
  is new, renamed or required.
- Deploy as usual, with `pnpm install` first so the new dependency versions are installed.

## [0.16.3] - 2026-11-19

A sign-out that an app missed is no longer lost when the queue refuses it. This release has two
migrations, which a deploy applies, and the signing algorithm does not change.

### Fixed

- **A missed sign-out survives a refused queue.** ID tries an app's back-channel logout three
  times, then hands it to a queue. If the queue refused that handoff, the logout was only logged
  and could be lost. ID now writes it to D1 first. A run every five minutes retries what a refused
  handoff left behind and removes each row only once the queue has taken it. An app may receive
  the same logout twice, which it already treats as done.
  ([#132](https://github.com/gateweavehq/id/pull/132))
- **Those rows are gone within 24 hours.** They hold an app's pairwise subject and a session id.
  The five-minute run deletes a row once it is 24 hours old, and a row that old is not handed to
  the queue again. The daily prune clears the outbox first and still clears it when another
  table's prune fails. ([#138](https://github.com/gateweavehq/id/pull/138),
  [#141](https://github.com/gateweavehq/id/pull/141))

### Changed

- **Development tools are updated:** Biome 2.6.7, Vite 8.3.8, Wrangler 4.162.0, the Cloudflare
  Vite plugin 1.69.1, Playwright 1.65.1 and the React plugin 6.3.0. The app itself does not
  change. ([#137](https://github.com/gateweavehq/id/pull/137))

### If you run your own

- **Update.** Migrations `0020` and `0021` add the outbox table. A deploy applies them before the
  new code, and the previous version runs fine on them.
- **A second cron.** The Worker now also runs every five minutes (`*/5 * * * *`), next to the
  daily run. A deployment without the `LOGOUTS` queue keeps its old behavior: a refused handoff
  is logged.

## [0.16.2] - 2026-11-18

Workspace invitations explain the required second factor before invitees open connected apps.
There is no migration in this release, and the signing algorithm does not change.

### Fixed

- **An invitation to a workspace that requires two-factor sign-in explains both paths.** Someone
  with a passkey or authenticator signs in with it; someone without one can join, set one up on
  ID's account page, then sign in again. Other workspaces keep the shorter invitation. If the
  optional workspace-rule lookup fails during a re-invite, ID still sends the replacement email.
  ([#134](https://github.com/gateweavehq/id/pull/134))

### Added

- **An Apple touch icon** gives ID a recognizable icon when saved to an Apple device's home
  screen.

### If you run your own

- **Update.** No database migration, new secret or environment variable is required.

## [0.16.1] - 2026-11-18

Better Auth and its OAuth Provider are updated to 1.7.25. There is no migration in this release,
and the signing algorithm doesn't change.

### Changed

- **Better Auth, Passkey and the OAuth Provider are on 1.7.25.** ID's patch to the provider is
  carried forward unchanged: the session id reaches the token response, and a back-channel logout
  is tried three times before it is handed to the queue.
  ([#129](https://github.com/gateweavehq/id/pull/129))
- **A callback on localhost must match its registered port.** An app registered for
  `http://localhost:4710/callback` used to get a code at another port on localhost as well; it no
  longer does, and `127.0.0.1` is not taken for `localhost`. This is the provider's own
  tightening. Callbacks on `https` are unaffected.
  ([#129](https://github.com/gateweavehq/id/pull/129))

### If you run your own

- **Update.** If an app you registered signs in from a development machine, check that its
  callback is registered with the exact host and port it uses.

## [0.16.0] - 2026-11-16

The account page is rebuilt around what a person comes to it for, and a sign-in that could finish
twice no longer does. There is no migration in this release, and the signing algorithm doesn't
change.

### Fixed

- **A passkey that answers late no longer signs in a second time.** The login page offers a
  passkey in the email field as soon as it loads. Someone who pressed "Continue with GitHub" while
  a password manager answered that offer was signed in twice, the app's request was continued
  twice, and the app showed a `state_mismatch` error; a second try worked. A page now lets one way
  of signing in run at a time, and withdraws the passkey offer when another way starts. A page
  still showing after a sign-in says so and offers a reload.
  ([#126](https://github.com/gateweavehq/id/pull/126))
- **A blank name is told it is blank**, where it was told it was too long.
  ([#125](https://github.com/gateweavehq/id/pull/125))
- **The lists on the account page no longer stay on "Loading…"** when a request fails: they say so
  and can be tried again. ([#125](https://github.com/gateweavehq/id/pull/125))

### Changed

- **The account page says whose account it is and how they sign in.** A header with the name and
  address, a row of sections, and a summary of the ways the account can sign in, which is also
  true for an account with no password or with GitHub only.
  ([#125](https://github.com/gateweavehq/id/pull/125))
- **Products you use.** The apps of this service the account has signed in to, with when and a
  link to each. ([#125](https://github.com/gateweavehq/id/pull/125))
- **Sessions say more and ask first.** Each row names the browser and how it signed in, and when
  the session was last renewed. Signing out the other browsers, or everything, asks before it
  does. ([#127](https://github.com/gateweavehq/id/pull/127))
- **Activity is grouped by day and marks what matters.** A password and the code that followed it
  are one sign-in. A right password that no code followed is marked as an alarm; a failed sign-in
  is marked quietly. ([#127](https://github.com/gateweavehq/id/pull/127))
- **Deleting an account says first which workspaces only you own**, before it asks for a password.
  The server decides at deletion as before. ([#127](https://github.com/gateweavehq/id/pull/127))
- The password form opens from a row instead of standing open.
  ([#125](https://github.com/gateweavehq/id/pull/125))

### If you run your own

- **Update.** Nothing to set.
- "Products you use" lists the apps registered with `apps:add` that the account has signed in to,
  each with a link to the origin of its first `https` redirect address.

## [0.15.2] - 2026-11-16

A guard that cannot read the session now refuses. There is no migration in this release, and the
signing algorithm doesn't change.

### Fixed

- **A guard that cannot read the session refuses.** The guards on changing a second factor,
  removing a password, counting password tries and an app's consent decide by the caller's
  session. When a session cookie is present and the session cannot be read, they now refuse the
  request instead of leaving the decision to the endpoint. Nothing changes when the database
  answers. ([#123](https://github.com/gateweavehq/id/pull/123))

### If you run your own

- **Update.**

## [0.15.1] - 2026-11-16

A database read that fails in passing is asked again instead of failing a sign-in, and a query
that fails for good no longer logs its values. There is no migration in this release, and the
signing algorithm doesn't change.

### Fixed

- **A sign-in failing because one database read did.** When a single read from D1 failed, a
  sign-in, a token exchange or a page was an error although asking again would have worked. A
  plain read (one `SELECT` statement) that fails with one of the errors Cloudflare documents as
  passing is now sent up to three times, a moment apart. Writes are sent once, as before, so a
  code or a token is still used up exactly once.
  ([#121](https://github.com/gateweavehq/id/pull/121))
- **A failed database query no longer carries its values.** When a query failed for good, the
  error held the statement and its values, and it was logged: a session's token, an app's id, the
  identifiers of codes and tokens, addresses. A failure now carries a reference only. The log has
  the kind of failure and the statement without its values under the same reference; a page shows
  a plain sentence with it. What an app gets when the database fails is unchanged: an error, and
  never a code or a token. To see whether a server ever logged one, search its logs for
  `Failed query:`. ([#121](https://github.com/gateweavehq/id/pull/121))

### If you run your own

- **Nothing to do.** If a page shows a reference, the line with the same reference in the
  Worker's logs says what failed.

## [0.15.0] - 2026-11-15

A workspace can require two-factor sign-in for its apps, and a second factor can no longer be added
to or taken from an account by someone who showed only one. This release has one D1 migration, and the
signing algorithm doesn't change.

### Added

- **A workspace can require two-factor sign-in.** An owner or admin turns it on in the workspace's
  settings, and its apps then admit only people who signed in to ID with a passkey, or with a
  password and a code from their authenticator or a recovery code. ID checks this itself on the way
  to an app and whenever the app refreshes its tokens, so an app needs no change. Someone it turns
  away sees a page that says their workspace asks for this and leads to their account. Signing in
  with GitHub alone does not count, since ID cannot see whether GitHub asked for a second factor.
  The rule is off unless a workspace turns it on. ([#119](https://github.com/gateweavehq/id/pull/119))
- **`pnpm --filter @gateweave/id-web passkeys:remove --email …`**, for whoever runs the server,
  removes the passkeys of someone who has lost theirs, as `two-factor:remove` does for an
  authenticator.
  ([#119](https://github.com/gateweavehq/id/pull/119))

### Changed

- **Adding or removing a second factor now takes a sign-in with one.** Once an account has a
  passkey or an authenticator, adding another passkey, turning on the authenticator, removing a
  passkey, turning two-factor off and making new recovery codes all need a session that signed in
  with a second factor. Before, a recent sign-in with the password or GitHub was enough, so
  whoever held only that could swap the second factor for their own. Someone with no second
  factor yet still adds their first from an ordinary sign-in. The account page says what to do
  where it now refuses. ([#119](https://github.com/gateweavehq/id/pull/119))
- **Every session remembers how it was made.** Sessions from before this release count as one
  factor.

### If you run your own

- **`pnpm run deploy` applies the migration** (`0019_require_two_factor`) before the new code goes
  live. It adds two columns and changes no data.
- **Before you turn the rule on for a workspace, sign in again with your second factor:** the
  setting asks that of whoever changes it, and a session from before the update does not count.
- **Someone who loses their only second factor now needs you**: they can no longer remove it
  from a password's session. A recovery code still lets them in and lets them turn two-factor off
  themselves; otherwise run `two-factor:remove` or `passkeys:remove` for them, once you are sure
  who is asking. `docs/self-hosting.md` has both.
- **Where the rule is on, an app's refresh token works only while the person's session in ID
  lasts.** Signing out of ID, or the session running out, ends it for that workspace's apps.

## [0.14.1] - 2026-11-13

Gateweave Cloud's Worker runs near its databases in the EU. There is no migration in this release, and
the signing algorithm doesn't change.

### Gateweave Cloud

- **The Worker runs near its databases.** They are in the EU and answer from Frankfurt, and a sign-in
  from far away made its queries across an ocean, one after another. id.gateweave.com and staging now
  run near Frankfurt; static files still come from the nearest data center. Track did the same in its
  0.35.3, where opening its demo from the US took 14 seconds instead of 23.
  ([#117](https://github.com/gateweavehq/id/pull/117))

### If you run your own

- **Nothing to do.** If the people who sign in are far from your database, the self-hosting guide
  ("Keeping data in one jurisdiction") now says how to run the Worker near it.

## [0.14.0] - 2026-11-13

A server can now keep its rate limits in one of Cloudflare's jurisdictions, and Gateweave Cloud keeps
them in the EU. There is no migration in this release, and the signing algorithm doesn't change.

### New

- **Rate limits in a jurisdiction.** Set `DURABLE_OBJECT_JURISDICTION` (such as `eu`) and the
  Durable Objects that count tries at sign-in, sign-up codes and emails are kept in that
  jurisdiction. They are named by hashes of addresses, which are still personal data. Counts start
  again there once. The self-hosting guide now says how to keep each part of ID, the database, the
  logout queue and the rate limits, in one jurisdiction.
  ([#115](https://github.com/gateweavehq/id/pull/115))

### Gateweave Cloud

- **Rate limits in the EU.** id.gateweave.com sets `DURABLE_OBJECT_JURISDICTION` to `eu`, like its
  database and queue since 0.13.1. Staging does too.

### If you run your own

- **Nothing to do** unless you want a jurisdiction. Without the setting, the rate limits stay where
  they are.

## [0.13.1] - 2026-11-13

Gateweave Cloud's ID now keeps its data in the EU. Nothing changes for a server you run yourself:
there is no migration in this release, and the signing algorithm doesn't change.

### Gateweave Cloud

- **Data in the EU.** id.gateweave.com's database and its queue of logouts moved to ones created
  with Cloudflare's `eu` jurisdiction, which guarantees where they run and store data. The old
  database was in Eastern North America. Accounts, sessions, passkeys, apps and signing keys were
  copied over, including what was written while the release deployed. Staging moved first.
  ([#112](https://github.com/gateweavehq/id/pull/112), [#113](https://github.com/gateweavehq/id/pull/113))

### If you run your own

- **Nothing to do for this release.** The top level of `wrangler.jsonc`, which is what you deploy,
  is as it was. Only the `cloud` and `staging` environments changed. A D1 database stays where it was
  made; the self-hosting guide says how to choose before your first deploy.
- **AGENTS.md says what the Worker's cron and `LOGOUTS` queue do.**
  ([#111](https://github.com/gateweavehq/id/pull/111))

## [0.13.0] - 2026-11-11

A server that takes accounts by invitation can now also let in a list of addresses and domains its
owner keeps. This release has two migrations, and the signing algorithm doesn't change.

### New

- **The owner's list.** While sign-up is closed, invitations used to be the only way in. On `/server`,
  the owner can now keep a list of addresses (`ada@example.com`) and domains (`@example.com`). Anyone on
  it can make an account without an invitation. A domain covers addresses at exactly that domain, not
  its subdomains. Each entry can have a note, and the list shows whether an account with that address,
  or at that domain, exists yet. It has a search and holds up to 5,000 entries. Adding and removing
  entries asks for a recent sign-in, and the activity log records each change without the address.
  Sign-up codes, GitHub, invitations and the database all follow the same rule, and an address that
  isn't allowed gets the same refusal everywhere. ([#108](https://github.com/gateweavehq/id/pull/108))
- **Ask for access.** If `SIGN_UP_REQUEST_URL` is set to an https address, the sign-in and sign-up
  pages link to it as "Ask for access" while sign-up is closed. Gateweave Cloud points it at its
  waitlist. ([#108](https://github.com/gateweavehq/id/pull/108))

### If you run your own

- **Nothing changes unless you change it.** The list does nothing while sign-up is open, and
  `SIGN_UP_REQUEST_URL` is optional. Deploying applies migrations `0017` and `0018`.
- **The list holds addresses of people who may not have an account yet.** The self-hosting guide says
  so, for your own privacy notice. ([#108](https://github.com/gateweavehq/id/pull/108))
- **Dependencies:** Better Auth 1.7.18 and twelve other updates.
  ([#104](https://github.com/gateweavehq/id/pull/104), [#105](https://github.com/gateweavehq/id/pull/105),
  [#107](https://github.com/gateweavehq/id/pull/107)) drizzle-kit's copy of esbuild moved off a flagged
  version; it never reached a deployed Worker. ([#101](https://github.com/gateweavehq/id/pull/101))

## [0.12.0] - 2026-11-07

The owner of a server with no email can now help someone back in. There is no migration in this release, and the signing
algorithm doesn't change.

### New

- **Help someone back in.** A server with no email has no password reset, and its owner could only delete the account
  and invite the person again. **Help someone back in** on `/server` now makes a link for choosing a new password, which
  the owner passes on as they do an invitation. It works once, for 24 hours, and making another replaces it. Using it
  signs the person out everywhere and leaves two-factor sign-in on, and their activity shows that the owner made it. It
  asks for the owner's password and a sign-in from the last day. On a server that sends email, it isn't there, so
  Gateweave Cloud has no such thing. ([#99](https://github.com/gateweavehq/id/pull/99))

### If you run your own

- **Nothing to do for this release.** Nothing changes on a server that sends email.
- **If you are the owner and locked out,** the self-hosting guide gives one statement that makes the same link for you,
  with no address to type. ([#99](https://github.com/gateweavehq/id/pull/99))
- **`CONTRIBUTING.md` now says where a newcomer can start.** ([#98](https://github.com/gateweavehq/id/pull/98))

## [0.11.4] - 2026-11-07

People now hear by email when the tries at their password run out. There is no migration in this release, and the
signing algorithm doesn't change.

### Security

- **An email when the tries at a password run out.** Whoever holds a copy of a session can use up the person's
  allowance, which keeps them from changing their password or two-factor on their account page for a while. They now get
  an email at the first refusal, saying what happened and what to do, at most once a day and only at an address they
  have verified. The refusal doesn't wait for it, and it is the same as before.
  ([#94](https://github.com/gateweavehq/id/pull/94))

### If you run your own

- **Nothing to do for this release.** With no email set up, nothing changes.
- **The self-hosting guide now says where your database lives and how to choose.** A D1 database stays where it was
  made, so this is worth reading before your first deploy. ([#93](https://github.com/gateweavehq/id/pull/93))

## [0.11.3] - 2026-11-07

Reading a session takes one trip to the database instead of two. There is no migration in this release, and no change of
signing algorithm.

### Performance

- **One query fewer each time a session is read.** Better Auth read the session, then the person, as two queries, and
  each is a trip to D1's primary from wherever the Worker runs: measured at about 19 ms from Frankfurt, 109 from
  Virginia, 240 from Tokyo and 290 from Sydney with the primary in Eastern Europe.
  ([#91](https://github.com/gateweavehq/id/pull/91))

### If you run your own

- **Where your database lives matters more than this does.** A D1 database stays where it was created, and every read
  and write of a session goes there. Nothing to do for this release, but if your people are far from it, that is where
  the time goes.

## [0.11.2] - 2026-11-07

The account page can now end every session at once, this browser's too. There is no migration in this release, and no
change of signing algorithm.

### Security

- **"Sign out everywhere" on the account page.** "Sign out everywhere else" keeps this browser's session, so a stolen
  copy of this browser's cookie goes on working, and nobody can tell which of their sessions was copied. The new button
  asks for no password and ends every session, then says so with the way back to sign-in. Apps you signed in to are
  told, as they are for any other session that ends. The activity list says "Signed out everywhere".
  ([#89](https://github.com/gateweavehq/id/pull/89))

### If you run your own

- **It takes the account back on a server without email.** Whoever holds the cookie can use up the tries at the
  password, and without email there is no reset to go to. Signing out everywhere asks for no password, and signing in is
  not limited by those tries.

## [0.11.1] - 2026-11-07

Tries at a password are now held per person where a session asks for one, and each wrong one shows on the account page.
There is no migration in this release, and no change of signing algorithm.

### Security

- **A stolen cookie could guess at the password from as many addresses as it could be sent from.** Better Auth counts
  per client address, at five tries a minute. The six paths where a session shows a password now also share an allowance
  per person: 10 at once, refilling over an hour, within 30 that refill over a day. Over it, they answer 429 with the
  code `TOO_MANY_PASSWORD_TRIES`. It is spent before the password is checked, so the right password counts too and is
  refused once it has gone. ([#87](https://github.com/gateweavehq/id/pull/87))
- **The account page now shows a wrong password entered while signed in.** Each one writes a `password_refused` row to
  the audit log. ([#87](https://github.com/gateweavehq/id/pull/87))
- **An upgrade can no longer open a route unnoticed.** A test lists every Better Auth route that answers, and a new one
  fails until someone decides whether it stays open. ([#86](https://github.com/gateweavehq/id/pull/86))

### If you run your own

- **Nobody can lock a person out with their address alone.** Only a request with a session for that account spends the
  allowance, and signing in is not part of it. Whoever holds the cookie can spend it, which keeps the person from
  changing their password on the account page for a while. A password reset asks for no session, and the account page
  can end the other sessions without one.

## [0.11.0] - 2026-11-07

Changing a password now tells the person and always ends every other session. No migration.

### Security

- **A password change told nobody, and the server ended other sessions only when the page asked.** It now emails the
  person, which may be how they first hear that someone else has the password, and ends every other session whatever the
  request asks. Apps signed in through those sessions hear of it by back-channel logout, as they did when the page
  asked, so this browser signs in to them again too. ([#84](https://github.com/gateweavehq/id/pull/84))
- **`/change-password` takes five tries a minute,** in place of Better Auth's three in ten seconds.
  ([#84](https://github.com/gateweavehq/id/pull/84))

### If you run your own

- **A first password and a reset send no such email.** The first is the next step of signing up, and a reset's own email
  started it. On a server without email, nothing is sent and the rest still happens.

## [0.10.6] - 2026-11-07

Nobody can choose the address of their own picture any more. No migration.

### Security

- **`/update-user` and a sign-up code took any picture address,** which reached apps as the `picture` claim, where other
  people's browsers fetched it. That told the server at that address when they were looking and from where. ID's pages
  send no picture, so both now refuse one. GitHub's stays, and pictures already stored are not changed.
  ([#82](https://github.com/gateweavehq/id/pull/82))

## [0.10.5] - 2026-11-07

Closes the password check a stolen session cookie could use. Self-hosted copies should update. No migration.

### Security

- **A stolen cookie could try passwords.** `/verify-password` took one from any session. Nothing here uses it, and it is
  closed. ([#80](https://github.com/gateweavehq/id/pull/80))
- **`/get-access-token`, `/refresh-token` and `/account-info` are closed too.** An account keeps none of a provider's
  tokens, so they had nothing to give, and nothing uses them. ([#80](https://github.com/gateweavehq/id/pull/80))

## [0.10.4] - 2026-11-07

A deployment with no `BETTER_AUTH_URL` now marks its cookies `Secure`. No migration.

### Fixed

- **Session cookies had no `Secure` on a deployment without `BETTER_AUTH_URL`.** The setting is optional until the
  OpenID Connect provider is on, and without it a browser could send the cookie over plain HTTP, such as on the first
  request to a custom domain. Now it can't, unless this is local dev. Cookies keep their names, so nobody is signed out.
  Sign-in needs HTTPS on your own domain, as it already did with the setting, and the guide now says so.
  ([#78](https://github.com/gateweavehq/id/pull/78))

## [0.10.3] - 2026-11-07

Someone signed out now hears why an app's request was refused, and there are guides for three real apps. No migration.

### Fixed

- **A request ID refused sent someone signed out to sign in, and then to their account page, with no word to anyone.**
  The app got no answer either. Grafana, Gitea and Outline were tried for real, and Gitea, which sends no PKCE, showed
  it. Now they see a page saying the request was refused and that nothing was shared. When the only thing against the
  request is the app's own Require PKCE, the page names that setting. A quiet `prompt=none` still lets them sign in and
  go on to the app. ([#74](https://github.com/gateweavehq/id/pull/74))

### Added

- **Guides for [Grafana](https://github.com/gateweavehq/id/blob/main/docs/recipes/grafana.md),
  [Gitea](https://github.com/gateweavehq/id/blob/main/docs/recipes/gitea.md) and
  [Outline](https://github.com/gateweavehq/id/blob/main/docs/recipes/outline.md).** Each was signed in to for real
  against a deployed ID, with its role or admin group checked against a control, and each says what has not been tried.
  `docs/connect-an-app.md` lists what each needs. ([#75](https://github.com/gateweavehq/id/pull/75))
- **The README shows a real sign-in on its first screen,** in the reader's color scheme.
  ([#76](https://github.com/gateweavehq/id/pull/76))

## [0.10.2] - 2026-11-06

Branches now build on a copy made with the Deploy button, and a deployment without its secret no longer runs. No
migration.

### Fixed

- **Every push to a branch of a button's copy failed its build.** The button turns Preview builds on, and Wrangler will
  not build a Preview without a `previews` block in `wrangler.jsonc`. So each branch showed a failed build, Dependabot's
  included. Those builds now pass. ([#72](https://github.com/gateweavehq/id/pull/72))
- **A deployment missing the database or `BETTER_AUTH_SECRET` now answers 503,** says why, and serves nothing else. A
  deployed Worker needs the secret to deploy, so this reaches a Preview given a database and no secret of its own.
  ([#72](https://github.com/gateweavehq/id/pull/72))
- **`update-copy` no longer guesses or leaves anything behind.** A line a copy rewrote that stands twice in
  `wrangler.jsonc` could land on the wrong one, so it is now left to a person. A run stopped halfway left a replacement
  that falsified the copy's history and stopped the next run. ([#71](https://github.com/gateweavehq/id/pull/71))

### Changed

- **The self-hosting guide says what a Preview gets:** none of the Worker's bindings or secrets. It says how to give
  them what they need, and that Dependabot's pull requests on a copy are not needed. `update-copy` keeps Dependabot's
  file out once a copy has deleted it. ([#72](https://github.com/gateweavehq/id/pull/72))

### Upgrading

No migration. If you gave a Preview a database, give Previews a secret of their own, or they now answer 503: `pnpm
wrangler preview base-config secret put BETTER_AUTH_SECRET`. Anyone with an account on such a Preview should treat its
sessions as forgeable until then.

## [0.10.1] - 2026-11-06

A copy's settings now stay through a deploy. If you set anything on a self-hosted copy as a Text variable in the
dashboard, read this one: it may have been gone since your last deploy. No migration.

### Fixed

- **Settings made in the dashboard stay through a deploy.** Wrangler removes a plain-text variable it does not find in
  `wrangler.jsonc` unless `keep_vars` says otherwise, and ours did not. So every push and every `update-copy` took away
  what had been set as a Text variable, without a word. `TURNSTILE_SITE_KEY` going turns Turnstile off, and email, the
  issuer and the legal pages could go the same way. Secrets were not affected, and neither was Gateweave Cloud.
  ([#68](https://github.com/gateweavehq/id/pull/68))

### Upgrading

No migration. After updating, look through the Worker's variables in the dashboard and set again what has gone. A site
key missing there means Turnstile was off until now. A variable taken out of `vars` in `wrangler.jsonc` now stays on the
Worker until someone removes it in the dashboard.

## [0.10.0] - 2026-11-06

People can now delete their own account. One migration, no new setting.

### Added

- **Deleting your account, on the account page.** It takes a session from the last day, and the password if the account
  has one. The account goes at once, with its sessions, its ways of signing in and every app's tokens. The person gets
  an email where the server sends email, and audit rows stay for their ninety days.
  ([#63](https://github.com/gateweavehq/id/pull/63))
- **Two people have to stay.** The only owner of a workspace hands it over or deletes it first, and the answer names
  each one. Whoever runs the server stays until someone else does, as
  [self-hosting.md](https://github.com/gateweavehq/id/blob/main/docs/self-hosting.md) says. A new trigger,
  `deployment_keeps_its_owner`, in migration `0016`, holds that however a request comes to try.
  ([#63](https://github.com/gateweavehq/id/pull/63))

### Worth knowing

- **Apps keep their own copy.** Deleting an ID account does not delete what an app holds, and Track and Agents keep
  their own accounts on purpose. A first-party app hears only if it signed in through a session that is still alive, and
  a workspace app does not hear at all, so someone can stay signed in to an app for a while. The page and the email both
  say so.
- **Better Auth's `/delete-user` stays off.** It would let someone with a password through without it, and could leave
  them with no way back in if the last step were refused.

## [0.9.1] - 2026-11-06

A security fix for anyone running their own server, and two smaller changes. No migration and no new setting.

### Fixed

- **Removing a password takes the password.** `/unlink-account` asked only for a session from the last day, so on an
  account that also had GitHub, a stolen cookie could remove the password and then set its own through
  `/account/first-password`. It now asks for the password, with five tries a minute from one client address. Nothing
  changes on any page, since none offers this. ([#64](https://github.com/gateweavehq/id/pull/64))
- **`scripts/update-copy.mjs` reads `wrangler.jsonc` as data.** A comment could hide a rename, a binding's name could
  pass for the Worker's, and a release pointing `DB` at another database went through. It now compares each resource
  with its binding, and stops if it cannot read the file. ([#62](https://github.com/gateweavehq/id/pull/62))

### Added

- **A guide to putting Cloudflare Access in front of an internal app,** `docs/cloudflare-access.md`, written from a real
  run against Access. ([#61](https://github.com/gateweavehq/id/pull/61))

## [0.9.0] - 2026-11-06

ID now signs with RS256, as OpenID Connect requires, and the OpenID Foundation's conformance suite passes its Basic OP
and Config OP plans against it, in a run anyone can repeat. ID is not certified: that is a separate step with the
Foundation, and all this says is that the suite passes, with the differences written down. A standard library that sends
its secret in the body or has no PKCE can now connect, and a request that stops at ID gets a page that says why.

**Read this before updating.** Moving to RS256 takes more than updating ID, as the first two items below say.

### Changed

- **ID tokens and logout tokens are signed with RS256, with a 2048-bit key.** OpenID Connect Core requires it of a
  provider, and it is what a library expects if nobody told it otherwise. The first time discovery, the keys or a token
  is asked for, a server makes the key itself, with no migration and nothing to set. The old ES256 key stays published
  until it runs out and for 30 days after, so tokens already out still verify. **An app set to accept only ES256 has to
  accept RS256 before you update.** v0.8.0's docs said ES256, so one you set up from them may be. (#54, #57, #59)
- **If you run Gateweave Track or Gateweave Agents against your own ID, redeploy them straight after updating it, and
  again if you roll ID back past this release.** They read which algorithms to accept from discovery when an isolate
  starts, and keep the answer for as long as it lives. Until then a running one refuses every RS256 token, sign-ins and
  logouts alike, and ID does not try a refused logout again. Any other app that holds on to discovery the same way needs
  the same. (#59)
- **Discovery says only what works.** It no longer offers `private_key_jwt` and the algorithms for it, DPoP, `public`
  subjects or `select_account`, none of which an app could use here. (#54)

### Added

- **An app can say what its library needs.** It can send its secret in the body of the request instead of by HTTP Basic,
  and can do without PKCE. Both are under "If your app's library needs something else" on the form for a workspace's
  apps, and `--client-auth` and `--no-pkce` on `apps:add`. Nothing changes for an app that says nothing. An app without
  PKCE has to send a nonce and check it, which ID cannot see. The form says so, and turning PKCE off asks for a recent
  sign-in. [Connect an
app](https://github.com/gateweavehq/id/blob/main/docs/connect-an-app.md#if-your-library-needs-something-else) has the
  details. (#56)
- **`pnpm test:conformance` runs the OpenID conformance suite against a local build.** It needs Docker, runs in a few
  minutes, and fails on any difference from what is written down, a better result included. CI runs it when the app's
  code or its dependencies change, and weekly. [The suite's
page](https://github.com/gateweavehq/id/blob/main/docs/conformance.md) lists what does not plainly pass, and why:
  warnings that stay, skips the suite allows, pages it leaves for a person to look at, and one test that fails on
  purpose for apps a workspace adds, since a quiet redirect to an app anyone can add would make ID an open redirector.
  (#58)

### Fixed

- **A request ID cannot answer says so.** When a request names a redirect address its app has not registered, or an app
  that does not exist, there is nowhere safe to send someone back to. Someone signed in used to land on their account
  page with no word of what happened, and someone signed out on the sign-in page, told that signing in with GitHub had
  not worked. It now stops at a page that says what happened in its own words. (#55)

## [0.8.0] - 2026-11-06

A server you run yourself now belongs to its first account and closes behind it, can invite people with or without
email, and has a guide. Signing out reaches an app that was down for hours. One fix here is for a security problem in
every release so far.

### Security

- **An address written with the Kelvin sign skipped the cap on sign-up codes.** U+212A lowercases to `k`, and the check
  in front of a code read the address as typed while the code path lowercased it first. So an address containing a `k`,
  written that way, could keep getting new codes past the cap on codes per address, each with new tries at guessing it.
  Rate limits by client and Turnstile still applied. Every release so far has this. (#47)
- **How long an answer takes no longer tells addresses apart.** Asking for a sign-up code, entering one and asking to
  reset a password now take at least a second, whatever the answer, which covers the differences we measured. A rare
  slower answer could still differ. (#47, #50)

### Added

- **A new server belongs to its first account.** It starts closed, with no owner, and whoever makes the first account
  owns it, so claim it as soon as it is up. A deployment that upgrades stays open, and its oldest account owns it. (#43)
- **The owner decides who can join.** A "This server" section on their account page opens or closes sign-up and invites
  people, by email or with a link to pass on. While it is closed, only the owner makes workspaces, only workspaces they
  run can invite, and an admin elsewhere cannot get around that by promoting the owner. (#43, #45, #49, #50)
- **A server can run without email.** A new deployment starts that way. The first account claims it with a form, the
  owner's word stands in for proof of an address, and GitHub does not reach an account nothing proved. With GitHub set
  up, the first account comes from GitHub instead, and claiming goes behind Turnstile where that is set up. (#45, #48)
- **A guide to running your own ID.**
  [`docs/self-hosting.md`](https://github.com/gateweavehq/id/blob/main/docs/self-hosting.md) covers the Deploy button,
  the command line, every setting, someone who is locked out, backups and updating. `scripts/update-copy.mjs` takes a
  release into a copy made with the button. (#46)
- **Missed sign-outs are tried again.** When an app cannot be reached, its back-channel logout goes on a Cloudflare
  Queue and is tried for about 20 hours, each time with a new token. (#44)
- **A workspace's app list says who added each app,** and when that person has left. (#42)
- **ID has its own mark,** a key, on its favicon, home page and README, and the home page says what ID does today. (#51)

### Fixed

- An app repeating a refused refresh is recorded once an hour, so it cannot push the rest of someone's activity off
  their page. (#41)
- Long names no longer push confirm buttons off a phone's screen. (#40)

### Upgrading

- Migrations `0012` to `0015`, which a deploy applies.
- **A deployment that upgrades keeps working as it did:** sign-up stays open and its oldest account becomes the owner,
  who can close it.
- **There is a new queue,** which a deploy from the command line makes. A token you deploy with needs the Queues
  permission. Whether the Workers Builds token can make the queue has not been tried. On a copy made with the button, if
  the deploy stops there, run `pnpm wrangler queues create` with your queue's name, then deploy again.

## [0.7.0] - 2026-11-05

A deployment can now link its legal notice, privacy policy and terms from every page of ID. (#36)

### Added

- **Links to a deployment's legal pages.** `LEGAL_NOTICE_URL`, `PRIVACY_POLICY_URL` and `TERMS_URL` are unset by
  default, so a copy someone else runs shows none of Gateweave's and can show its own. Any that is set and is an http(s)
  address is linked from every page, in a new tab with no referrer, since some of these pages carry a token in their
  address. Where an account can be made, `TERMS_URL` also adds that continuing means agreeing to them. (#36)

### Upgrading

No migrations. Nothing changes until the settings are set. Track and Agents have the same three.

## [0.6.0] - 2026-11-05

A workspace's admins can now keep an app to some of its people with groups, and an app can ask which groups someone is
in. (#35)

### Added

- **Groups in a workspace.** Admins make groups, put members in them, and keep an app to one or more of them under **Who
  can use it** on its page. An app that names no groups stays open to every member, as before. Someone in none of the
  groups an app names cannot sign in to it, and hears nothing of the app from the page that turns them away or from
  their own activity. Being an owner or an admin lets nobody in by itself, and a group with nobody in it admits nobody.
  (#35)
- **Losing access happens at once.** Taking someone out of a group, or changing an app's list, ends their tokens and
  their consent for any app that no longer admits them, on every device. A group an app names cannot be deleted until no
  app names it, so an app never opens to everyone by losing its last group. (#35)
- **A `groups` scope for a workspace's apps.** Once someone agrees, the ID token and userinfo hold the names of their
  groups in that workspace, and an empty list for someone in none. First-party apps cannot ask for it.
  [`docs/connect-an-app.md`](https://github.com/gateweavehq/id/blob/main/docs/connect-an-app.md) says how to use it.
  (#35)

### Changed

- **A page left open cannot undo a choice.** Saving an app's list says what the page was showing, and a list that has
  changed since is refused. (#35)
- **Some group changes want a recent sign-in:** renaming a group, putting someone in one, and changing an app's list, as
  making someone an admin already does. (#35)

### Upgrading

A deploy applies three migrations, `0009_group_parents`, `0010_groups` and `0011_groups_hold`. Existing workspace apps
stay open to every member, no token is touched, and there are no new settings.

An app a workspace added can now ask for `groups`. One that names its scopes gets nothing new. One that sends no `scope`
asks for everything it may have, so its people are asked again, and their tokens end when they answer. Name the scopes
you want.

## [0.5.0] - 2026-11-05

### Added

- **Anyone can take back an app they allowed.** Their account page lists the workspace apps they have allowed,
  with what each may see, whose it is and where it goes. Taking one back deletes their tokens and their consent
  for it in one batch, and they stay in the workspace. A code the app was handed earlier buys nothing, the app
  cannot get them back with `prompt=none`, and their activity says what happened. First-party apps do not ask,
  so they are not on the list. (#33)

### Changed

- **A token of a workspace's app now rests on a consent, in the database as well as in the code.** Each person
  has one consent for each app. A token written with no consent behind it goes as it arrives, so a sign-in that
  crosses a take-back leaves nothing that works. An answer with a different list of scopes ends the tokens from
  the old one, on every device, and replaces the list rather than adding to it.
  [`docs/connect-an-app.md`](https://github.com/gateweavehq/id/blob/main/docs/connect-an-app.md) says what that
  means for an app. (#33)

### Fixed

- **The provider's own consent routes are closed.** `/oauth2/delete-consent` removed the consent and left the
  tokens, so it looked done without being, and a refresh never reads the consent. `get-consent`, `get-consents`
  and `update-consent` went with it, as nothing here uses them. (#33)
- **A link can no longer stop the buttons on ID's pages working.** The auth client sends a page's signed request
  back with every POST, so an app could link to the account page with a made-up signature and make its forms
  fail. Pages no sign-in flow comes to now drop one from their address. (#33)

### Upgrading

A deploy applies one migration, `0008_tokens_need_consent`. Where someone has more than one consent for an app
it keeps the latest, then adds a unique index and three triggers, so the running code keeps working until the
new code arrives. There are no new settings, and nobody is signed out.

An app a workspace added should ask for everything it needs each time, and end its own session when a refresh
fails. None of the first-party apps ask, so none of this reaches them.

## [0.4.1] - 2026-11-05

### Fixed

- **A Worker that has nothing to do with an app can no longer stop people signing in to it.** Every Worker
  reaches ID from one address, so ID's limits counted them all as one caller, and enough junk from any of them
  used up what Track and Agents need to sign people in. On staging, a sign-in to Track during such junk ended at
  `invalid_code`; on this release it works. A Worker is now counted by its zone, which Cloudflare sets and a
  sender cannot change. Anyone else is counted by their address as before, whatever they claim. The activity log
  keeps no address for a Worker's request, as it says nothing of where a person is. (#31)

### Upgrading

No migration and no new secret. Nobody is signed out.

## [0.4.0] - 2026-11-05

### Added

- **Apps a workspace adds.** A workspace's owners and admins can add their own apps from its page, and
  [`docs/connect-an-app.md`](https://github.com/gateweavehq/id/blob/main/docs/connect-an-app.md) says how to connect one. Only that workspace's members
  can use such an app, and each person is asked first, on a page that says what it is called, whose it is and
  where it goes. Someone outside is turned away and told nothing of it. Removing someone ends what they hold
  from the workspace's apps at once, tokens included, down to database triggers, and deleting a workspace
  deletes its apps. An app stays on its host. Its secret is shown once, and adding an app, replacing a secret
  and deleting an app want a sign-in within the last day. These apps get no back-channel logout yet, so an app
  that keeps its own sessions learns someone has gone when it next refreshes. (#27)
- **Nobody is sent to a workspace's app until they are known to be a member.** Anyone with an account can add
  one, so a wrong request or `prompt=none` could otherwise have made a link to ID a link to anywhere. Anyone
  signed out stays on ID, and anyone outside goes to a page that names no app. For these apps, `prompt=none`
  for someone signed out asks them to sign in rather than answering `login_required`, which departs from
  OpenID Connect on purpose, because that answer could be sent to anyone. Apps everyone can use are as they
  were. (#28)

### Changed

- **`/oauth2/public-client` and `/oauth2/public-client-prelogin` are closed.** They named any app to anyone
  who had its id. ID's own pages did not use them. (#27)
- **`/oauth2/introspect` is closed, and discovery no longer offers it.** ID has no APIs to introspect for, and
  it told an app the id of the session behind a token, which two apps could match someone up by. (#28)
- **The `claims` request parameter is ignored, for every app,** and discovery says so. People are asked about
  scopes, and naming claims one by one got an app more than the page said. No app here used it. (#28)
- **Inviting someone as an admin or owner, or making them one, wants a sign-in within the last day,** or a
  stolen cookie could make its thief an admin with a new session. Inviting a member does not. (#28)
- **No workspace or app can have a name holding `Gateweave`,** compared after folding away capitals, spaces,
  punctuation and letters of the same look. Those names go into invitations sent from this domain. Names that
  exist already stay as they are. (#28)

### Fixed

- An app's address cannot end its host in a dot, which got past the check that it is not this server. (#28)
- The activity log says which app asked to give up a token by the credentials it signed in with, not by what
  the request's body claimed. It also records the redirect URIs of an app added or changed. (#28)
- The page that asks and the page that refuses say what they know from the app's row, never from the link, and
  neither offers a way to an app someone may not know of. (#28)

### Upgrading

A deploy applies one migration, `0007_workspace_apps`. It only adds an index and two triggers, so the running
code keeps working until the new code arrives. There are no new settings. A deployment with no OpenID Connect
provider configured shows no Apps section and has none of these endpoints.

An app that reads `/oauth2/introspect` has to stop, and one that sends `claims` gets what its scopes give. None
of the first-party apps do either.

## [0.3.0] - 2026-11-05

### Added

- **Workspaces.** Someone signed in can make a workspace, rename it, invite people by email, change their
  roles, remove them, leave it and delete it, under `/workspaces`. Accepting an invitation needs a session
  with that verified address, and someone with no account signs up first, which proves it. A workspace
  always keeps an owner, down to database triggers that hold however a row changes. Someone outside a
  workspace gets the same answer as for one that does not exist. Each change goes in the audit log, with who
  did it and to whom. Apps do not use workspaces yet, so this changes nobody's sign-in. (#25)

### Upgrading

A deploy applies two migrations, `0005_workspaces` and `0006_workspace_keeps_an_owner`. They only add
tables, nullable columns, indexes and triggers, so the running code keeps working until the new code
arrives. There are no new settings. A deployment that sends no email still has workspaces, but cannot invite
anyone yet.

## [0.2.1] - 2026-11-04

### Fixed

- **Signing out of ID could leave someone signed in to an app.** An app had one try of five seconds to take
  a back-channel logout, and on production Track once took longer. An app now gets three tries, two seconds
  apart, when it answers with a server error or not at all. An app refusing the logout still gets one. (#21)

### Upgrading

Nothing to do. No migration and no new settings.

## [0.2.0] - 2026-11-04

### Added

- **Two-factor sign-in.** Someone with a password can ask for a code from an authenticator app whenever
  they sign in with it. Passkeys and GitHub do not ask. A code works once, no device is remembered, and
  nothing goes by email, so a mailbox alone never gets past it. Ten recovery codes are shown once, with one
  case and no look-alike characters. Turning it on or off signs apps out through back-channel logout. (#19)
- **`two-factor:remove`,** for someone who has lost their authenticator, their recovery codes and every
  other way in. Whoever runs it has to be sure who is asking, and the person's activity says it was done for
  them. (#19)
- **More in the activity list.** A right password with a code still owed, wrong codes, how someone got past
  the code, turning two-factor on and off, and replacing recovery codes. (#19)

### Changed

- Updated Wrangler, the Cloudflare Vite plugin, Biome and the TanStack devtools. (#17)

### Upgrading

Apply migration `0004_two_factor` before deploying. It rebuilds nothing, and the previous version runs fine
on it. There are no new settings.

`BETTER_AUTH_SECRET` now also encrypts authenticator keys and recovery codes. Replacing it outright makes them
unreadable, and people with two-factor on could not then sign in with a password until `two-factor:remove` is
run for them.

## [0.1.1] - 2026-11-04

### Security

- **Better Auth 1.7.16.** A sign-up or sign-in code could take more guesses than its limit under
  concurrent requests, and verification and email-change links worked for an account other than the
  one they were issued to. The passkey plugin now holds to `userVerification: "required"` and to the
  configured origin itself, so ID's own guards for them are gone, and the tests still refuse both. A
  refused passkey now answers 400. (#16)

## [0.1.0] - 2026-11-04

The first release. Gateweave ID is an OpenID Connect provider that runs entirely on Cloudflare: one
Worker, one D1 database and a Durable Object for rate limits. It holds people's accounts and signs them
in to first-party apps that a deployment registers itself. It has no workspaces or two-factor sign-in
yet, and nobody can register an app of their own, so it is not ready to stand in front of your own
apps.

### Added

- **Accounts.** An address is proven with a code sent by email before an account exists, and the
  password comes after that. Signing in takes a password, GitHub or a passkey. Passwords known from a
  breach are refused when `CHECK_BREACHED_PASSWORDS` is set. (#2, #5, #7, #11)
- **An account page**, where a person manages their name, password, passkeys and sessions, and sees
  their recent activity. (#4, #13)
- **An OpenID Connect provider.** Discovery at the origin, ES256 ID tokens, a different subject for each
  app, PKCE and exact redirect URIs, rotating refresh tokens, and back-channel logout. Apps are
  registered with `pnpm --filter @gateweave/id-web apps:add`, and nothing else can add one. Someone
  the check for who may use an app refuses gets a page saying so, and the app gets no code. (#8, #9)
- **An audit log** of sign-ins, refusals, consents and changes to an account, kept for 90 days. (#13)
- **A strict Content Security Policy** with a new nonce per response, and Turnstile in front of
  sign-in and email when a deployment sets it. (#3)
- **A daily clean-up** of expired sessions, verifications and tokens. (#6)
