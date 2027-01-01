import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { after, before, beforeEach, describe, test } from "node:test";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { TEST_PASSWORD } from "../dev/accounts-api.ts";
import type { Email } from "../dev/email-api.ts";
import { startNewslettersApi } from "../dev/newsletters-api.ts";
import { type AccountsApi, createAccounts } from "../src/accounts.ts";
import { readNewslettersApi } from "../src/config.ts";
import { LANGUAGES, textsIn } from "../src/language.ts";
import { EARTHLINGS, listCountries, listLanguages } from "../src/lists.ts";
import { createSignUps, isEcobrick, readEmail, readName, splitName } from "../src/sign-ups.ts";
import { accountsApi, Browser, CALLBACK, codeIn, startServer, waitForEmail } from "./helpers.ts";

const PASSWORD = "a brand new password";
type Page = Awaited<ReturnType<Browser["open"]>>;

function authUrl(issuer: string, more: Record<string, string> = {}): URL {
  const url = new URL("/auth", issuer);
  url.search = new URLSearchParams({
    client_id: "server-app",
    redirect_uri: CALLBACK,
    response_type: "code",
    scope: "openid buwana:basic",
    ...more,
  }).toString();
  return url;
}

const answers = (email: string, more: Record<string, string> = {}) => ({
  email,
  password: PASSWORD,
  confirm: PASSWORD,
  human: "ecobrick",
  terms: "yes",
  ...more,
});

// 1.0's real accounts API can't make accounts yet.
const skip = process.env.TEST_ACCOUNTS_API_URL ? "1.0's API has no sign_up action yet" : false;

describe("sign-up", { skip }, () => {
  let issuer: string;
  let db: Pool;
  let emails: Email[];
  let api: AccountsApi;
  let members: Awaited<ReturnType<typeof startNewslettersApi>>["members"];
  let newslettersWork = true;
  /** What happens to the next requests to make an account or save a profile. */
  let trouble: "none" | "refused" | "reply lost" = "none";
  let made = 0;
  const cleanups: (() => unknown)[] = [];

  before(async () => {
    const t = { after: (fn: unknown) => cleanups.push(fn as () => unknown) } as never;
    api = await accountsApi(t);
    // Stands between the two, to lose requests and replies.
    const proxy = createServer(async (req, res) => {
      const question = (await json(req)) as { action: string };
      const signsUp = question.action === "sign_up";
      if (question.action === "save_profile" && trouble !== "none") return res.writeHead(500).end();
      if (signsUp && trouble === "refused") return res.writeHead(500).end();
      const reply = await fetch(api.url, {
        method: "POST",
        headers: { "x-buwana-key": String(req.headers["x-buwana-key"]) },
        body: JSON.stringify(question),
      });
      if (signsUp) made++;
      if (signsUp && trouble === "reply lost") return res.writeHead(502).end();
      res.writeHead(reply.status).end(await reply.text());
    });
    await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done));
    cleanups.push(() => {
      proxy.closeAllConnections();
      proxy.close();
    });
    const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
    const ghost = await startNewslettersApi(0);
    members = ghost.members;
    const flaky = createServer(async (req, res) => {
      if (!newslettersWork) return res.writeHead(500).end();
      const { method = "GET", headers } = req;
      const reply = await fetch(`${ghost.url}${req.url}`, {
        method,
        headers: { authorization: headers.authorization ?? "" },
        ...(method !== "GET" && { body: JSON.stringify(await json(req)) }),
      });
      res.writeHead(reply.status).end(await reply.text());
    });
    await new Promise<void>((done) => flaky.listen(0, "127.0.0.1", done));
    cleanups.push(() => {
      for (const server of [flaky, ghost.server]) {
        server.closeAllConnections();
        server.close();
      }
    });
    const newslettersUrl = `http://127.0.0.1:${(flaky.address() as AddressInfo).port}`;
    const options = { api: { url, key: api.key }, newslettersUrl };
    ({ issuer, db, emails } = await startServer(t, "sign_up", options));
  });
  after(async () => {
    for (const cleanup of cleanups) await cleanup();
  });
  beforeEach(async () => {
    emails.length = 0;
    trouble = "none";
    newslettersWork = true;
    members.length = 0;
    made = 0;
    await db.query("DELETE FROM email_codes_tb");
    await db.query("DELETE FROM sign_ups_tb");
  });

  async function toDetails(browser: Browser, name = "Ana Test", more = {}) {
    const login = await browser.open(authUrl(issuer, more));
    const link = /href="([^"]+\/sign-up)"/.exec(login.html)?.[1];
    assert.ok(link, "no link to sign up");
    return browser.submit(await browser.open(link), "/sign-up", { name });
  }

  async function toCode(browser: Browser, email: string) {
    const confirm = await browser.submit(await toDetails(browser), "/details", answers(email));
    assert.match(confirm.html, /Alright Ana, let&#39;s confirm your email/);
    const count = emails.length + 1;
    const page = await browser.submit(confirm, "/sign-up/email");
    return { page, email: await waitForEmail(emails, count) };
  }

  const enter = (browser: Browser, page: Page, code: string) =>
    browser.submit(page, "/check-code", { code });

  const PROFILE = { emoji: "🐢", country: "PH", language: "fil" };

  /** Up to the page with the newsletters. */
  async function toNewsletters(browser: Browser, address: string) {
    const { page, email } = await toCode(browser, address);
    return enter(browser, page, codeIn(email));
  }

  /** From the newsletters to the permission screen. */
  async function finish(browser: Browser, page: Page) {
    const emoji = await browser.submit(page, "/newsletters");
    const welcome = await browser.submit(emoji, "/emoji", PROFILE);
    assert.match(welcome.html, /Hurray Ana!/);
    const next = /class="go next" href="([^"]+)"/.exec(welcome.html)?.[1];
    assert.ok(next, "no way on to the app");
    return browser.open(next);
  }

  test("makes an account once the email is confirmed, and logs in", async () => {
    const browser = new Browser(issuer);
    const { page, email } = await toCode(browser, "Ana.One@example.org");
    assert.equal(email.to, "ana.one@example.org");
    assert.equal(email.subject, "Confirm your Buwana account");
    const accounts = createAccounts(api);
    assert.equal(await accounts.findByEmail("ana.one@example.org"), undefined);
    assert.equal((await enter(browser, page, "wrong")).status, 401);
    assert.equal(made, 0);

    const newsletters = await enter(browser, page, codeIn(email));
    assert.match(newsletters.html, /Select Earthen Subscriptions/);
    const account = await accounts.logIn("ana.one@example.org", PASSWORD);
    assert.equal(account?.lastName, "Test");
    assert.equal(account?.openId, `buwana_${account?.buwanaId}`);

    const consent = await finish(browser, newsletters);
    assert.match(consent.html, /🐢.*logged in as <strong dir="auto">Ana/);
    const saved = await accounts.findByEmail("ana.one@example.org");
    assert.deepEqual(
      [saved?.emoji, saved?.country, saved?.language],
      ["🐢", "Philippines", "Filipino"],
    );
    // Without a tick, nobody is signed up for anything.
    assert.equal(members.length, 0);
    // Nothing of the sign-up stays behind.
    assert.equal(browser.cookie("sign_up"), undefined);
    assert.equal(browser.cookie("code_page"), undefined);
    const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM sign_ups_tb");
    assert.equal(rows.length, 0);
  });

  test("shows only in an email that someone already has an account", async () => {
    const pages: string[][] = [];
    for (const address of ["maya@example.org", "ana.two@example.org"]) {
      const browser = new Browser(issuer);
      const { page } = await toCode(browser, address);
      const wrong = await enter(browser, page, "wrong");
      pages.push(
        [page, wrong].map(({ status, html }) =>
          `${status} ${html}`
            .replaceAll(address, "")
            .replace(/interaction\/[\w-]+/g, "")
            // The clock may move on by a second between the two.
            .replace(/data-wait="\d+"/, ""),
        ),
      );
    }
    assert.deepEqual(pages[0], pages[1]);
    assert.equal(emails[0]?.subject, "You already have a Buwana account");
  });

  test("logs someone in to the account they already have, and leaves it as it was", async () => {
    const browser = new Browser(issuer);
    const { page, email } = await toCode(browser, "maya@example.org");
    const consent = await enter(browser, page, codeIn(email));
    assert.match(consent.html, /logged in as <strong dir="auto">Maya/);
    assert.equal(made, 0);
    const accounts = createAccounts(api);
    assert.equal(await accounts.logIn("maya@example.org", PASSWORD), undefined);
    assert.ok(await accounts.logIn("maya@example.org", TEST_PASSWORD));
  });

  test("a code for one email can't confirm another", async () => {
    const browser = new Browser(issuer);
    const { page, email } = await toCode(browser, "mine@example.org");
    const back = await browser.open(page.url.pathname.replace(/code$/, "sign-up/details"));
    await browser.submit(back, "/details", answers("victim@example.org"));
    const refused = await enter(browser, page, codeIn(email));
    assert.match(refused.html, /victim@example\.org/);
    assert.match(refused.url.pathname, /sign-up\/email$/);
    assert.equal(made, 0);
  });

  test("explains each mistake, keeps the email, and never sends the password back", async () => {
    const texts = textsIn("en");
    const browser = new Browser(issuer);
    const details = await toDetails(browser);
    const mistakes: [Record<string, string>, string][] = [
      [{ email: "not an email" }, texts.emailFailed],
      [{ email: "a@example.org,b@example.org" }, texts.emailFailed],
      [{ password: "short", confirm: "short" }, 'class="caption error"'],
      [{ confirm: "another password" }, texts.passwordsDiffer],
      [{ human: "brick" }, texts.humanFailed.replaceAll('"', "&#34;")],
      [{ website: "https://spam.example" }, texts.humanFailed.replaceAll('"', "&#34;")],
      [{ terms: "" }, texts.termsFailed],
    ];
    for (const [mistake, message] of mistakes) {
      const page = await browser.submit(details, "/details", answers("ana@example.org", mistake));
      assert.equal(page.status, 400, JSON.stringify(mistake));
      const shown = page.html.replaceAll("&#39;", "'");
      assert.ok(shown.includes(`role="alert"`) || message.startsWith("class"), message);
      assert.ok(shown.includes(message), message);
      assert.ok(!page.html.includes(PASSWORD));
      assert.ok(page.html.includes(`value="${mistake.email ?? "ana@example.org"}"`));
    }
    const nameless = await browser.open(details.url.pathname.replace("/details", ""), {
      name: "<b>",
    });
    assert.equal(nameless.status, 400);
    assert.ok(!nameless.html.includes("<b>"));
  });

  test("steps can't be skipped", async () => {
    const browser = new Browser(issuer);
    const login = await browser.open(authUrl(issuer));
    for (const step of ["/details", "/email"]) {
      const page = await browser.open(`${login.url.pathname}/sign-up${step}`);
      assert.match(page.url.pathname, /\/sign-up$/);
      const posted = await browser.open(`${login.url.pathname}/sign-up${step}`, answers("a@b.org"));
      assert.match(posted.url.pathname, /\/sign-up$/);
    }
    assert.equal(emails.length, 0);
  });

  test("codes for new emails count towards the limits", async () => {
    const browser = new Browser(issuer);
    let { page } = await toCode(browser, "many@example.org");
    for (let i = 0; i < 4; i++) page = await browser.submit(page, "/sign-up/email");
    assert.equal(page.status, 200);
    const refused = await browser.submit(page, "/sign-up/email");
    assert.equal(refused.status, 429);
    await waitForEmail(emails, 5);
    assert.equal(emails.length, 5);
  });

  test("a double-click makes one account, and still logs in", async () => {
    const browser = new Browser(issuer);
    const { page, email } = await toCode(browser, "twice@example.org");
    const [, second] = await Promise.all([
      browser.submitAndIgnore(page, "/check-code", { code: codeIn(email) }),
      enter(browser, page, codeIn(email)),
    ]);
    assert.match(second.html, /Select Earthen Subscriptions/);
    assert.equal(made, 1);
  });

  for (const kind of ["refused", "reply lost"] as const) {
    test(`can be sent again if the account wasn't confirmed: ${kind}`, async () => {
      const address = `${kind.replace(" ", "-")}@example.org`;
      const browser = new Browser(issuer);
      const { page, email } = await toCode(browser, address);
      trouble = kind;
      const failed = await enter(browser, page, codeIn(email));
      assert.equal(failed.status, 503);
      assert.match(failed.html, /enter your code again/);
      trouble = "none";
      const newsletters = await enter(browser, failed, codeIn(email));
      assert.match(newsletters.html, /Select Earthen Subscriptions/);
      assert.ok(await createAccounts(api).logIn(address, PASSWORD));
    });
  }

  test("saves only the newsletters that are ticked, and keeps ones that weren't offered", async () => {
    const browser = new Browser(issuer);
    const page = await toNewsletters(browser, "news@example.org");
    assert.doesNotMatch(page.html, / checked/);
    await browser.submit(page, "/newsletters", { newsletters: "made-up-2" });
    const [member] = members;
    assert.equal(member?.email, "news@example.org");
    assert.equal(member?.name, "Ana");
    assert.deepEqual(member?.newsletters, [{ id: "made-up-2" }]);

    member?.newsletters.push({ id: "retired" });
    const again = await browser.open(page.url);
    assert.equal(again.html.match(/ checked/g)?.length, 1);
    await browser.submit(again, "/newsletters", { newsletters: "made-up-1" });
    assert.deepEqual(member?.newsletters, [{ id: "retired" }, { id: "made-up-1" }]);
    assert.equal(members.length, 1);
  });

  test("goes on without newsletters when they can't be reached", async () => {
    const browser = new Browser(issuer);
    const page = await toNewsletters(browser, "offline@example.org");
    newslettersWork = false;
    const failed = await browser.submit(page, "/newsletters", { newsletters: "made-up-1" });
    assert.equal(failed.status, 503);
    assert.match(failed.html, /couldn&#39;t save your newsletters/);
    const skipped = await browser.open(page.url);
    assert.match(skipped.html, /Now the fun part!/);
  });

  test("only takes an emoji, country and language from the lists", async () => {
    const browser = new Browser(issuer);
    const page = await browser.submit(
      await toNewsletters(browser, "pick@example.org"),
      "/newsletters",
    );
    for (const wrong of [{ emoji: "<b>" }, { country: "XX" }, { language: "" }]) {
      const refused = await browser.submit(page, "/emoji", { ...PROFILE, ...wrong });
      assert.equal(refused.status, 400);
      assert.match(refused.html, /Please choose an emoji, a country and a language/);
    }
    trouble = "refused";
    const failed = await browser.submit(page, "/emoji", PROFILE);
    assert.equal(failed.status, 503);
    assert.match(failed.html, /value="🐢" required checked/);
    trouble = "none";
    const [, second] = await Promise.all([
      browser.submitAndIgnore(failed, "/emoji", PROFILE),
      browser.submit(failed, "/emoji", PROFILE),
    ]);
    assert.match(second.html, /Hurray Ana!/);
  });

  test("the last steps need a confirmed email, and the first ones end with it", async () => {
    const stranger = new Browser(issuer);
    const { page } = await toCode(stranger, "hasty@example.org");
    const start = page.url.pathname.replace(/code$/, "sign-up");
    for (const step of ["/newsletters", "/emoji"]) {
      assert.match((await stranger.open(start + step)).url.pathname, /\/sign-up$/);
      assert.match((await stranger.open(start + step, PROFILE)).url.pathname, /\/sign-up$/);
    }
    const early = await stranger.open(`${start}/welcome`);
    assert.match(early.html, /Welcome back!/);

    const browser = new Browser(issuer);
    const done = await toNewsletters(browser, "settled@example.org");
    const own = done.url.pathname.replace(/\/newsletters$/, "");
    for (const step of ["", "/details", "/email"]) {
      const form = { name: "Eve", ...answers("other@example.org") };
      assert.match((await browser.open(own + step, form)).url.pathname, /\/newsletters$/);
    }
    assert.equal(made, 1);
    const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM sign_ups_tb");
    assert.equal(rows.length, 2);
  });

  test("the database alone shows nothing about an unfinished sign-up", async () => {
    const browser = new Browser(issuer);
    await toCode(browser, "secret@example.org");
    const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM sign_ups_tb");
    assert.equal(rows.length, 1);
    const saved = `${rows[0]?.answers.toString("latin1")} ${rows[0]?.id_hash}`;
    for (const part of ["Ana", "secret", PASSWORD, browser.cookie("sign_up")?.value ?? "?"]) {
      assert.ok(!saved.includes(part), part);
    }
  });

  test("answers belong to one login and one key, and end after an hour", async () => {
    const signUps = createSignUps(db);
    const key = await signUps.save("one", undefined, { name: "Ana" });
    assert.deepEqual(await signUps.read("one", key), { name: "Ana" });
    assert.equal(await signUps.read("two", key), undefined);
    assert.equal(await signUps.read("one", "A".repeat(43)), undefined);
    assert.equal(await signUps.read("one", "not a key"), undefined);
    await db.query("UPDATE sign_ups_tb SET expires_at = UNIX_TIMESTAMP() - 1");
    assert.equal(await signUps.read("one", key), undefined);
  });

  test("every page and email can be shown in every language", async () => {
    for (const { code: lang } of LANGUAGES) {
      const texts = textsIn(lang);
      const browser = new Browser(issuer);
      emails.length = 0;
      await db.query("DELETE FROM email_codes_tb");
      const details = await toDetails(browser, "Ana", { lang });
      const wrong = await browser.submit(details, "/details", {});
      const confirm = await browser.submit(wrong, "/details", answers(`${lang}@example.org`));
      const code = await browser.submit(confirm, "/sign-up/email");
      const email = await waitForEmail(emails, 1);
      assert.equal(email.subject, texts.signUpEmailSubject);
      const newsletters = await enter(browser, code, codeIn(email));
      const emoji = await browser.submit(newsletters, "/newsletters");
      const missing = await browser.submit(emoji, "/emoji");
      const welcome = await browser.submit(missing, "/emoji", PROFILE);
      assert.ok(welcome.html.includes(texts.accountCreated));
      const pages = [details, wrong, confirm, code, newsletters, emoji, missing, welcome];
      for (const { html } of pages) {
        assert.match(html, new RegExp(`<html lang="${lang}"`));
        assert.doesNotMatch(html, /\{\w+\}|undefined|\[object/);
      }
      assert.ok(isEcobrick(texts.ecobrick), lang);
      assert.ok(texts.agreeToTerms.includes("{terms}"));
    }
  });
});

test("reads names and emails", () => {
  assert.equal(readName("  Mary   O'Brien "), "Mary O’Brien");
  assert.equal(readName("李 小龙"), "李 小龙");
  for (const bad of ["", " ", "123", "<b>Ana", 'A"na', "a".repeat(101)]) {
    assert.equal(readName(bad), undefined, bad);
  }
  assert.deepEqual(splitName("Ana de la Cruz"), { firstName: "Ana", lastName: "de la Cruz" });
  assert.deepEqual(splitName("Ana"), { firstName: "Ana", lastName: "" });
  assert.equal(readEmail(" Ana+x@Example.ORG "), "ana+x@example.org");
  for (const bad of ["ana", "ana@home", "a b@c.org", "a@b.org,c@d.org", "á@b.org", "a@b.org\nx"]) {
    assert.equal(readEmail(bad), undefined, bad);
  }
});

test("lists every country and language by name, and fits 1.0's column for the emoji", () => {
  for (const { code } of LANGUAGES) {
    const countries = listCountries(code);
    assert.equal(countries.length, 249);
    assert.ok(
      countries.every(({ code, name }) => name && name !== code),
      code,
    );
    assert.ok(listLanguages().some((one) => one.code === code));
  }
  assert.ok(listLanguages().every(({ code, name }) => name !== code));
  const all = Object.values(EARTHLINGS).flat();
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.every((emoji) => [...emoji].length <= 4));
});

test("made-up people never reach the real newsletters", () => {
  const env = { ACCOUNTS_API_URL: "http://localhost:3301/api" };
  assert.equal(readNewslettersApi(env), undefined);
  const real = { ...env, NEWSLETTERS_API_URL: "https://earthen.io/ghost/api/admin" };
  assert.throws(() => readNewslettersApi(real), /Made-up people/);
});
