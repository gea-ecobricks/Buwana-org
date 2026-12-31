# The Buwana 2.0 server

How the server at `buwana.org` is set up, and how to run it. No secrets belong in this folder, because the repository is public.

| | Live | Test |
| --- | --- | --- |
| Address | `https://buwana.org` | `https://test.buwana.org` |
| Accounts | Buwana 1.0's, through its accounts API | Made up, from `dev/accounts-api.ts` |
| Emails | Mailgun | Shown to anyone at `https://test.buwana.org/test-app/` |
| New versions | You release them | Released by themselves, a few minutes after checks pass on `main` |
| Service | `buwana-live` | `buwana-test` |
| Account it runs as | `buwana` | `buwana-test` |
| Database | `buwana` | `buwana_test` |
| Settings and keys | `/etc/buwana/live` | `/etc/buwana/test` |
| Code | `/srv/buwana/live/current` | `/srv/buwana/test/current` |

Neither copy can read the other's settings or database, change its own code, or change its own tables.

## Try the test copy

Open `https://test.buwana.org/test-app/`. It has two made-up apps to log in from, the made-up people's emails and password, and the emails they are sent. Two apps show that one login opens both. Anyone can open it, so never point the test copy at real accounts. `dev/server.ts` only shows it beside the made-up ones.

Restarting `buwana-test` puts the made-up password back and clears the emails, but not the limits on codes. After 5 codes for one person in a day, use the other person, or a browser that person has logged in with before.

## Release a version to live

Merge it to `main`, wait for the checks, and try it on the test copy. Then, from a computer with the deploy key:

```bash
ssh deploy@buwana.org sudo buwana-release live
```

It only accepts versions that are on `main` and passed their checks. If the new version doesn't answer, the previous one comes back.

| To | Run on the server |
| --- | --- |
| See which version is there | `sudo buwana-release live --status` |
| Go back to an earlier version | `sudo buwana-release live <commit>` |
| Stop automatic releases to test | `systemctl disable --now buwana-test-update.timer` as root |
| See what a copy is doing | `journalctl -u buwana-live -f` as root |

Going back changes the code, not the database. See [db/changes](../db/changes/README.md).

## Change these files

Merging a change to this folder doesn't change the server. After it is merged and released to test, run this as root:

```bash
/srv/buwana/test/current/deploy/set-up-server.sh
```

It keeps all keys, passwords and data. If a service file or an `apps.json` changed, restart that service.

## Set up a new server

1. Start with Ubuntu 26.04 LTS. Install all updates, allow only ports 22, 80 and 443 in the firewall, and turn on automatic security updates.
2. Install the programs: `apt install nginx mysql-server certbot git curl`. Put Node.js 26 from [nodejs.org](https://nodejs.org) in `/opt/node26`, after checking it against `SHASUMS256.txt`.
3. Make MySQL listen on `127.0.0.1` only, with `mysqlx = OFF`. Remove `/etc/nginx/sites-enabled/default`, and set `server_tokens off` in `nginx.conf`.
4. Copy this repository to the server and run `deploy/set-up-server.sh` as root. To rebuild a lost server, first restore `/etc/buwana` and the databases from the backup.
5. Point `buwana.org`, `www.buwana.org` and `test.buwana.org` at the server. On Cloudflare, use "DNS only", so that nobody else can see passwords.
6. Make the certificates. They renew by themselves:

   ```bash
   certbot certonly --webroot -w /var/www/acme --deploy-hook "systemctl reload nginx" --cert-name buwana.org -d buwana.org -d www.buwana.org
   certbot certonly --webroot -w /var/www/acme --deploy-hook "systemctl reload nginx" --cert-name test.buwana.org -d test.buwana.org
   ```

7. Run `deploy/set-up-server.sh` again, which turns the sites on.
8. Release both copies with `buwana-release test` and `buwana-release live`, then run `systemctl enable buwana-test buwana-live` and `systemctl enable --now buwana-test-update.timer`.

Before real accounts are used, live also needs the real key for 1.0's accounts API and Mailgun's settings, in `/etc/buwana/live`.
