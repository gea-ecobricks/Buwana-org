# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

This is the home of **Buwana 2.0**, an OpenID Connect login server for the Global Ecobrick Alliance's apps, planned for `https://buwana.org`. As of December 2026, Phase 0 is still open (both copies run on the server, but backups and the link to 1.0 aren't finished; 1.0's accounts API is deployed but switched off) and Phase 1 has begun: core login, email codes and password reset work against made-up accounts. So does sign-up, except for the watershed step. 1.0's accounts API has no `sign_up` or `save_profile` action yet.

- `README.md`: purpose, history and a summary of the planned design.
- `docs/architecture.md`: the full design, including tables, tokens, guests, watersheds, IDauth, the app manager and 3.0 groundwork.
- `docs/launch_roadmap.md`: the phased build and launch plan, with "done when" lists. Section 9 separates decided items from open ones; "recommended" there does not mean decided.

## Commands

Needs Node.js 26 (`.nvmrc`), which runs the TypeScript directly, so there is no build step.

- `docker compose up --detach --wait`: MySQL for 2.0's own data, in memory. `npm run dev` and `npm test` need it
- `npm run dev:setup`: deletes and remakes the development database, and makes keys and the test apps in `local/`. Needs `.env` (copy `.env.example`)
- `npm run dev`: run locally at `http://localhost:3300`, restarting on changes, with a stand-in for 1.0's accounts API on port 3301 and two test apps at `http://localhost:3303/test-app/`
- `npm run check:types`: type check
- `npm run check:style`: code style check (Biome). `npm run fix:style` fixes what it can
- `npm test`: all tests. For one file: `node --test test/accounts.test.ts`
- `npm run new:accounts-key`: makes the key for 1.0's accounts API. `npm run check:accounts-api` tests the link in `.env`, and changes nothing on 1.0

GitHub Actions (`.github/workflows`) runs the type check, style check, tests and `npm audit`.

## Planned stack

TypeScript on Node.js 26 LTS, Express 5 with EJS templates, [oidc-provider](https://github.com/panva/node-oidc-provider) for the protocol, and MySQL 8.4 LTS, on a dedicated Ubuntu VPS with nginx and systemd. The login protocol must come from the library; hand-writing it was 1.0's main mistake.

## Code map

- `src/accounts.ts`: the only code that reaches 1.0's accounts. It asks 1.0's private accounts API, `api/buwana2_accounts.php` in the 1.0 repository. A change to either side needs the same change in the other, and in `dev/accounts-api.ts`.
- `src/claims.ts`: which details each scope gives an app, matching 1.0's `token.php`.
- `src/address.ts`: what counts as one network address for the limits.
- `src/email-codes.ts`: 6-digit codes for logging in and for password reset, with their limits (`LIMITS`, `email_codes_tb`). A limit must give the same answer whether or not the email has an account. `src/email.ts` sends them through Mailgun; `dev/email-api.ts` stands in for it and shows emails in the terminal.
- `src/sign-ups.ts`: unfinished sign-ups (`sign_ups_tb`), encrypted with a key kept only in the browser's cookie. Nothing reaches 1.0 until the email is confirmed. A page must never show that an email already has an account; only the email to it says so.
- `src/newsletters.ts`: the Earthen newsletters, on Ghost. `dev/newsletters-api.ts` stands in for it. Without `NEWSLETTERS_API_URL`, sign-up skips that step. Never tick a newsletter in advance.
- `src/lists.ts`: countries, languages and Earthling emojis to choose from. Names come from `Intl`, in the page's language.
- `TEST_CODE` in `.env` is accepted in place of any emailed code. `readTestCode` in `src/config.ts` stops the server from starting with it unless the accounts API is local. Never weaken that check.
- `src/oidc-store.ts`: oidc-provider's storage in `oidc_records_tb` (`db/schema.sql`). Token IDs are stored only as hashes.
- `src/provider.ts`: oidc-provider's settings. `src/interactions.ts`: login and permission pages, from `views/`.
- `views/`, `public/`, `src/look.ts`: 1.0's look, rebuilt. The theme comes from the `color_mode` cookie, which the app's `mode` parameter sets, so pages never flash. An app's terms go in its `terms` setting as HTML, which `src/terms.ts` must clean before a page shows it. `/account` is a placeholder until Phase 2. An app's own images go in its `look` setting and must be served by Buwana. The footer's CO2 badge is worked out in the browser by `public/page.js`; never use websitecarbon.com's script, which would tell outsiders which login pages are opened. Everything must work without `public/page.js`; the pages allow no inline scripts or styles. The settings bar copies the sizes, timing and grids of 1.0's `header-2026b.php`, but also slides out on hover. The menu copies 1.0's too: beside the page from 960px (pushing it by three quarters of the menu's width), over it below that. Except on phones and tablets, everything is drawn at 80% of 1.0's sizes (`--zoom`), so that the login card fits a laptop's window.
- `src/assets.ts`: serves `public/`. In production it puts a version in every file's address, so browsers keep files for good and still get new ones after a release. In the style sheet, link to files with relative addresses, or they miss the version.
- `src/language.ts`, `texts/`: every word on the pages and in the emails, in seven languages. Never write text straight into a view or route: add it to all seven files, which the type check and `test/language.test.ts` compare. The language comes from `lang` (sent by the menu and by apps), then the `language` cookie, then the browser. The privacy policy is in `texts/privacy/`, copied from 1.0. In `public/style.css` use `inline-start` and `inline-end`, not left and right, because Arabic mirrors the page.
- `src/landing.ts`: the apps in the landing page's grid, separate from `APPS_FILE`, because they still log in through 1.0. Change an app's links when it moves.
- Apps come from the JSON file in `APPS_FILE` until the app manager exists.
- `dev/test-app.ts`, `dev/test-apps.ts`: two made-up apps to log in from, and the emails to the made-up people, also on the test copy at `/test-app/`. Anyone can open them, so they must never run beside real accounts. The test copy runs `dev/`, so what `dev/server.ts` needs must be in `dependencies`.
- `dev/accounts-api.ts`: a stand-in for that API, with made-up people. With `TEST_ACCOUNTS_API_URL` set, `npm test` uses 1.0's real PHP code instead (see `README.md`).
- `schema/` (not in Git, because this repository is public): the structure of 1.0's whole database.
- `deploy/`: the server's nginx, service and release files. See `deploy/README.md`. Merging changes there doesn't change the server until someone runs `deploy/set-up-server.sh`. Never put a secret in it.
- `db/changes/`: changes for databases that already exist. Any change to `db/schema.sql` needs one too.
- `src/log.ts`: security events. Never log names, emails, IDs, codes or tokens.

## Architecture

**Two servers, shared accounts.** 2.0 runs beside 1.0 (`buwana.ecobricks.org`) while apps move one at a time: Bearthen, EarthCal, AirBuddy, HopeTurtles and Turtle Wrangler, the Moodle Learning site, then GoBrik. Launch means Bearthen and EarthCal are on 2.0 and at least three real Bearthen users have connected to EarthCal. Guests, IDauth and app events come after launch. Until 1.0 retires:

- 1.0's database remains the only home for accounts, passwords and app connections. 2.0 reaches it only through 1.0's private accounts API, never the database. Don't copy accounts into 2.0's database.
- 2.0's own database holds sessions, tokens, app settings, watersheds, IDauth, guests, profile items and app events.
- Any app must be able to switch back to 1.0, so IDs must be identical on both servers.

**Identity claims**

- `sub` must be exactly what 1.0 sends: the person's `open_id`, or `buwana_<id>` if they have none. `buwana_id` is sent too, because several apps look people up by it.
- Guests get a long random `sub`, which is saved as `open_id` when they sign up so it never changes. They have no `buwana_id`.
- Every app receives `idauth` (`none`, `basic`, `full`, `admin`) and `account_type` (`guest`, `member`), whatever its scopes. An `idauth` level gives no special rights inside an app.
- 1.0's scope names (`buwana:basic`, `buwana:profile` and so on) are kept. Exact coordinates need a permission separate from the watershed.

**Connecting apps.** Permissions are all or nothing: a person agrees to everything an app asks for or doesn't connect. Declining leads to a page explaining the permissions, with Back (to the connect screen) and Exit (to the app's registered redirect URI with the standard `access_denied` error, so phone and desktop apps aren't left waiting).

**App approval.** An app's owner can go live without approval once automatic checks pass. An optional GEA admin review earns the "Approved Buwana App" check, which must never look like a person's IDauth check.

**Tokens**

- ID token: 10 minutes, signed with ML-DSA-65, or ES256 for apps that can't use it yet. The signing method is set per app. RSA is not used.
- Access token: opaque random string, 30 minutes, revocable.
- Refresh token: opaque random string, rotated at each use, expires after 60 days unused.

**Boundaries**

- Apps never get database access and Buwana never writes into an app's database. Each app creates its own user record at a person's first login.
- Signing keys live in protected files outside the database. Client secrets, login codes and reset codes are stored only as hashes.

**Places.** Map basins (HydroBASINS shapes) and community-named watersheds are stored separately, so a watershed can be renamed or merged without changing the map. Place IDs are permanent and never reused; a merged place's old ID points to the new one. Confirmed watershed names are written back to 1.0's `location_watershed`, but a person's original river name is never overwritten by a guess.

## Conventions

- Database tables use the `_tb` suffix, as in 1.0. Planned table names are listed in `docs/architecture.md`.
- Keeping 1.0's look and feel is a top priority: compare new pages with 1.0's live ones. Pages reuse its translations in seven languages, support light and dark modes, and are kept low-weight because carbon accounting is a design goal.
- New profile items default to "only me" visibility.
- Code is GPL v3; documentation and other content are CC BY-SA 4.0. The project names and logos are covered by neither.
