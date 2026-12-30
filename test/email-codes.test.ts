import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { TEST_PASSWORD } from "../dev/accounts-api.ts";
import type { Email } from "../dev/email-api.ts";
import { createAccounts } from "../src/accounts.ts";
import { readTestCode } from "../src/config.ts";
import { createMailer } from "../src/email.ts";
import { accountsApi, Browser, CALLBACK, startServer } from "./helpers.ts";

const MAYA = "maya@example.org";
const BUDI = "budi@example.org";

type Page = Awaited<ReturnType<Browser["open"]>>;

function authUrl(issuer: string): URL {
  const url = new URL("/auth", issuer);
  url.search = new URLSearchParams({
    client_id: "server-app",
    redirect_uri: CALLBACK,
    response_type: "code",
    scope: "openid buwana:basic",
  }).toString();
  return url;
}

async function waitForEmail(emails: Email[], count: number): Promise<Email> {
  for (let i = 0; i < 100 && emails.length < count; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const email = emails[count - 1];
  assert.ok(email, "no email arrived");
  return email;
}

function codeIn(email: Email): string {
  const code = /^\d{5}$/m.exec(email.text)?.[0];
  assert.ok(code, "no 5-digit code in the email");
  return code;
}

const wrongCode = (code: string) => (code === "00000" ? "00001" : "00000");

describe("email codes", () => {
  let issuer: string;
  let db: Pool;
  let emails: Email[];
  const cleanups: (() => unknown)[] = [];
  before(async () => {
    const t = { after: (fn: unknown) => cleanups.push(fn as () => unknown) };
    ({ issuer, db, emails } = await startServer(t as never, "codes"));
  });
  after(async () => {
    for (const cleanup of cleanups) await cleanup();
  });
  beforeEach(async () => {
    emails.length = 0;
    await db.query("DELETE FROM email_codes_tb");
  });

  async function ask(action: "/code" | "/reset", email: string, browser = new Browser(issuer)) {
    const page = await browser.submit(await browser.open(authUrl(issuer)), action, { email });
    return { browser, page };
  }

  async function askAndRead(action: "/code" | "/reset", email: string, browser?: Browser) {
    const asked = await ask(action, email, browser);
    return { ...asked, code: codeIn(await waitForEmail(emails, 1)) };
  }

  const enter = (browser: Browser, page: Page, code: string) =>
    browser.submit(page, "/check-code", { code });

  test("logs a person in with a 5-digit code", async () => {
    const { browser, page, code } = await askAndRead("/code", " Maya@Example.org ");
    assert.equal(emails[0]?.to, MAYA);
    const consent = await enter(browser, page, ` ${code.slice(0, 2)} ${code.slice(2)}`);
    assert.match(consent.html, /logged in as <strong>Maya/);
  });

  test("asks for the email first if it was left empty", async () => {
    const { browser, page } = await ask("/code", "");
    assert.match(page.html, /Enter your email/);
    const next = await browser.submit(page, "/code", { email: MAYA });
    assert.match(next.html, /Check your email/);
  });

  test("a code only works in the browser that asked for it", async () => {
    const { code } = await askAndRead("/code", MAYA);
    const other = await ask("/code", MAYA);
    const refused = await enter(other.browser, other.page, code);
    // The two codes match once in 100,000 runs.
    assert.equal(refused.status, 401);
  });

  test("refuses the right code after 5 wrong ones, even at the same time", async () => {
    const { browser, page, code } = await askAndRead("/code", MAYA);
    const guesses = Array.from({ length: 12 }, () => enter(browser, page, wrongCode(code)));
    assert.ok((await Promise.all(guesses)).every(({ status }) => status === 401));
    const [rows] = await db.query<RowDataPacket[]>("SELECT tries FROM email_codes_tb");
    assert.equal(rows[0]?.tries, 5);
    assert.equal((await enter(browser, page, code)).status, 401);
  });

  test("refuses an old code, and one that a newer code replaced", async () => {
    const { browser, page, code } = await askAndRead("/code", MAYA);
    const newer = await browser.submit(page, "/code", { email: MAYA });
    const second = codeIn(await waitForEmail(emails, 2));
    if (second !== code) assert.equal((await enter(browser, newer, code)).status, 401);
    await db.query("UPDATE email_codes_tb SET expires_at = UNIX_TIMESTAMP() - 1");
    assert.equal((await enter(browser, newer, second)).status, 401);
  });

  test("shows nothing about who has an account, even at the limit", async () => {
    const replies: [number, string][][] = [];
    for (const email of [MAYA, "nobody@example.org"]) {
      const browser = new Browser(issuer);
      const seen: [number, string][] = [];
      const record = (page: Page) =>
        seen.push([
          page.status,
          page.html.replaceAll(email, "").replace(/interaction\/[\w-]+/g, ""),
        ]);
      for (let i = 0; i < 6; i++) {
        const { page } = await ask("/code", email, browser);
        record(page);
        if (i === 0) record(await enter(browser, page, "wrong"));
      }
      replies.push(seen);
    }
    assert.deepEqual(replies[0], replies[1]);
    assert.equal(replies[0]?.at(-1)?.[0], 429);
    await waitForEmail(emails, 5);
    assert.equal(emails.length, 5);
    assert.ok(emails.every(({ to }) => to === MAYA));
  });

  test("sends no more than 10 codes in a day", async () => {
    for (let i = 0; i < 10; i++) {
      assert.equal((await ask("/code", MAYA)).page.status, 200);
      await db.query("UPDATE email_codes_tb SET created_at = created_at - 3601");
    }
    assert.equal((await ask("/code", MAYA)).page.status, 429);
  });

  test("keeps no code or email in the database", async () => {
    const { code } = await askAndRead("/code", MAYA);
    const [rows] = await db.query<RowDataPacket[]>(
      "SELECT code_hash, email_hash FROM email_codes_tb",
    );
    assert.match(rows[0]?.code_hash, /^[0-9a-f]{64}$/);
    assert.notEqual(rows[0]?.code_hash, code);
    assert.ok(!JSON.stringify(rows).includes("maya"));
  });

  test("the test code is off unless it is set", async () => {
    const { browser, page } = await askAndRead("/code", MAYA);
    assert.equal((await enter(browser, page, "DAPAY")).status, 401);
  });

  test("a reset changes the password, and logs the person out everywhere else", async () => {
    const logIn = async (password: string) => {
      const browser = new Browser(issuer);
      const page = await browser.open(authUrl(issuer));
      return { browser, page: await browser.submit(page, "/login", { email: BUDI, password }) };
    };
    const elsewhere = await logIn(TEST_PASSWORD);
    await elsewhere.browser.submit(elsewhere.page, "/connect");
    assert.equal((await elsewhere.browser.open(authUrl(issuer))).html, "");

    const { browser, page, code } = await askAndRead("/reset", BUDI);
    const choose = await enter(browser, page, code);
    assert.match(choose.html, /Choose a new password/);
    const short = await browser.submit(choose, "/new-password", { password: "short" });
    assert.equal(short.status, 400);
    const done = await browser.submit(short, "/new-password", { password: "a new password" });
    assert.match(done.html, /logged in as <strong>Budi/);

    try {
      assert.match((await elsewhere.browser.open(authUrl(issuer))).html, /Log in to Server App/);
      assert.equal((await logIn(TEST_PASSWORD)).page.status, 401);
      assert.notEqual((await logIn("a new password")).page.status, 401);
      const again = await browser.submit(choose, "/new-password", { password: "another one" });
      assert.equal(again.status, 400);
    } finally {
      // 1.0's real test accounts keep the change, so put it back.
      const again = await ask("/reset", BUDI);
      const next = codeIn(await waitForEmail(emails, 2));
      const last = await enter(again.browser, again.page, next);
      await again.browser.submit(last, "/new-password", { password: TEST_PASSWORD });
    }
  });

  test("nobody can choose a password without an accepted reset code", async () => {
    for (const action of ["/code", "/reset"] as const) {
      const { browser, page } = await ask(action, MAYA);
      const address = /action="([^"]+)\/check-code"/.exec(page.html)?.[1];
      const refused = await browser.open(`${address}/new-password`, { password: "a new password" });
      assert.equal(refused.status, 400);
      assert.match(refused.html, /This login has ended/);
    }
    const accounts = createAccounts(
      await accountsApi({ after: (fn: unknown) => cleanups.push(fn as () => unknown) } as never),
    );
    assert.ok(await accounts.logIn(MAYA, TEST_PASSWORD));
  });
});

test("the test code works in place of an emailed one, but not for an unknown email", async (t) => {
  const { issuer } = await startServer(t, "testcode", { testCode: "DAPAY" });
  for (const [email, status] of [
    [MAYA, 200],
    ["nobody@example.org", 401],
  ] as const) {
    const browser = new Browser(issuer);
    const page = await browser.submit(await browser.open(authUrl(issuer)), "/code", { email });
    assert.equal((await browser.submit(page, "/check-code", { code: "dapay" })).status, status);
  }
});

test("a server that could reach real accounts won't start with the test code", () => {
  const local = "http://localhost:3301/api";
  const env = { TEST_CODE: "DAPAY", ISSUER: "http://localhost:3300", ACCOUNTS_API_URL: local };
  assert.equal(readTestCode(env), "DAPAY");
  assert.equal(readTestCode({ ...env, TEST_CODE: "" }), undefined);
  const real = "https://buwana.ecobricks.org/api/buwana2_accounts.php";
  assert.throws(() => readTestCode({ ...env, ACCOUNTS_API_URL: real }), /made-up accounts/);
  assert.throws(() => readTestCode({ ...env, ISSUER: "https://buwana.org" }), /made-up accounts/);
});

test("an email that can't be sent is an error that doesn't quote it", async () => {
  const mailer = createMailer({ url: "http://127.0.0.1:1/", key: "unused", from: "x" });
  await assert.rejects(mailer.sendCode(MAYA, "login", "12345", "Test App"), (error: Error) => {
    assert.match(error.message, /Can't reach the email service/);
    assert.doesNotMatch(String(error.stack), /maya|12345/);
    return true;
  });
});

test("finds by email and sets passwords only for the exact person", async (t) => {
  const accounts = createAccounts(await accountsApi(t));
  assert.equal((await accounts.findByEmail("MAYA@example.org"))?.buwanaId, 101);
  assert.equal(await accounts.findByEmail("máya@example.org"), undefined);
  assert.equal(await accounts.findByEmail("nobody@example.org"), undefined);
  assert.equal(await accounts.setPassword("buwana_101", "a new password"), undefined);
  assert.ok(await accounts.logIn(MAYA, TEST_PASSWORD));
});
