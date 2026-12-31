import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { after, before, beforeEach, describe, test } from "node:test";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { TEST_PASSWORD } from "../dev/accounts-api.ts";
import type { Email } from "../dev/email-api.ts";
import { type AccountsApi, createAccounts } from "../src/accounts.ts";
import { LANGUAGES, textsIn } from "../src/language.ts";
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
  /** What happens to the next requests to make an account. */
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
    ({ issuer, db, emails } = await startServer(t, "sign_up", { api: { url, key: api.key } }));
  });
  after(async () => {
    for (const cleanup of cleanups) await cleanup();
  });
  beforeEach(async () => {
    emails.length = 0;
    trouble = "none";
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

  test("makes an account once the email is confirmed, and logs in", async () => {
    const browser = new Browser(issuer);
    const { page, email } = await toCode(browser, "Ana.One@example.org");
    assert.equal(email.to, "ana.one@example.org");
    assert.equal(email.subject, "Confirm your Buwana account");
    const accounts = createAccounts(api);
    assert.equal(await accounts.findByEmail("ana.one@example.org"), undefined);
    assert.equal((await enter(browser, page, "wrong")).status, 401);
    assert.equal(made, 0);

    const consent = await enter(browser, page, codeIn(email));
    assert.match(consent.html, /logged in as <strong dir="auto">Ana/);
    const account = await accounts.logIn("ana.one@example.org", PASSWORD);
    assert.equal(account?.lastName, "Test");
    assert.equal(account?.openId, `buwana_${account?.buwanaId}`);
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
          `${status} ${html}`.replaceAll(address, "").replace(/interaction\/[\w-]+/g, ""),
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
    assert.match(second.html, /logged in as <strong dir="auto">Ana/);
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
      const consent = await enter(browser, failed, codeIn(email));
      assert.match(consent.html, /logged in as <strong dir="auto">Ana/);
      assert.ok(await createAccounts(api).logIn(address, PASSWORD));
    });
  }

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
      codeIn(email);
      for (const { html } of [details, wrong, confirm, code]) {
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
