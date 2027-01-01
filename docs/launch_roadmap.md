# Buwana 2.0 launch roadmap

Updated December 31, 2026

This is the working plan for building and launching Buwana 2.0 in this repository. It covers the order of work, what each phase must deliver, and what we still need to decide.

- For why we are building 2.0, see the [README](../README.md).
- For how each part is designed, including tables, tokens and rules, see the [architecture](architecture.md). This plan links to it instead of repeating it.

**Contents**

1. [Launch goal](#1-launch-goal)
2. [Where we are](#2-where-we-are)
3. [How we work](#3-how-we-work)
4. [Phases before launch](#4-phases-before-launch)
5. [Phases after launch](#5-phases-after-launch)
6. [Checklist for moving an app](#6-checklist-for-moving-an-app)
7. [Changes needed in 1.0](#7-changes-needed-in-10)
8. [Risks](#8-risks)
9. [Decisions](#9-decisions)

## 1. Launch goal

Buwana 2.0 launches when all three of these are true:

1. **Bearthen** runs on 2.0.
2. **EarthCal** runs on 2.0.
3. **At least three real Bearthen users have connected their Buwana accounts to EarthCal**, using the new connect screen.

The third point is the heart of it. One account that opens many apps is what Buwana is for, so we launch once we have seen it work between two live apps.

AirBuddy, HopeTurtles, Turtle Wrangler and GoBrik stay on 1.0 at launch and move afterwards.

## 2. Where we are

| Item | Status |
| --- | --- |
| Repository, README, licence, architecture | Done |
| Code | Core login, and sign-up without the watershed step, with made-up accounts, tests, automatic checks and the link to 1.0's accounts API. Running on the server, as a live copy and a test copy |
| Server | Its own VPS, set up. See [the server guide](../deploy/README.md) |
| `buwana.org` | Shows the landing page over HTTPS. The test copy is at `test.buwana.org` |
| Link to 1.0's accounts | A private accounts API is reviewed, deployed to 1.0 and checked live. No real account has been read through it yet. It is switched off until 2.0 has a server |

**Next step:** run the OpenID conformance tests, and review the new actions in 1.0's accounts API. Backups, Mike O'Flanagan's access and the link to 1.0 are still open in Phase 0.

## 3. How we work

One developer builds 2.0 with AI assistance, so phases run one after another. Without a second developer to catch mistakes, we rely on:

- **Automatic checks.** Types, tests, code style and dependency alerts must pass before a change is merged.
- **Tests first for anything that touches login.** This includes tokens, passwords, sessions, permissions and connections.
- **A separate AI review** of each security-sensitive change, in a fresh session that didn't write the code.
- **An outside human security review** before real accounts use 2.0, in Phase 4, and a follow-up before launch.
- **A backup admin.** Mike O'Flanagan can restore the service if the developer is unavailable. This needs separate access and written steps.

A phase ends when its "done when" list is met, not on a date.

## 4. Phases before launch

```mermaid
flowchart LR
    p0[0. Foundations] --> p1[1. Core login]
    p1 --> p2[2. Sign-up<br/>and places]
    p2 --> p3[3. App manager,<br/>first stage]
    p3 --> p4[4. Bearthen<br/>moves]
    p4 --> p5[5. Connecting<br/>apps]
    p5 --> p6[6. EarthCal<br/>moves]
    p6 --> p7([7. Launch])
```

### Phase 0: Foundations

**Goal:** a server, an address, and proof that 2.0 can reach 1.0's accounts.

**Reach 1.0's accounts first**

- [x] Check whether 1.0's database offers encryption. It doesn't
- [x] Build a small private accounts API in the 1.0 repository instead, and connect 2.0 to it
- [x] Have the API reviewed in a fresh session, then deploy it to 1.0 with its settings file. The review's fixes didn't change the request or reply format
- [x] Test the live link with `npm run check:accounts-api`. From the developer's computer, each question took about 270 ms
- [ ] Switch the API back on when the server needs it: on 1.0, rename `accounts_api_off_env.php` to `accounts_api_env.php`. It is off because, with no address list, the key is its only protection
- [ ] Try it with one real test account: find it, and log in
- [ ] Limit it to the new server's address, once the server exists. First check that `REMOTE_ADDR` on 1.0's host holds the caller's real address
- [ ] Measure the delay it adds to a login, from the new server. One login asks 1.0 about six questions, so choose a server near 1.0's
- [ ] Ask the host to close the database's port 3306 to the internet, if nothing else uses it

**Server and address**

- [x] Set up the VPS with Ubuntu LTS, nginx, systemd, Node.js 26 and MySQL 8.4. It runs Ubuntu 26.04 with OpenSSL 3.5.5
- [x] Set up a test copy with its own database and made-up accounts, at its own address
- [ ] Add two made-up apps to the test copy, and log in from them on a computer and a phone. The apps are built; the server needs `set-up-server.sh` run once more
- [x] Point `buwana.org` at the server, with HTTPS
- [ ] Protect the domain account with two-step login, a registrar lock and automatic renewal
- [ ] Set up nightly encrypted backups, and restore one to prove they work
- [ ] Give Mike O'Flanagan separate admin access to the server, backups, domain and this repository, and have Mike restore a backup from the written steps

**Repository**

- [x] Create the TypeScript project, with tests
- [x] Add code style checks
- [ ] Run the checks on every pull request, and protect `main` so that they must pass
- [ ] Turn on secret scanning and dependency alerts
- [x] Deploy merged changes to the test copy automatically. The live server needs a manual step
- [x] Add a `SECURITY.md` with a private way to report problems
- [x] Add setup and test commands to the README

**Done when**

- a "hello" page runs at `https://buwana.org`
- a merged change reaches the test copy automatically
- the test copy can read a made-up account through the accounts API

### Phase 1: Core login

**Goal:** a test app can log someone in through 2.0 with an existing account.

Design: [Accounts](architecture.md#accounts), [Tokens](architecture.md#tokens)

- [x] Set up oidc-provider with storage in 2.0's own database
- [ ] Read 1.0's accounts and check existing password hashes. Works with made-up accounts; the real ones wait for a trial with one test account
- [ ] Send the same `sub` and `buwana_id` as 1.0 for every account. The rule is built and tested; real accounts are still to be compared
- [x] Build login and logout
- [x] Build email codes and password reset. Works with made-up accounts
- [ ] Review the new actions in 1.0's accounts API in a fresh session, then deploy them. Until then, the live API can't find a person by email or set a password
- [ ] Choose the address that Buwana's emails come from, and set up Mailgun for it
- [x] Issue ID, access and refresh tokens, with cancellation
- [x] Sign ID tokens with ML-DSA-65 or ES256, set per app, with keys in protected files
- [ ] Replace signing keys on a schedule
- [x] Support both kinds of app: those with a server and a secret, and those without, such as browser and desktop apps, which use PKCE
- [x] Add a plain permission screen, so that no app receives data without agreement. Phase 5 replaces it
- [x] Send `idauth` as `none` and `account_type` as `member` from the first day
- [ ] Carry each person's language and light or dark setting, as 1.0 does. Apps receive both. Buwana's pages match the mode and language an app sends and remember a change in the browser, but don't save either to the account yet, or read the account's language
- [x] Bring over 1.0's look: sky, card, banner, green button, menu, footer, and light and dark modes, on every login page. **Keeping 1.0's look and feel is a top priority**, so new pages start from it
- [x] Add the language menu, with 1.0's seven languages on the login pages, the landing page and the emailed codes
- [ ] Have someone who speaks each language check its texts in `texts/`. Most of the wording is new, and was drafted by AI
- [x] Build the landing page at `buwana.org` from 1.0's: its banner, its introduction and its grid of apps. The apps' links still lead to 1.0, and change as each one moves
- [x] Limit wrong passwords for each account, and log security events without personal details
- [x] Limit emailed codes for each network address and overall, and give browsers where a person has logged in before a limit of their own, so that strangers can't use up their codes
- [ ] Raise the overall limit on codes as apps move, above all before GoBrik, and watch the log for `code_limit_reached`
- [ ] Limit wrong passwords from each network address across accounts. nginx allows 30 sent forms a minute, which slows guessing but doesn't stop it
- [ ] Run the [OpenID conformance tests](https://openid.net/certification/) as part of the automatic checks

**Done when**

- a trial copy of Bearthen logs in through 2.0, stays logged in past 90 minutes, and logs out
- a cancelled token stops working
- the conformance tests pass
- a comparison of test accounts shows identical IDs on 1.0 and 2.0

### Phase 2: Sign-up and places

**Goal:** a new person can create an account on 2.0, and control their data.

Design: [Account settings](architecture.md#account-settings), [Watersheds](architecture.md#watersheds), [Groundwork for 3.0](architecture.md#groundwork-for-30)

- [ ] Rebuild the sign-up screens with 1.0's steps
  - [x] Steps 1 to 3: name; email, password, robot check and terms; emailed code. Works with made-up accounts
  - [ ] Add `sign_up` and `save_profile` to 1.0's accounts API, review them in a fresh session, then deploy them. Until then, nobody can sign up with real accounts
  - [x] Steps 5 to 7: Earthen newsletters; Earthling emoji, country and language; "Hurray!". Works with made-up accounts and made-up newsletters
  - [ ] Step 4: the watershed and community. It will also fill in the country
  - [ ] Make a key for 2.0 in Earthen's Ghost, and set `NEWSLETTERS_API_URL` and `NEWSLETTERS_API_KEY_FILE` on the live copy. Until then, live skips the newsletter step
  - [ ] Each app's own image for each step, as on 1.0
- [ ] Try two or three HydroBASINS levels on Luzon and in one other region we know, then choose one
- [ ] Import the basin shapes, and build the watershed step with its map
- [ ] Give watersheds and communities permanent IDs
- [ ] Write each confirmed watershed name back to 1.0's `location_watershed`
- [ ] Build the **account settings page**, which shows a person all their core information and lets them change it. A placeholder is at `/account`, linked from the menu
  - [ ] Let people open it directly, by logging in to Buwana itself
  - [ ] Your details and your local area, with everything 1.0's `edit-profile.php` has. This needs new actions in 1.0's accounts API
  - [ ] Login and security: change the password, see where you're logged in, and log out everywhere
  - [ ] Your apps: what each one can see, and disconnecting
  - [ ] Newsletters
- [ ] Store profile items with visibility settings, starting as "only me"
- [ ] Build download and delete, including telling connected apps about a deletion
- [ ] Record each consent separately: privacy terms, optional cookies, newsletter
- [ ] Bring the sign-up screens across in all seven languages
- [ ] Test on phones, with a keyboard and with a screen reader, and set a page weight limit

**Done when**

- a person who signs up on 2.0 can also log in to an app still on 1.0
- they can see and change their core information on the account settings page
- they can download and delete their data

### Phase 3: App manager, first stage

**Goal:** apps can be set up and run safely on 2.0.

Design: [App manager](architecture.md#app-manager), [App approval](architecture.md#app-approval)

This stage covers what logins need. The rest comes in Phase 9.

- [ ] Build the Login section: return addresses, client secret, signing method and test login
- [ ] Build the Permissions section. For each permission, the app says **why it needs it**. The connect screen in Phase 5 shows this to people
- [ ] Build the Team section: owner, developer, designer and viewer
- [ ] Build the Activity section: who changed what, and recent login errors
- [ ] List everything 1.0's app manager does, and decide what to keep, before building. It keeps 1.0's look, with one page per app and short sections
- [ ] Build simple Overview and Identity sections, including the app's name, icon, terms and privacy links
- [ ] Build the Look and feel section: image uploads, with a live light and dark preview. Bearthen needs it for its login page
- [ ] Add test and live modes. In test mode, only the app's team can log in. An owner can go live without approval once automatic checks on the app's login settings pass
- [ ] Let GEA admins turn off a misused app
- [ ] Add the optional Approved Buwana App review, with its green check mark
- [ ] Show secrets once, store them as hashes, and let an old one work for a set time during replacement
- [ ] Ask for a fresh login before sensitive changes, and email the app's owners
- [ ] Bring Bearthen's and EarthCal's settings across from 1.0, with new keys and secrets

**Done when**

- a team member can register a test app and log in to it without help
- Bearthen's settings are managed here
- turning an app off stops its logins

### Phase 4: Bearthen moves

**Goal:** the first real app runs on 2.0.

Bearthen goes first because it is new, lightly used and already on Node. Its server also accepts random access tokens already, and finds its users by `sub`.

**Before any real account uses 2.0**

- [ ] Get an outside security review of login, tokens, sign-up, the app manager and the link to 1.0, and fix what it finds
- [ ] Compare IDs on 1.0 and 2.0 for every Bearthen user
- [ ] Practise switching back to 1.0
- [ ] Set up monitoring and alerts for logins, errors and the link to 1.0

**Move**

- [ ] Update Bearthen's server. RS256 and the key address (`jwks.php`) are fixed in its code, in `src/auth/jwks.js` and `src/config.js`
- [ ] Move the website, `b.earthen.io`
- [ ] Release a phone app that uses 2.0. The 1.0 address is fixed in `buwana_auth.py`
- [ ] Have Bearthen's server accept both 1.0 and 2.0 logins until old phone versions are gone
- [ ] Watch for two weeks: failed logins, errors, speed and support messages

**Done when**

- existing users keep their books and settings
- new users can sign up
- the phone app stays logged in
- two weeks pass without a serious problem

### Phase 5: Connecting apps

**Goal:** a person with a Buwana account can connect it to another app, understand what they are sharing, and change their mind.

We build and test this with Bearthen and a test copy of EarthCal. Real EarthCal users come in Phase 6.

**What 1.0 does today, and what must change**

| 1.0 today | 2.0 |
| --- | --- |
| Someone already logged in to Buwana can be passed to a new app without seeing the connect page, because `authorize.php` doesn't check for a connection | Every login checks for a connection. No connection, no data |
| The page lists permissions from the app's settings, not from the request | It shows exactly what the app is asking for now |
| It has no entries for `buwana:basic`, `buwana:profile` or the two profile API permissions, so it doesn't show them | Every permission has its own icon, name and explanation |
| It saves that a person connected, but not what they agreed to | Each agreed permission is saved, with its date and the wording shown |
| Buwana creates the person's record in the app, sometimes by writing to the app's database | The app creates its own record at the person's first login |

**The connection system**

- [ ] Save each person's agreed permissions for each app in 2.0's database, using oidc-provider's grants
- [ ] Record the connection in 1.0's `user_app_connections_tb` too, so 1.0 and 2.0 agree until 1.0 retires
- [ ] Recognise people who connected on 1.0. We don't know what they agreed to, so show them the new screen once
- [ ] Ask again only when an app wants something new, and show only what is new
- [ ] Send the person back to where they were in the app after connecting, on websites, phones and desktop apps
- [ ] Treat permissions as all or nothing. A person agrees to everything the app asks for, or doesn't connect
- [ ] When someone exits without connecting, save no connection and send them back to the app's registered return address with the standard `access_denied` reply. The reply says nothing about the person
- [ ] Tell the app nothing about the person until they have agreed

**The connect screen**

- [ ] Redesign the page to be shorter and clearer: the person's Earthling emoji, the app's icon, one sentence, the permissions, and two buttons: "Connect" and "No thanks"
- [ ] Show which account is connecting, with a "Not you?" link
- [ ] Draw a **custom icon for each permission**, as one SVG set that works in light and dark mode
- [ ] Give each permission a plain name, what it includes, and the app's reason for asking
- [ ] Separate "always shared" from what this app adds, and "can see" from "can change"
- [ ] Mark sensitive permissions clearly, such as exact location and changing the profile
- [ ] Let people open a permission to see their own details that would be shared
- [ ] Translate the page into all seven languages
- [ ] Give every icon a text label, and test with a keyboard, a screen reader and a small phone
- [ ] Try the screen with a few people who haven't seen it, and ask them what the app will be able to see

**The "Sorry" page**

"No thanks" leads here instead of straight out, so that people can make an informed choice.

- [ ] Build a page that says "Sorry, this app requires these permissions"
- [ ] Describe each permission in more detail than the connect screen: what is shared, why this app needs it, and what the app can and can't do with it
- [ ] Use the same icons and names as the connect screen
- [ ] Add a **Back** button, which returns to the connect screen with the login still in progress
- [ ] Add an **Exit** button, labelled with the app's name, such as "Exit to EarthCal". It ends the attempt and returns the person to the app
- [ ] Have each app show its own friendly page when this happens, with a way to try again. This works the same on websites, phones and desktop apps
- [ ] Translate and test it like the connect screen

```mermaid
flowchart LR
    c[Connect screen] -->|Connect| a([App, logged in])
    c -->|No thanks| s["Sorry, this app requires<br/>these permissions"]
    s -->|Back| c
    s -->|Exit| e([App's own page,<br/>not logged in])
```

**Permissions to design icons for**

| Permission | What the person sees | Kind |
| --- | --- | --- |
| `openid`, `buwana:basic` | Your ID, first name, email and Earthling emoji | Always shared |
| `buwana:profile` | Your wider profile, such as last name, language and birth date | Can see |
| `buwana:community` | Your community | Can see |
| `buwana:bioregion` | Your watershed and general location | Can see |
| Exact location (new, not named yet) | Your exact coordinates | Can see, sensitive |
| `buwana:profile.read` | Read your profile from Buwana while you use the app | Can see |
| `buwana:profile.write` | Change your Buwana profile | Can change, sensitive |

Every app also receives the person's IDauth level and account type. The screen says so under "always shared".

**Managing connections**

- [ ] Build a "My apps" page: each connected app, what it can see, when it was connected and last used
- [ ] Add "Disconnect", which cancels the app's tokens at once and removes the connection in 1.0
- [ ] Explain that disconnecting doesn't delete what the app already holds, and link to the app for that

**Tests**

- [ ] A new connection, a returning one, one made on 1.0, a disconnected one, and an app that asks for more
- [ ] "No thanks", then Back and Connect, and "No thanks", then Exit
- [ ] Logged in already, not logged in, and logged in as someone else
- [ ] An app that asks for a permission it isn't registered for is refused

**Done when**

- a Bearthen test user opens the EarthCal test copy, connects without typing their password again, and lands in EarthCal logged in
- the `sub` is the same in both apps
- EarthCal receives only what the person agreed to
- someone who exits from the "Sorry" page returns to EarthCal's own page, not connected, and EarthCal has received nothing about them
- after disconnecting, EarthCal loses access and the connect screen appears next time
- people who try the screen can correctly say what the app will see

### Phase 6: EarthCal moves

**Goal:** EarthCal runs on 2.0, and real Bearthen users connect to it.

EarthCal is quite different from Bearthen. It runs on PHP and in the browser, has Snap and Mac desktop apps, and reads some Buwana data directly.

**Prepare.** This can start early, while EarthCal is still on 1.0.

- [ ] List every place EarthCal uses Buwana's database, pages or APIs, and replace direct database use
- [ ] List which versions of the desktop apps are in use, and how each one logs in
- [ ] Make EarthCal create its own user record at first login, instead of relying on Buwana to do it

**Move**

- [ ] Follow the [checklist for moving an app](#6-checklist-for-moving-an-app)
- [ ] Use ES256 for EarthCal, unless its token checks can move to a server that supports ML-DSA-65
- [ ] Keep refresh tokens out of ordinary browser storage. Hold them on EarthCal's server where possible
- [ ] Allow only EarthCal's own addresses to call 2.0 from a browser
- [ ] Move the website, `earthcal.app`, then release the Snap and Mac apps
- [ ] Accept both 1.0 and 2.0 logins until old desktop versions are gone

**Prove the connection with real people**

- [ ] Invite three Bearthen users to connect to EarthCal
- [ ] Choose them to cover three cases: an old 1.0 account, an account made on 2.0, and someone who already uses EarthCal
- [ ] Ask each of them what was unclear, and find out why anyone stopped
- [ ] Fix what we learn, then invite the rest

**Done when**

- existing EarthCal users keep their calendars and settings
- at least three real Bearthen users have connected to EarthCal, with no duplicate or mixed-up accounts
- two weeks pass without a serious problem

### Phase 7: Launch

**Goal:** Buwana 2.0 is public, and we are ready to support it.

**Ready to launch**

- [ ] Finish a follow-up security review, covering the connect system and EarthCal's browser and desktop logins
- [ ] Test under more load than we expect
- [ ] Restore a backup, and practise switching each app back
- [ ] Write the steps for common problems: the link to 1.0 failing, a leaked secret, a stolen account, a full outage
- [ ] Check that Mike O'Flanagan can follow them
- [ ] Check the privacy terms, HydroBASINS and OpenStreetMap credits, and licences

**Public pages**

- [ ] Check that the landing page explains Buwana in plain words, and lists only apps people can use
- [ ] Publish a guide for developers who want to add Buwana to their app
- [ ] Add a status page and a way to get help
- [ ] Update the README, and add a notice to the 1.0 repository

**Announce**

- [ ] Tell Bearthen and EarthCal users first, then the wider GEA community
- [ ] Watch closely for the first two weeks

**Done when:** all three points of the [launch goal](#1-launch-goal) are met and the lists above are complete.

## 5. Phases after launch

```mermaid
flowchart LR
    p7([7. Launch]) --> p8[8. Guests, IDauth<br/>and app events]
    p8 --> p9[9. The other<br/>apps move]
    p9 --> p10[10. Retire 1.0]
```

### Phase 8: Guests, IDauth and app events

**Goal:** people can try an app as a guest, be confirmed in person, and let apps share what they do.

Design: [Guest sign-up](architecture.md#guest-sign-up), [IDauth](architecture.md#idauth-community-identity-checks), [Events from apps](architecture.md#events-from-apps)

- [ ] Build guest sign-up, and turning a guest into a full account with the same `sub`
- [ ] Add "Continue as guest" to Bearthen first, once we decide what guests can do there
- [ ] Delete unused guests on schedule, and tell the apps
- [ ] Build the confirmation screens with one-time QR codes, and the admin screens
- [ ] Require a second login step for Full and Admin holders
- [ ] Set the first admins directly on the server
- [ ] Show checks in Bearthen and EarthCal
- [ ] Copy levels to 1.0, so the other apps can show them
- [ ] Open app events, with agreement asked on the connect screen

**Done when**

- a guest can try Bearthen, then sign up in full and keep everything they did
- a check given in person appears in Bearthen, EarthCal and one app still on 1.0
- a revoked check disappears from the 2.0 apps within about an hour

### Phase 9: The other apps move

**Goal:** every app uses 2.0.

- [ ] Finish the app manager: People, and the setup guide
- [ ] Move AirBuddy. It finds users by `buwana_id`
- [ ] Move HopeTurtles and Turtle Wrangler. RSA is fixed in the code, and the Android app needs a release
- [ ] Move the Learning site, which runs on Moodle and has its own special case in 1.0's connect code
- [ ] Move GoBrik

**GoBrik is the largest piece.** About 80 of its files connect straight to Buwana's database, and about 50 run queries on it. This work can start while GoBrik is still on 1.0:

1. List what those files read and write.
2. Sort them into data GoBrik gets at login, data it should store itself, and data it must ask Buwana for.
3. Build the few Buwana APIs that are really needed.
4. Move the files over in small groups.

GoBrik's own guest sign-up keeps working until it moves. Its confirmed guests then move into Buwana.

**Done when:** no app has used 1.0 for a month.

### Phase 10: Retire 1.0

- [ ] Move accounts and connections into 2.0's database, after practising on a copy
- [ ] Move passwords to Argon2id as people log in
- [ ] Redirect old `buwana.ecobricks.org` links
- [ ] Keep a final encrypted backup for an agreed time
- [ ] Switch off 1.0 and archive its repository

**Done when:** 1.0 is off and nobody notices.

After this, work on [Buwana 3.0](architecture.md#looking-ahead-to-30) can begin.

## 6. Checklist for moving an app

**Prepare**

- [ ] Register the app on 2.0, in test mode, with a reason for each permission
- [ ] Ask only for permissions the app uses
- [ ] Change the issuer, key address and signing method, including any fixed in the code
- [ ] Check the issuer, audience, expiry and nonce of each login
- [ ] Use refresh tokens where people should stay logged in
- [ ] Create the app's own user record at first login, found by `sub`
- [ ] Add a page for people who chose not to connect, shown when the app receives `access_denied`
- [ ] Replace links to 1.0's pages and APIs, and any direct database use
- [ ] Decide whether to accept guests. If the app finds users by `buwana_id`, switch it to `sub` first

**Test**

- [ ] An old account, a new account, and one that has used several apps
- [ ] Connecting, declining, disconnecting and connecting again
- [ ] Every platform the app runs on

**Go live**

- [ ] Compare IDs for all of the app's users
- [ ] Change the app's links on the landing page, in `src/landing.ts`
- [ ] Keep the old settings ready, and practise switching back
- [ ] Watch for two weeks before starting the next app

**Switching back** means restoring the app's old settings. It works because accounts are shared and IDs are identical. People log in again, and guests can't log in on 1.0 until they have a full account.

## 7. Changes needed in 1.0

These are made in the [1.0 repository](https://github.com/gea-ecobricks/Buwana). Apart from security and bug fixes, 1.0 gets nothing else.

| Change | Needed by |
| --- | --- |
| A private accounts API for 2.0: `api/buwana2_accounts.php`. Deployed, and switched off until 2.0 has a server | Phase 0 |
| Up-to-date security, with fresh signing keys and app secrets | Phase 0 |
| A notice in the README pointing here | Phase 7 |
| An `idauth` column in `users_tb`, sent by `token.php` and `userinfo.php` | Phase 8 |

**What moves, and what doesn't**

| In 1.0 | In 2.0 |
| --- | --- |
| Accounts, passwords and app connections | Kept. Shared first, then moved at the end |
| Look, logos and icons | Kept, and rebuilt in lighter code. A top priority. See [Phase 1](#phase-1-core-login) |
| Wording and translations in seven languages | Reused and checked, page by page |
| Permission names, such as `buwana:profile` | Kept, so apps change as little as possible |
| [Light and dark mode rules](https://github.com/gea-ecobricks/Buwana/blob/main/docs/color-mode-policy.md) | Kept |
| `authorize.php`, `token.php`, `userinfo.php` | Replaced by the library |
| Sign-up and login pages | Rebuilt with the same steps |
| App-connect page | Redesigned. See [Phase 5](#phase-5-connecting-apps) |
| Profile page (`edit-profile.php`) | Becomes the account settings page. See [Phase 2](#phase-2-sign-up-and-places) |
| App terms | Shown in a pop-up, as in 1.0. Each app's text moves with the app |
| App manager | Rebuilt with 1.0's look and a simpler layout. See [Phase 3](#phase-3-app-manager-first-stage) |
| Writing new users straight into an app's database | Dropped. Each app creates its own record at a person's first login |
| Landing page | Rebuilt from 1.0's, in Phase 1 |
| Old page versions, such as `login-old.php` | Left behind |
| Support chat in `cs_system/` | To decide. See [section 9](#9-decisions) |

## 8. Risks

| Risk | What we do about it |
| --- | --- |
| The accounts API in 1.0 is misused | Only a server with the key can call it, it answers about one person at a time, and it never sends password hashes. But the key can set any password, so limiting it to 2.0's address matters |
| The link to 1.0 fails after launch | Monitor it, and show a clear message. Nobody can log in to 2.0 without it until Phase 10 |
| An ID differs between servers, and someone loses their data in an app | Compare every user's ID before each move |
| Connecting creates a second record for someone who already uses EarthCal | Match by `sub`, and test with people who use both apps before inviting everyone |
| People don't understand the connect screen and give up, or agree without knowing | Try it with real people in Phase 5, and measure it in Phase 6 |
| Old desktop or phone versions stop working | Accept both 1.0 and 2.0 logins until they are gone |
| One developer misses a security mistake | A maintained login library, automatic checks, separate AI reviews and two outside human reviews |
| A stolen Full or Admin account hands out checks | Second login step, daily limits, a full history, and revocation |
| The developer is unavailable | Written steps, and Mike O'Flanagan as backup admin |
| EarthCal's direct use of Buwana data takes longer than expected | Start the list early. It doesn't depend on 2.0 |

## 9. Decisions

**Decided**

| Decision | Choice |
| --- | --- |
| What launch means | Bearthen and EarthCal on 2.0, with at least three Bearthen users connected to EarthCal |
| App order | Bearthen, EarthCal, then the others |
| Look and feel | Buwana 1.0's, on every page. A top priority |
| Connecting apps | Its own phase, with a redesigned screen and custom permission icons |
| Permanent address in every token | `https://buwana.org`. Changing it later would mean updating every app |
| App approval | Not needed to go live. An optional review by a GEA admin earns the Approved Buwana App check |
| Access to 1.0's accounts | A small private accounts API in 1.0. 2.0 asks when it needs something; accounts are never copied |
| Server | Its own VPS |
| Refusing a permission | All or nothing. "No thanks" leads to a page that explains the permissions, with Back (to the connect screen) and Exit (to the app) |
| Guests | After launch, in Phase 8 |
| Team | One developer with AI assistance |
| Backup admin | Mike O'Flanagan |

**Still to decide**

| Question | Recommended | Needed by |
| --- | --- | --- |
| Which watershed size feels like home? | Try two or three levels first | Phase 2 |
| What do admins check in an Approved Buwana App review, and which changes need a new one? | Who runs the app, its privacy terms and its permissions. A new review when its name, owner, return addresses or permissions change | Phase 3 |
| Who does the outside security review, and what can we spend? | Ask early, because reviewers book ahead | Phase 4 |
| What is the exact location permission called? | `buwana:location.exact` | Phase 5 |
| Who draws the permission icons? | | Phase 5 |
| What can guests do in Bearthen? | Read and try the app on one device. Syncing needs a full account | Phase 8 |
| How long are unused guests kept? | 7 days if unconfirmed, 3 months if unused | Phase 8 |
| How do admins confirm people they already know? | The QR code, in person | Phase 8 |
| Does 1.0's support chat continue? | Keep it out of the login server | Phase 9 |
