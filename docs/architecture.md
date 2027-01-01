# Buwana 2.0 architecture

Updated December 29, 2026

This document explains how Buwana 2.0 is designed and why. For the order of work, how each app moves, and the decisions still open, see the [roadmap](launch_roadmap.md).

**Contents:** [Platform](#platform-and-language) · [Accounts](#accounts) · [Tokens](#tokens) · [Guests](#guest-sign-up) · [Watersheds](#watersheds) · [IDauth](#idauth-community-identity-checks) · [App manager](#app-manager) · [App approval](#app-approval) · [Groundwork for 3.0](#groundwork-for-30) · [Looking ahead](#looking-ahead-to-30)

**2.0 proves who you are. 3.0 shows where you belong and what you care for.**

Buwana 2.0 is a new login server at `buwana.org`, written in TypeScript on Node.js. It runs beside Buwana 1.0 and shares its accounts, and apps move over one at a time, starting with Bearthen.

- **People keep their accounts.** Same email, password and Buwana ID on both servers, with no sign-up again.
- **Screens stay familiar.** Sign-up and login keep today's look and steps, apart from the watershed step. The app-connect screen is redesigned to show permissions more clearly.
- **Nothing goes offline.** 1.0 keeps serving every app that hasn't moved, and an app can switch back.
- **Watershed comes first.** It becomes a proper record chosen from a map, above country and community.
- **People vouch for people.** A new identity check, IDauth, shows who has been confirmed in person. Every app receives it. In 2.0 admins do most of the confirming, and 3.0 opens it to the community.
- **People can start as guests.** A name and an email are enough to try any Buwana app. Signing up later keeps the same ID, so nothing is lost or entered twice.
- **2.0 lays the groundwork for 3.0.** Permanent place IDs, visibility settings, app events and personal data controls are built in from the start.

```mermaid
flowchart TB
    subgraph apps[Apps]
        new["On 2.0<br/>Bearthen first: website, then phone app"]
        old["Still on 1.0<br/>EarthCal, AirBuddy, HopeTurtles, Turtle Wrangler, Learning, GoBrik"]
    end
    b2["Buwana 2.0<br/>buwana.org<br/>TypeScript on Node.js"]
    b1["Buwana 1.0<br/>buwana.ecobricks.org<br/>PHP, stays online as it is"]
    db2[("2.0 database<br/>Sessions, tokens, app settings,<br/>watersheds, IDauth, guests,<br/>profile items, app events")]
    db1[("1.0 database<br/>Accounts, passwords, app connections<br/>until 1.0 retires")]
    old -->|one app at a time| new
    new --> b2
    old --> b1
    b2 --> db2
    b2 -->|private accounts API| b1
    b1 --> db1
```

## Platform and language

2.0 uses TypeScript on Node.js 26 with Express 5. Bearthen, AirBuddy and HopeTurtles already run on Node and Express, so one set of skills covers them all.

| Part | Choice | Why |
| --- | --- | --- |
| Language | TypeScript | Catches many mistakes before code runs. Node 26 runs it directly, with no build step. |
| Runtime | Node.js 26 LTS | [Supported until April 2029](https://github.com/nodejs/Release). Node 22 support ends in April 2027. |
| Login protocol | [oidc-provider](https://github.com/panva/node-oidc-provider) | A maintained OpenID Connect library. 1.0's hand-written `authorize.php` and `token.php` are where mistakes are most costly. |
| Pages | EJS templates with 1.0's styles | Keeps the current look. Bearthen's site uses EJS too. |
| Database | MySQL 8.4 LTS | Close to 1.0's MariaDB 10.11, with the map lookups the watershed model needs. |
| Server | Its own small VPS: Ubuntu LTS, nginx, systemd | A break-in on another site can't reach everyone's logins. |

The setup steps already written for `b.earthen.io` can be reused, with newer Node and MySQL versions.

## Accounts

Buwana 1.0's database stays the only home for accounts until 1.0 retires. Copying accounts between two databases would let passwords and profiles drift apart.

- **Connection:** 2.0 never touches 1.0's database. It asks 1.0's private accounts API, [`api/buwana2_accounts.php`](https://github.com/gea-ecobricks/Buwana/blob/main/api/buwana2_accounts.php), over HTTPS. We chose this because 1.0's database doesn't offer encryption.
- **What it answers:** it finds one person by their exact `sub`, checks one email and password, with 1.0's limit of 5 tries in 10 minutes, finds one person by their exact email, and sets a password. It can't list or search people. For the last two, it trusts 2.0 to have checked an emailed code, so the key could open any account. Creating an account (`sign_up`) is built in 2.0 and in its stand-in, but not yet in 1.0. Later phases add recording a connection and saving a watershed name.
- **Passwords:** 1.0 checks them itself, so password hashes never leave it.
- **Who may call:** only a server with the shared key. 2.0 keeps the key in a protected file, and 1.0 keeps only its SHA-256 fingerprint. 1.0 accepts two keys while one is being replaced, and can also limit calls to 2.0's address.
- **2.0's own database** holds what is new: sessions, tokens, app settings, watersheds, IDauth, guests, profile items and app events.
- **Identity:** each person's `sub` must be exactly what 1.0 sends today: their `open_id`, or `buwana_<id>` if they have none. Bearthen finds its users by this value.
- **Passwords:** 2.0 checks the existing hashes as they are. Moving to the stronger Argon2id waits until 1.0 retires, because 1.0 must still be able to read them.
- **Sessions:** logins on 1.0 and 2.0 are separate, so someone using apps on both may log in twice during the move.
- **Login and reset codes:** 6 digits (1.0 uses 5), sent by email. The page offers a new one after 60 seconds, as on 1.0. They work for 10 minutes, only for the login and browser that asked, with 5 tries each. Sending the same code again in that login is allowed, so a reload or double-click does no harm. They are stored only as keyed hashes in `email_codes_tb`, with a key of their own (`EMAIL_CODES_KEY`). The page never shows whether an email has an account.
- **Sign-up:** nothing reaches 1.0 until the person has confirmed their email, unlike 1.0, which makes the account at the first step. Until then the answers wait in `sign_ups_tb` for up to an hour, encrypted with a key that only the person's browser holds, so the database alone shows no name, email or password. The pages never say that an email already has an account. That person gets a different email, with a code that logs them in to it. A code only confirms the email it was sent to, and counts towards the same limits.
- **The `sign_up` action:** 2.0 sends `firstName`, `lastName`, `email`, `password` and `language` (a code such as `en`). 1.0 must refuse an email that already has a row in `credentials_tb`, by replying `{"account": null}`, even if two requests come at once. Otherwise it saves the password's hash, sets `open_id` to `buwana_<id>`, and replies with the account.
- **The last steps of sign-up:** the account exists once the email is confirmed, so someone who stops there can still log in. The login itself is only accepted after the last step. Until then, the encrypted answers hold the person's `sub` in place of their password.
- **The `save_profile` action:** 2.0 sends `subject`, `emoji`, `country` (ISO 3166, matching `iso_alpha_2`) and `language` (such as `en`). 1.0 must look up its own country, continent and language from the codes, keep the old language if it doesn't have the new one, and reply with the account.
- **Newsletters:** 2.0 talks to Earthen's Ghost itself, not through 1.0. Nothing is ticked in advance, except what the person already gets. If Ghost can't be reached, sign-up goes on without this step. Ghost's key opens the whole site, so it is kept in a protected file. Made-up people can never reach the real newsletters.
- **Limits on codes:** a browser where the person has logged in before can ask for 5 codes an hour and 10 a day, which no stranger can use up. It holds a signed `known_browser` cookie for a year, or until the person's password is reset. For all other browsers, one email gets 5 codes a day from one network address and 10 from anywhere, so strangers can't guess more than 50 times a day for one account. One address can ask for 50 an hour and 100 a day, for any emails. Everyone together gets 200 an hour and 1,000 a day, counting only codes really sent. The numbers are in `LIMITS` in `src/email-codes.ts`. Addresses are kept only as keyed hashes, for a day. What remains: someone with two or more addresses can still stop a person getting codes on a new browser, and someone with many can stop them for all new browsers. Passwords and recognised browsers keep working.
- **Password reset:** a code rather than a link, so the person stays in the same login. It ends all of their logins and tokens on 2.0, and `login_resets_tb` records when, so that a request already running can't bring an old login back. It also ends the person's other codes and resets in progress. If the form is sent twice, the second waits for the first, so the password is saved once; a different password sent after that is refused with a message, never dropped silently. This waiting happens in memory, so it needs a single server process. Logins on 1.0 can't be ended early.

## Tokens

2.0 uses signed tokens only to prove a login. Everyday access uses random tokens that the server can cancel at any time.

| Token | 1.0 today | 2.0 |
| --- | --- | --- |
| ID token (who logged in) | RSA-signed, 90 minutes | Signed, 10 minutes, checked once at login |
| Access token (calls an API) | RSA-signed, 90 minutes, can't be cancelled | Random string, 30 minutes, can be cancelled |
| Refresh token (stays logged in) | None | Random string, replaced at each use, ends after 60 days unused |

Refresh tokens fix a gap Bearthen has now: its phone app already asks to refresh, but 1.0 doesn't support it.

An app that keeps people logged in asks for the standard `offline_access` permission, with `prompt=consent`. People agree again after a year at most.

### If RSA is broken

A random token has no signature to break, so only the ID token needs protecting. Each app gets a signing method, and changing it is a setting rather than a rewrite.

- **ML-DSA-65**, the quantum-safe method defined for these tokens in [RFC 9964](https://www.rfc-editor.org/rfc/rfc9964.html), for apps that support it. Bearthen can start with it once its server moves to Node 26.
- **ES256** for apps that can't yet. It is compact and widely supported, but not quantum-safe.
- **No RSA** in 2.0.

ML-DSA-65 tokens are large, about 4.5 KB against 0.4 KB for RSA. Apps must keep them on the server and never in a cookie.

### Keys and connections

- Signing keys live in a protected file on the server, not in the database as in 1.0, and are replaced on a schedule.
- Quantum-safe HTTPS (X25519MLKEM768) needs OpenSSL 3.5 or later, so the server's Ubuntu version must include it.

## Guest sign-up

A guest gives a name and an email and can use an app's basic features straight away, with no password. GoBrik already does this for course sign-ups. In 2.0 it becomes part of Buwana, so every app can offer it.

### Why Buwana, not each app

If each app kept its own guests, a person trying three apps would be three strangers, and none of it would help them sign up. Buwana does the shared part once, and each app keeps control of its own features.

| Buwana handles | Each app decides |
| --- | --- |
| The guest form, email confirmation and spam limits | Whether to offer guest sign-up at all |
| One guest ID, the same in every app | What guests can do, and when to suggest a full account |
| Turning a guest into a full account | Any extra questions it needs, stored in the app |
| Deleting unused guests | Asking permission for its own cookies |

### How it works

1. The app shows "Continue as guest" beside "Log in".
2. The person enters their name and email and agrees to the privacy terms.
3. They return to the app logged in as a guest, on that device only.
4. Buwana emails them a link. Opening it confirms the email and lets them come back later, or on another device.

Until the email is confirmed, apps receive `email_verified: false`. They shouldn't let that guest publish, message other people, or have emails sent on their behalf.

If the email already belongs to a full account, the page gives the same "check your email" reply, and the email offers a login link instead. This way nobody can use the form to find out who has an account.

### What apps receive

Guests log in through the same process as everyone else. Apps receive `account_type`, which is `guest` or `member`, along with the usual `sub`, name and email. A guest's `idauth` is always `none`. Apps must opt in to guests, so an app that isn't ready never receives one.

### Becoming a full account

- Sign-up opens with the name, email and language already filled in, and skips email confirmation if that is done. The person adds a password, watershed and community.
- Their `sub` stays the same, so everything they did as a guest is still theirs. A guest's `sub` is a long random ID, saved as `open_id` when the full account is created. 1.0 already sends `open_id` as the `sub`, so this also works for apps still on 1.0.
- Guests are stored only in 2.0's database. The row in 1.0's `users_tb` is created when they sign up in full.
- If someone uses a guest account and later logs in to an older full account, Buwana tells the app both IDs, and the app moves the guest's data across. This happens only after they log in to the full account.

### Cookies and consent

- Agreeing to the privacy terms and accepting optional cookies are **two separate choices**. The cookie choice is never ticked in advance, and saying no doesn't block guest sign-up. Consent that is forced or bundled generally doesn't count under laws such as the EU's.
- The cookie that keeps someone logged in is needed for the service, so it is explained rather than asked about.
- Permission given on `buwana.org` doesn't cover another website. Buwana can pass on the person's choice as `cookie_choice`, but each app names its own cookies and asks if it uses any optional ones.
- Newsletters are a third choice, also off by default.

### Tables and clean-up

| Table | Holds |
| --- | --- |
| `guests_tb` | Guest ID (`sub`), name, email, language, first app, when the email was confirmed, when last used |
| `consents_tb` | Each choice made by a guest or member: what, which version of the text, yes or no, when |

- Guests who never confirm their email are deleted after 7 days.
- Confirmed guests are deleted after 3 months without use, with an email warning first. GoBrik uses similar limits today.
- Apps are told when a guest is deleted, so they can remove their data too.
- Sign-ups are limited by network address, as in GoBrik, with only a hash of the address kept for a day.

## Watersheds

Each person belongs to one watershed, chosen from a map and stored as a record. Today 1.0 saves only the name of a nearby river as text, so two neighbours can end up with different spellings of the same place.

### How someone chooses

1. They enter their local area, as they do now.
2. The server finds the watershed that contains that point.
3. The map shows its outline, and they confirm it, pick a neighbouring one, or choose "I don't know".

Country follows from the location, and community is chosen after the watershed.

### Where the shapes come from

Use [HydroBASINS](https://data.hydrosheds.org/file/technical-documentation/HydroBASINS_TechDoc_v1c.pdf), a worldwide set of river basins nested in 12 levels, from continents down to local streams. It is free for commercial and non-commercial use, with attribution required.

It has no river names. Names come from OpenStreetMap, then from the communities who live there.

### Tables

| Table | Holds |
| --- | --- |
| `basins_tb` | HydroBASINS shapes: ID, level, which basin it drains into, area, outline |
| `watersheds_tb` | The watersheds people belong to: ID, main name, larger watershed, status (draft or confirmed) |
| `watershed_basins_tb` | Which basins make up each watershed |
| `watershed_names_tb` | Names by language, marking Indigenous and local names |
| `watershed_countries_tb` | Countries each watershed crosses |
| `user_watersheds_tb` | Each person's watershed, how it was chosen, and when |

Keeping basins and watersheds separate lets a community merge or rename its watershed without changing the source map.

### Existing users

- 2.0 suggests a watershed to anyone with a saved location and asks them to confirm it at their next login.
- Their original river name is kept, never overwritten by a guess.
- 2.0 copies each confirmed name into 1.0's `location_watershed`, so apps still on 1.0 keep working.

### Privacy

Apps receive the watershed's ID and name. Exact coordinates, which 1.0 sends along with the watershed, need a separate permission.

## IDauth: community identity checks

IDauth shows whether someone's identity has been confirmed by the community. A check means one thing: **a trusted member met this person in real life and confirmed they are who they say they are.** It isn't a government ID check, and Buwana stores no identity documents.

### The four levels

| Level | Value sent to apps | Shown beside the name | Who has it | What they can do |
| --- | --- | --- | --- | --- |
| No IDauth | `none` | Nothing | Everyone who has just registered | Use Buwana and its apps as normal |
| Basic IDauth | `basic` | Light green check | People confirmed in person | Same as above, with the check |
| Full IDauth | `full` | Dark green check | Members trusted to confirm others | Give basic IDauth to people they meet |
| Admin IDauth | `admin` | Ocean blue check | Buwana's admins | Give any level, and lower or revoke any level |

- Full IDauth holders can't revoke a check. They can report a concern to the admins.
- Nobody can change their own level, and the last admin can't be removed.
- One admin can make another until there are five admins. After that, two admins must agree on each new one.
- Each check also has a text label, such as "Identity confirmed" or "Can confirm others", because colour alone doesn't work for colour-blind people or screen readers.

### How someone is confirmed

1. The two people meet in person.
2. The new member opens "Confirm my identity" in Buwana and shows a QR code. It changes every minute and works once.
3. The Full or Admin IDauth holder scans it while logged in to their own account. They see the member's name and photo.
4. They confirm two statements: "I am with this person now" and "This is who they say they are".
5. The new member sees who is confirming them, and accepts. The light green check appears.

Only people who have met in real life can do this, and there is no remote route to Basic IDauth. Under-18s can be confirmed the same way, on their own.

Software can't prove that two people met: a code could be shown over a video call. The safeguards are that every confirmation carries the name of the person who gave it, daily limits stop mass approvals, and admins can review and revoke.

### What apps receive

`idauth` is sent to every app with every login, whatever permissions the app has, as `color_mode` is today. It has one of the four values above and is never left out.

- **The person logging in:** the level is in the ID token. `/userinfo` always gives the current level, so apps check it there each time they refresh a login.
- **Other people:** a login only describes the person logging in. To show checks beside names in a list or chat, an app's server asks a new Buwana endpoint for up to 100 people at once. It answers only for people connected to that app.
- **Revoked checks:** apps may remember a level for up to one hour, so a revoked check disappears from 2.0 apps within about an hour. Apps still on 1.0 may show it until the person's next login.
- **App permissions stay separate:** Admin IDauth doesn't make someone an admin of GoBrik or any other app. Apps never receive the name of the person who gave a check.

Apps still on 1.0 can show checks too. 2.0 copies each level into a new `idauth` column in 1.0's `users_tb`, and 1.0's `token.php` and `userinfo` send it. The record in 2.0 is always the true one, and 2.0 never reads the copy back.

### Tables

| Table | Holds |
| --- | --- |
| `idauth_tb` | Each person's current level, the name that was confirmed, who gave it, and when |
| `idauth_events_tb` | Every change: who, to whom, old and new level, how, reason, when. Rows are only ever added |
| `idauth_codes_tb` | QR codes in use, stored as hashes, deleted after they expire |

### Keeping it trustworthy

- **Stronger logins:** Full and Admin holders need a second login step (a passkey or an authenticator app). Taking over one of these accounts would let someone hand out checks.
- **Name changes:** when a confirmed person changes their name, the check is hidden until a Full or Admin holder confirms the new one. 2.0 compares the current name with the confirmed one, so a change made on 1.0 is caught too. Otherwise a confirmed account could be renamed to impersonate someone.
- **When a Full holder is revoked:** the checks they gave stay, and admins get a list of them to review.
- **Privacy:** the two people involved and the admins can see who confirmed whom. The place they met isn't recorded.
- **Deleted accounts:** the person's level is deleted. Their entries in the change history keep only an anonymous number.

### How it starts and grows

All four levels are built in 2.0, but the community side stays quiet until 3.0.

**In 2.0, admins do most of the confirming**
1. The first admins are set directly on the server. Everyone else begins at `none`. Existing `role` and `gea_status` values are not converted, because they never meant that someone was met in person.
2. Admins confirm people they know in real life.
3. Full IDauth works, but admins give it to only a few people. This tests the process on a small scale.
4. Buwana and its apps show the checks but don't yet invite everyone to get one.

**In 3.0, it opens to the community**
1. Admins give Full IDauth to trusted members in each region, such as GEA trainers.
2. Buwana guides people towards being confirmed. See [Guiding people to be confirmed](#guiding-people-to-be-confirmed).
3. Communities start nominating their own Full IDauth holders.

## App manager

One page per app, with short sections instead of long forms.

| Section | What it holds | Stage |
| --- | --- | --- |
| Overview | Health, sign-ups and what needs fixing | First, in a simple form |
| Identity | Name, slogan, description, links, contact | First, in a simple form |
| Login | Return addresses, client secret, signing method, guests, test login | First |
| Permissions | Each permission in plain words, why the app needs it, and what people will see | First |
| Team | Owner, developer, designer and viewer roles | First |
| Activity | Who changed what, and recent login errors | First |
| Look and feel | Image uploads, with a live light and dark preview | First |
| People | User numbers, with personal details limited to what the app may see | Second |

### Rules to build in

- Each section saves separately, checks fields while the person types, and shows what will change before saving.
- Only the fields that login needs are required.
- Sensitive changes ask the person to log in again, and email the app's owners.
- Secrets are shown once and stored as hashes. An old one keeps working for a set time during replacement.
- Signing keys never leave the server and are never shown.
- New apps start in test mode, where only their team can log in.
- No approval is needed to go live. See [App approval](#app-approval).
- Every switch does what it says: turning an app off stops its logins.

## App approval

Anyone can launch a Buwana app without waiting for an admin. Review is optional, and earns the app a green check mark: **Approved Buwana App**.

| Status | How an app gets it | What people see |
| --- | --- | --- |
| Test | Every new app starts here | Only the app's own team can log in |
| Live | The owner switches it on, once automatic checks on its login settings pass | The app's name, with no check mark |
| Live and approved | The owner asks for a review, and a GEA admin approves it | A green check mark with the words "Approved Buwana App" |

- Approval changes nothing about how logins work or what data an app can receive.
- The check is always shown with its words, on Buwana's login and app-connect pages. IDauth uses green checks for people, so an app's check must never look like one.
- Only Buwana shows the check as proof. An app could copy the picture onto its own pages.
- Admins can take approval away, and can turn off an app that is misused. Every decision records who made it, when and why.
- What reviewers check, and which changes need a new review, is still [to be decided](launch_roadmap.md#9-decisions).

## Groundwork for 3.0

These four things are built in 2.0 because they are hard to add once people and apps depend on Buwana.

### Permanent IDs for places

Communities and watersheds get permanent IDs, as people have. Apps save the ID and never the name, because names change.

- An ID is never reused. When two places merge, the old ID points to the new one.
- 1.0 already numbers its communities, but its sign-up looks them up by name. 2.0 always uses the ID.
- Each community can be linked to its watershed.

### Account settings

One page, at `/account`, where a person sees everything Buwana knows about them and can change it. It replaces 1.0's `edit-profile.php`. The page is a placeholder until Phase 2.

| Section | What it holds |
| --- | --- |
| Your details | Name, email, birth date, language and Earthling emoji |
| Your local area | Community, watershed, location and time zone |
| Login and security | Password, and where the person is logged in |
| Your apps | Each connected app, what it can see, and a way to disconnect it |
| Who sees what | The visibility of each profile item, as below |
| Newsletters | Which ones the person gets |
| Your data | [Download and delete](#download-and-delete) |

- Each section saves separately. Changing the email or the password asks the person to log in again, and a new email must be confirmed with a code.
- Accounts stay in 1.0's database, so changes go through 1.0's accounts API.

### Visibility for each profile item

Every profile item is stored with who can see it: **only me, my community, my watershed,** or **everyone**. New items start as "only me". An app sees an item only if the person has also given that app permission.

### Events from apps

An app can tell Buwana that something happened, such as "training completed" or "ecobrick logged".

- The person must agree first, separately for each app, and can stop it at any time.
- Each app has a fixed list of event types. An event holds only the type, the date, the person's `sub`, and a link or a number if needed.
- Events start as "only me". The person can see and delete each one.
- An app can send events before its logins move to 2.0. This matters for GoBrik, which has the most to share and moves last.

### Download and delete

- **Download:** one file with everything Buwana holds about the person, in a format both people and software can read.
- **Delete:** removes the account and everything attached to it, after a second login and a waiting period of a few days in case of a mistake. Backups clear on their normal schedule.
- **Connected apps:** Buwana tells each app about the deletion and shows the person which ones have confirmed. Each app says what it must keep, such as payment records.

### Tables

| Table | Holds |
| --- | --- |
| `community_ids_tb` | Each community's permanent ID, its number in 1.0, its watershed, and what it merged into |
| `profile_items_tb` | One row per profile item: whose, what type, the value, who can see it |
| `app_events_tb` | Events sent by apps, with who can see each one |
| `data_requests_tb` | Download and deletion requests, and which apps have confirmed |

`watersheds_tb` also records what a watershed merged into.

## Looking ahead to 3.0

3.0 starts once every app has moved and 1.0 is switched off. This section records the direction, not the design.

| Part | What it is | What it needs from 2.0 |
| --- | --- | --- |
| Deeper profiles | Where someone belongs, what they can offer and what they've done | Visibility settings, app events |
| Community IDauth | Members confirm each other, with guidance | IDauth, tested by admins |
| Watershed home pages | A living page for each watershed | Permanent place IDs |
| Stewardship record | A shared history of regenerative work | App events, IDauth |
| Community decisions | Members of a watershed decide together | IDauth, watersheds |
| Watershed calendar | EarthCal's local cycles, shown in Buwana | Permanent watershed IDs |
| Secure messaging | Private messages across apps | Decided later |

Login must stay small and reliable, so these run as separate services that use Buwana to log in. If one fails, people can still log in everywhere.

### Deeper profiles

Profiles are built first, because the other parts draw on them. A profile can show:

- the person's watershed, community and languages
- skills they can offer or teach
- what they've done across the apps, such as ecobricks made, trainings led and turtles helped
- who confirmed them in person, if both people agree to show it

The person chooses who sees each item. Profiles of under-18s are never visible to everyone.

### Guiding people to be confirmed

- A person's profile explains what the check means and how to get one.
- It suggests places to meet a Full IDauth holder: first trainings and community events, then holders in their watershed who have agreed to be found.
- Under-18s are pointed to events only, never to an individual.
- The in-person rule stays. Buwana helps people meet, and never confirms anyone online.

### Watershed home pages

Each watershed gets a page with its names, communities, projects and events from every app. People appear only if they choose to. The page works even when a watershed has just a few members.

### Stewardship record

A shared history of regenerative work, confirmed by people who were there. It has no scores or leaderboards, because those reward quantity over care. App events supply the first entries, and people can add work done outside the apps.

### Community decisions

Confirmed members of a watershed can agree on its name, nominate Full IDauth holders and choose projects. Only people with an IDauth check take part, one voice each. Admins still give the level itself.

### Watershed calendar

Today EarthCal uses Buwana for login. In 3.0 it also gives something back: Buwana shows an EarthCal calendar for each watershed, with local ecological cycles such as first rains, flowering and migrations, and lets people track them.

- It uses EarthCal's planned cycle API. EarthCal keeps the cycles and what people record, and Buwana only displays them.
- The API should be planned with this in mind. It needs to accept a watershed's permanent ID and a date range, and return each cycle's name, dates, source, and whether the dates are predicted or observed.
- Exact nesting or breeding sites of vulnerable species are never shown.

### Secure messaging

Secure messaging waits until 3.0. It will be an add-on app that uses Buwana for login, not part of the login server. Its design is left open for now.
