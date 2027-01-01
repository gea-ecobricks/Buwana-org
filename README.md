# Buwana-org
Buwana is an open source user authentication platform for regenerative apps.  Its developed by the Global Ecobrick Alliance along Earthen principles to serve and power apps with quantum-safe, human-friendly and Earth-first design.  First built and launched by the [Global Ecobrfick Alliance](https://ecobricks.org/en/about.php) (GEA), it does the job of a "Log in with Google" button, without a corporation in the middle. It also carries something those buttons don't: a person's connection to their watershed and community.

This repository is the home of **Buwana 2.0**, a complete rebuild of the original PHP system.  See the old Buwana 1-0 repository here (which in fact is still live as we roll out this new version).

**Contents:** [Why we built our own login](#why-we-built-our-own-login) · [Buwana 1.0](#buwana-10) · [Buwana 2.0](#buwana-20) · [Technical overview](#technical-overview) · [Looking ahead to 3.0](#looking-ahead-to-30) · [The name](#where-the-name-comes-from) · [Stewardship and licence](#stewardship-and-licence)

## Why we built our own login

The Global Ecobrick Alliance has been building tools for the plastic transition movement since 2016, when the first version of [GoBrik](https://gobrik.com) helped twenty trainers in Yogyakarta, Indonesia, log their ecobricks. GoBrik has since grown into a platform for ecobrickers around the world.

As it grew, we had to answer an ordinary question: how do people log in? The easy answer was a corporate login service. We used them with great reluctance. They are quick to add and familiar to everyone, but they put a for-profit company between our community and its own tools. That company sets the terms, can change them at any time, and learns who uses which app.  Booo.

This sat badly with our principles. The GEA takes no corporate or government sponsorship, carries no third-party advertising, and works in the open. The front door to our platforms belonged to someone else.

We also had more than GoBrik in mind!  We sensed that there were other apps with the same principles out there and.... on the horizon!  In fact, our developer team already had several app ideas glimmering in our eyes!   The need for a corporate alternative was so dire for us (it felt so wrong to send our users to Fxxxbook and Gxxgle after working so hard to make our own apps and enterprises resonant with Earthen and humanitarian principles, that we started to think the impossible:  could we do it ourselves?!

After much reflection, the Global Ecobrick Alliance center circle decided to go ahead with the project, and our developer team set to work for all our apps, present and future!

It would be:

- **Independent:** no for-profit service between people and their accounts!
- **Open Source:** code that anyone can read, check and improve.
- **Shared:** one account that works across every app, and in time for other organizations that share our values.
- **Rooted:** rather than place people geographicallly in nation states and cities (all ecologically detached human constructs!) we decided to use ground users in watersheds, communities and Earth's cycles.
- **Human Frieldly:** We insisted that from the get-go our platform be multi-lingual, easy on the eyes (dark and light modes, with accessibilities features prioritized.
- **Green:** Following the fifth Earthen principle, we embedded carbon accounting into the platform from the very start so that we could optimize our pages for fast, low-weight loading.

## Buwana 1.0

### How it was built

Buwana 1.0 began in March 2025 with a copy of GoBrik's own account pages, and launched that June. It is written in PHP with a MySQL database, kept separate from the databases of the apps it serves.

It follows OpenID Connect, the open standard behind most "Log in with…" buttons. An app sends a person to Buwana to log in, and Buwana sends them back with a signed token saying who they are. Around that core, 1.0 added:

- a seven-step sign-up that asks for a person's local river and community, and lets them choose an Earthling emoji
- scopes that limit which details each app can see
- an app manager, where developers register and brand their own apps
- login pages in up to seven languages
- a light or dark setting that follows people between apps

### The apps it serves

| App | What it does |
| --- | --- |
| [GoBrik](https://gobrik.com) | Logs ecobricks, plastic, projects and trainings |
| [EarthCal](https://earthcal.app) | A circular calendar that follows the cycles of the Moon, planets and Earth |
| [HopeTurtles](https://hopeturtles.org) and Turtle Wrangler | Plans and tracks missions carrying food and hope by sea |
| [AirBuddy](https://github.com/russs95/airbuddy-online) | Home air monitoring with open-source hardware |
| [Bearthen](https://github.com/russs95/bearthen) | An e-book reader that gives old phones a long second life |
| [Learning](https://learning.ecobricks.org) | A course offering Moodle site for the GEA |

### What it taught us

Buwana 1.0 proved the idea. One account now opens every app above, with no corporate login involved. It also showed us the limits of how it was made:

- **We wrote the login protocol by hand.** This is where mistakes matter most. Reviews in 2026 found security weaknesses, which we have been fixing. A well-tested library is a safer foundation.
- **It grew out of another app.** Code copied from GoBrik brought along pages and scripts that a login service doesn't need, and every extra one has to be kept safe.
- **Its tokens are limited.** They can't be cancelled early, and there is no way to stay logged in for longer, which phone apps need.
- **It depends on RSA signatures,** which future quantum computers are expected to break.
- **Watersheds are only text.** People type or pick the name of a nearby river, so two neighbours can end up in different watersheds.
- **It can't tell who is real.** Anyone can open an account under any name, and apps have no way to know who has been met in person.

These are major issues.  Since we don't have many apps running on Buwana 1.0 we deemed it easier to solve with a fresh start than with repairs.  Oh, and lets not forget about all the major cyber vulnerabilities that have been revealed by AI in 2026!  Using PHP (a relatively old code-base) and the convuluted nature of our last two years of development, we are particularily vulnerable (as security audits of our sites have revealed).  However, we are also particularily well suited to take all our learned lessons and insights and jump into a fresh build of Buwana!

## Buwana 2.0

Enter Buwana**2.0 proves who you are.** It is a new login server, planned for `buwana.org`, that keeps what worked and rebuilds what didn't.

- **People keep their accounts.** The same email, password and Buwana ID will work, with no need to sign up again.
- **Watershed comes first.** In Buwana 1.0 watersheds were a secondary geo sorting category.  With our new version it will become primary.  People choose their watershed from a map, and it becomes a proper record that neighbours share, above country and community.
- **People vouch for people.** We're going to impliment the first stage of our dream of decentralized social authentication!  A new identity check, IDauth, shows that a trusted member has met someone in real life. It needs no identity documents and no outside company.
- **People can start as guests.** Requested by the GEA center circle for facilitating community events, a name and an email will now be enough to try an app. Signing up later keeps everything they did.
- **Stronger security.** 2.0 uses a maintained login library, access that can be cancelled, and quantum-safe signatures for the apps that support them.
- **People control their data.** They can download it, delete it, and choose who sees each part of their profile.

### Moving across

2.0 will run beside 1.0 and share its accounts, so nothing goes offline. Apps move one at a time:

1. Bearthen
2. EarthCal
3. AirBuddy
4. HopeTurtles and Turtle Wrangler
5. Learning
6. GoBrik

Buwana 2.0 launches once Bearthen and EarthCal have both moved and Bearthen users have connected their accounts to EarthCal. The [launch roadmap](docs/launch_roadmap.md) has the full plan.

Once GoBrik has moved, accounts move into 2.0's own database and 1.0 is switched off.

---

## Technical overview

This is a summary of the planned design. [docs/architecture.md](docs/architecture.md) has the full version, including database tables. [docs/launch_roadmap.md](docs/launch_roadmap.md) has the phases, migration steps and open decisions.

```mermaid
flowchart LR
    person((Person)) --> app[Client app]
    app -->|1. asks for a login| buwana[Buwana 2.0]
    buwana -->|2. person logs in and agrees| person
    buwana -->|3. signed proof of login| app
    app -->|4. asks for allowed details| buwana
    buwana --- db[("Identity databases,<br/>closed to apps")]
```

### Technology

| Part | Choice |
| --- | --- |
| Language and runtime | TypeScript on Node.js 26 LTS |
| Web framework | Express 5, with EJS templates |
| Login protocol | OpenID Connect, using [oidc-provider](https://github.com/panva/node-oidc-provider) |
| Database | MySQL 8.4 LTS |
| Server | Its own small VPS: Ubuntu LTS, nginx, systemd |

### Tokens

| Token | Purpose | Form | Lasts |
| --- | --- | --- | --- |
| ID token | Proves who logged in | Signed with ML-DSA-65, or ES256 for apps that can't use it yet | 10 minutes |
| Access token | Lets an app ask for details | Random string, can be cancelled | 30 minutes |
| Refresh token | Keeps someone logged in | Random string, replaced at each use | 60 days without use |

ML-DSA-65 is a quantum-safe signature. RSA isn't used in 2.0.

### Scopes

Scopes decide which details an app receives. Each app is registered for the scopes it needs and can't ask for others. These are the scopes in 1.0, which 2.0 builds on:

| Scope | What the app receives or can do |
| --- | --- |
| `openid` | The person's permanent ID (`sub`). Always included |
| `buwana:basic` | Email, first name and Earthling emoji. Always included |
| `buwana:profile` | Wider profile, such as last name, language, country and birth date |
| `buwana:community` | Community name |
| `buwana:bioregion` | Location and watershed |
| `buwana:profile.read` | Read the profile through Buwana's API |
| `buwana:profile.write` | Update the profile through Buwana's API |

2.0 changes this in three ways:

- Every app receives the person's `idauth` level and their `account_type` (`guest` or `member`).
- Exact coordinates need a permission of their own, separate from the watershed.
- Apps can send Buwana events, such as "training completed", if the person agrees.

### IDauth levels

| Level | Shown as | Meaning |
| --- | --- | --- |
| `none` | Nothing | Registered, not yet confirmed |
| `basic` | Light green check | Confirmed in person |
| `full` | Dark green check | Trusted to confirm others in person |
| `admin` | Ocean blue check | Can give, change or remove any level |

In 2.0, admins do most of the confirming. In 3.0, it opens to the community. An `admin` level in Buwana gives no special rights inside any app.

### Security principles

- Apps never see passwords and can't reach Buwana's databases.
- Passwords are stored only as salted hashes, and login codes only as hashes.
- Signing keys are kept outside the database and replaced on a schedule.
- Each app receives only what its scopes allow.
- Buwana runs on its own server, so a break-in on another site can't reach everyone's logins.

**Found a security problem?** Please don't open a public issue. See [SECURITY.md](SECURITY.md) for how to report it privately.

### Running it

You need Node.js 26 and Docker. So far, an app can log someone in with a made-up account, by password or by a 6-digit code sent by email, and people can reset their password. A new person can sign up, except for choosing their watershed. That works with the made-up accounts only: 1.0's accounts API can't make accounts yet.

In development, emails appear in the terminal instead of being sent. The `TEST_CODE` in `.env` also works in place of any emailed code. The server won't start with it unless the accounts are a local stand-in.

```bash
npm install
cp .env.example .env
docker compose up --detach --wait   # database, for development only
npm run dev:setup      # makes the tables, keys and a test app; run again to start afresh
npm run dev            # http://localhost:3300
npm run check:types
npm run check:style    # npm run fix:style tidies the code
npm test               # needs the database running
```

The accounts come from Buwana 1.0, through its private accounts API. `npm run dev` starts a stand-in for that API, with made-up people. To set up the real link:

1. Run `npm run new:accounts-key`. It saves a new key in `local/accounts-api-key-live`, and shows a settings file that holds only the key's fingerprint.
2. Save that settings file as `accounts_api_env.php` in the web root of the 1.0 server.
3. In `.env`, set `ACCOUNTS_API_URL=https://buwana.ecobricks.org/api/buwana2_accounts.php` and `ACCOUNTS_API_KEY_FILE=local/accounts-api-key-live`.
4. Run `npm run check:accounts-api`. It changes nothing on 1.0.

To test against 1.0's real code on your own computer, start `tests/accounts_api/compose.yaml` from the [1.0 repository](https://github.com/gea-ecobricks/Buwana), then run:

```bash
TEST_ACCOUNTS_API_URL=http://127.0.0.1:3321/api/buwana2_accounts.php npm test
```

---

## Looking ahead to 3.0

**3.0 shows where you belong and what you care for.** Once every app is on 2.0, we want to build on it with:

- deeper profiles, with skills people can teach and what they've done across the apps
- a home page for each watershed
- a shared record of stewardship, with no scores or leaderboards
- decisions made by the people of a watershed
- Connecting and using Earthcal's CycleCal API for time management
- We'll have a calendar of local ecological cycles for each watershed, from EarthCal
- secure messaging across apps, as a separate add-on
  

## Where the name comes from

*Buwana* (also *bhuwana* or *bhuana*) means "world" or "universe" in Indonesian, Javanese and Balinese. It comes from the Sanskrit *bhuvana* (भुवन), meaning "world".

It is a relative of *bumi*, the Indonesian word for "Earth", from the Sanskrit *bhūmi*. Both words grow from the same root, *bhū*, "to be" or "to become".

## Stewardship and licence

Buwana is developed and looked after by the Global Ecobrick Alliance, a not-for-profit Earth Enterprise based in Indonesia.

- **Code:** GNU General Public License v3.0
- **Documentation and other content:** [Creative Commons BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), credited to the Global Ecobrick Alliance
- **Names and logos:** Buwana, GoBrik, AES, Ecobricks.org and Global Ecobrick Alliance are not covered by these licences and need written permission

These are the [same terms as Buwana 1.0](https://github.com/gea-ecobricks/Buwana/blob/main/LICENSE-ADDITIONAL.md). If you benefit commercially from Buwana, we encourage you to give back to its development or to the wider [ecobrick movement](https://ecobricks.org).
