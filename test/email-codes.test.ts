import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { after, before, beforeEach, describe, type TestContext, test } from "node:test";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { TEST_PASSWORD } from "../dev/accounts-api.ts";
import type { Email } from "../dev/email-api.ts";
import { createAccounts } from "../src/accounts.ts";
import { readTestCode } from "../src/config.ts";
import { createMailer } from "../src/email.ts";
import {
  accountsApi,
  Browser,
  CALLBACK,
  COOKIE_KEY,
  codeIn,
  startServer,
  waitForEmail,
} from "./helpers.ts";

const MAYA = "maya@example.org";
const BUDI = "budi@example.org";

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

const wrongCode = (code: string) => (code === "000000" ? "000001" : "000000");

describe("email codes", () => {
  let issuer: string;
  let db: Pool;
  let emails: Email[];
  let restart: (cookieKeys: string[]) => void;
  const cleanups: (() => unknown)[] = [];
  before(async () => {
    const t = { after: (fn: unknown) => cleanups.push(fn as () => unknown) };
    ({ issuer, db, emails, restart } = await startServer(t as never, "codes"));
  });
  after(async () => {
    for (const cleanup of cleanups) await cleanup();
  });
  beforeEach(async () => {
    emails.length = 0;
    await db.query("DELETE FROM email_codes_tb");
    // Login times count in whole seconds, so one test's reset could refuse the next one's login.
    await db.query("DELETE FROM login_resets_tb");
  });

  async function ask(action: "/code" | "/reset", email: string, browser = new Browser(issuer)) {
    const login = await browser.open(authUrl(issuer));
    // The login page sends both kinds of login to one address. Its switch says which it is.
    const page =
      action === "/code"
        ? await browser.submit(login, "/login", { email, way: "code" })
        : await browser.submit(login, action, { email });
    return { browser, page };
  }

  async function askAndRead(action: "/code" | "/reset", email: string, browser?: Browser) {
    const asked = await ask(action, email, browser);
    return { ...asked, code: codeIn(await waitForEmail(emails, 1)) };
  }

  const enter = (browser: Browser, page: Page, code: string) =>
    browser.submit(page, "/check-code", { code });

  test("logs a person in with a 6-digit code", async () => {
    const { browser, page, code } = await askAndRead("/code", " Maya@Example.org ");
    assert.equal(emails[0]?.to, MAYA);
    const consent = await enter(browser, page, ` ${code.slice(0, 2)} ${code.slice(2)}`);
    assert.match(consent.html, /logged in as <strong dir="auto">Maya/);
  });

  test("counts down from when the code was sent, even after a reload or a wrong code", async () => {
    const { browser, page, code } = await askAndRead("/code", MAYA);
    const waitOn = ({ html }: Page) => Number(/data-wait="(\d+)"/.exec(html)?.[1]);
    const first = waitOn(page);
    assert.ok(first > 50 && first <= 60, String(first));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.ok(waitOn(await browser.open(page.url)) < first);
    assert.ok(waitOn(await enter(browser, page, wrongCode(code))) < first);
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
    // The two codes match once in 1,000,000 runs.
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
          page.html
            .replaceAll(email, "")
            .replace(/interaction\/[\w-]+/g, "")
            // The clock may move on by a second between the two.
            .replace(/data-wait="\d+"/, ""),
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
    const from = (address: string) => ask("/code", MAYA, new Browser(issuer, address));
    // One stranger can use up only half of them.
    for (const address of ["192.0.2.1", "192.0.2.2"]) {
      for (let i = 0; i < 5; i++) assert.equal((await from(address)).page.status, 200);
      assert.equal((await from(address)).page.status, 429);
    }
    assert.equal((await from("192.0.2.3")).page.status, 429);
    await db.query("UPDATE email_codes_tb SET created_at = created_at - 86400");
    assert.equal((await from("192.0.2.3")).page.status, 200);
  });

  test("strangers can't use up the codes of someone who has logged in here before", async () => {
    const mine = new Browser(issuer);
    const { page, code } = await askAndRead("/code", MAYA, mine);
    await enter(mine, page, code);
    assert.equal(mine.cookie("known_browser")?.maxAge, 31536000);
    for (let i = 1; i <= 11; i++) await ask("/code", MAYA, new Browser(issuer, `192.0.2.${i}`));
    assert.equal((await ask("/reset", MAYA)).page.status, 429);

    const again = async () => {
      const login = await mine.open(authUrl(issuer, { prompt: "login" }));
      return { page: await mine.submit(login, "/login", { email: MAYA, way: "code" }) };
    };
    for (let i = 0; i < 5; i++) assert.equal((await again()).page.status, 200);
    assert.equal((await again()).page.status, 429);
    await db.query("UPDATE email_codes_tb SET created_at = created_at - 3601");
    for (let i = 0; i < 5; i++) assert.equal((await again()).page.status, 200);
    await db.query("UPDATE email_codes_tb SET created_at = created_at - 3601");
    assert.equal((await again()).page.status, 429);
  });

  test("reloading the code page doesn't send another code", async () => {
    for (const action of ["/code", "/reset"] as const) {
      emails.length = 0;
      const { browser, page, code } = await askAndRead(action, MAYA);
      assert.doesNotMatch(page.url.href, /maya/);
      const reloaded = await browser.open(page.url);
      assert.equal(reloaded.html, page.html);
      assert.match(reloaded.html, /maya@example\.org/);
      const [rows] = await db.query<RowDataPacket[]>("SELECT 1 FROM email_codes_tb");
      assert.equal(rows.length, action === "/code" ? 1 : 2);
      assert.equal((await enter(browser, reloaded, code)).status, 200);
    }
  });

  test("the email leaves the browser once the login is over", async () => {
    for (const [action, last] of [
      ["/code", "log in"],
      ["/code", "exit"],
      ["/reset", "log in"],
    ] as const) {
      emails.length = 0;
      const { browser, page, code } = await askAndRead(action, MAYA);
      assert.match(browser.cookie("code_page")?.value ?? "", /maya/);
      assert.equal(browser.cookie("code_page")?.maxAge, 600);
      if (last === "exit") {
        const login = await browser.open(page.url.pathname.replace(/\/code$/, ""));
        await browser.submit(login, "/exit");
      } else {
        const next = await enter(browser, page, code);
        if (action === "/reset") {
          await browser.submit(next, "/new-password", { password: TEST_PASSWORD });
        }
      }
      assert.equal(browser.cookie("code_page"), undefined);
    }
  });

  test("the code page leads to the login page if no code was asked for", async () => {
    const browser = new Browser(issuer);
    const login = await browser.open(authUrl(issuer));
    const page = await browser.open(`${login.url.pathname}/code`);
    assert.match(page.html, /Log in to Server App/);
  });

  test("a login code sent twice still logs in", async () => {
    const { browser, page, code } = await askAndRead("/code", MAYA);
    await browser.submitAndIgnore(page, "/check-code", { code });
    assert.match((await enter(browser, page, code)).html, /logged in as <strong dir="auto">Maya/);
    // That login is over, so its code is too.
    assert.equal((await enter(browser, page, code)).status, 400);
  });

  test("a reset code sent again shows the same page, for no longer than before", async () => {
    const { browser, page, code } = await askAndRead("/reset", MAYA);
    for (let i = 0; i < 4; i++) await enter(browser, page, wrongCode(code));
    assert.match((await enter(browser, page, code)).html, /Choose a new password/);
    await db.query("UPDATE email_codes_tb SET expires_at = expires_at - 60");
    const [before] = await db.query<RowDataPacket[]>("SELECT expires_at FROM email_codes_tb");
    assert.match((await enter(browser, page, code)).html, /Choose a new password/);
    assert.equal((await enter(browser, page, wrongCode(code))).status, 401);
    const [after] = await db.query<RowDataPacket[]>("SELECT expires_at FROM email_codes_tb");
    assert.deepEqual(after, before);
    await db.query("UPDATE email_codes_tb SET ended_at = UNIX_TIMESTAMP()");
    assert.equal((await enter(browser, page, code)).status, 401);
  });

  test("codes and their limits outlast a change of cookie keys", async () => {
    const { browser, page, code } = await askAndRead("/code", MAYA);
    for (let i = 0; i < 4; i++) await ask("/code", MAYA);
    try {
      restart(["another-key-".repeat(4), COOKIE_KEY]);
      assert.match((await enter(browser, page, code)).html, /logged in as <strong dir="auto">Maya/);
      assert.equal((await ask("/code", MAYA)).page.status, 429);
    } finally {
      restart([COOKIE_KEY]);
    }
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
    assert.match(done.html, /logged in as <strong dir="auto">Budi/);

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

describe("resets that meet other requests or faults", () => {
  /** Passes questions on to the accounts API. `meddle` runs once the API has answered. */
  async function startWithMeddler(
    t: TestContext,
    label: string,
    meddle: (action: string) => Promise<"lose the reply" | undefined>,
  ) {
    const real = await accountsApi(t);
    const proxy = createServer(async (req, res) => {
      const body = await text(req);
      const reply = await fetch(real.url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-buwana-key": real.key },
        body,
      });
      const answer = await reply.text();
      if ((await meddle(JSON.parse(body).action)) === "lose the reply") res.destroy();
      else res.writeHead(reply.status).end(answer);
    });
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    t.after(() => {
      proxy.closeAllConnections();
      proxy.close();
    });
    const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}/`;
    return startServer(t, label, { api: { url, key: real.key }, testCode: "DAPAY" });
  }

  const nothing = async () => undefined;

  // The password stays the same, because 1.0's real test accounts keep a change.
  async function chooseNew(browser: Browser, start: URL) {
    const page = await browser.submit(await browser.open(start), "/reset", { email: MAYA });
    return browser.submit(page, "/check-code", { code: "DAPAY" });
  }

  async function reset(browser: Browser, start: URL) {
    const choose = await chooseNew(browser, start);
    return browser.submit(choose, "/new-password", { password: TEST_PASSWORD });
  }

  /** Sends the form again while 1.0 is still answering the first, whose reply may get lost. */
  async function sendTwice(t: TestContext, label: string, lost: number) {
    let calls = 0;
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { issuer } = await startWithMeddler(t, label, async (action) => {
      if (action !== "set_password") return undefined;
      const call = ++calls;
      if (call === 1) await released;
      return call === lost ? "lose the reply" : undefined;
    });
    const browser = new Browser(issuer);
    const choose = await chooseNew(browser, authUrl(issuer));
    const form = { password: TEST_PASSWORD };
    const ignored = browser.submitAndIgnore(choose, "/new-password", form);
    while (calls === 0) await new Promise((resolve) => setTimeout(resolve, 5));
    const second = browser.submit(choose, "/new-password", form);
    // Long enough for the second to reach 1.0 if nothing held it back.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const callsMeanwhile = calls;
    release();
    await ignored;
    return { done: await second, calls, callsMeanwhile };
  }

  test("a new password sent twice at the same time is saved once, and logs in", async (t) => {
    // A second change could fail, and so end the login that the first one accepted.
    const { done, calls } = await sendTwice(t, "twoatonce", 2);
    assert.match(done.html, /logged in as <strong dir="auto">Maya/);
    assert.equal(calls, 1);
  });

  test("a new password sent twice still logs in if the first one fails", async (t) => {
    const { done, calls, callsMeanwhile } = await sendTwice(t, "firstfails", 1);
    assert.match(done.html, /logged in as <strong dir="auto">Maya/);
    assert.equal(callsMeanwhile, 1);
    assert.equal(calls, 2);
  });

  test("the same password sent again goes on, but another one isn't dropped silently", async (t) => {
    let calls = 0;
    const { issuer } = await startWithMeddler(t, "twiceinarow", async (action) => {
      if (action === "set_password") calls++;
      return undefined;
    });
    const browser = new Browser(issuer);
    const choose = await chooseNew(browser, authUrl(issuer));
    await browser.submitAndIgnore(choose, "/new-password", { password: TEST_PASSWORD });
    for (const password of ["not this one", "short"]) {
      const other = await browser.submit(choose, "/new-password", { password });
      assert.equal(other.status, 409);
      assert.match(other.html, /password was already changed/);
      const address = /action="([^"]+)"/.exec(other.html)?.[1] ?? "";
      assert.match((await browser.open(address)).html, /Log in to Server App/);
    }
    const done = await browser.submit(choose, "/new-password", { password: TEST_PASSWORD });
    assert.match(done.html, /logged in as <strong dir="auto">Maya/);
    assert.equal(calls, 1);
  });

  test("ends other resets even if this login runs out meanwhile", async (t) => {
    let endLogin = async () => {};
    const { issuer, db } = await startWithMeddler(t, "ranout", async (action) => {
      if (action === "set_password") await endLogin();
      return undefined;
    });
    const intruder = new Browser(issuer);
    const theirs = await chooseNew(intruder, authUrl(issuer));
    const browser = new Browser(issuer);
    const choose = await chooseNew(browser, authUrl(issuer));
    const uid = /interaction\/([\w-]+)\/new-password/.exec(choose.html)?.[1] ?? "";
    endLogin = async () => {
      const [ended] = await db.query<ResultSetHeader>(
        `UPDATE oidc_records_tb SET expires_at = 1
          WHERE model = 'Interaction' AND id_hash = SHA2(?, 256)`,
        [uid],
      );
      assert.equal(ended.affectedRows, 1);
    };
    const form = { password: TEST_PASSWORD };
    const done = await browser.submit(choose, "/new-password", form);
    assert.equal(done.status, 400);
    assert.match(done.html, /Your new password is saved/);
    assert.equal(browser.cookie("code_page"), undefined);
    endLogin = async () => {};
    assert.equal((await intruder.submit(theirs, "/new-password", form)).status, 400);
  });

  test("ends other resets, but can be sent again, if the login couldn't be saved", async (t) => {
    const { issuer, db } = await startWithMeddler(t, "faultyaccept", nothing);
    const intruder = new Browser(issuer);
    const theirs = await chooseNew(intruder, authUrl(issuer));
    const browser = new Browser(issuer);
    const choose = await chooseNew(browser, authUrl(issuer));
    await db.query(
      `CREATE TRIGGER faulty BEFORE UPDATE ON oidc_records_tb
        FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'made-up fault'`,
    );
    const form = { password: TEST_PASSWORD };
    const failed = await browser.submit(choose, "/new-password", form);
    assert.equal(failed.status, 503);
    await db.query("DROP TRIGGER faulty");
    assert.equal((await intruder.submit(theirs, "/new-password", form)).status, 400);
    const done = await browser.submit(failed, "/new-password", form);
    assert.match(done.html, /logged in as <strong dir="auto">Maya/);
  });

  async function logIn(browser: Browser, issuer: string) {
    const page = await browser.open(authUrl(issuer));
    return browser.submit(page, "/login", { email: MAYA, password: TEST_PASSWORD });
  }

  test("a session saved again by a slow request stays ended", async (t) => {
    const { issuer, db } = await startWithMeddler(t, "slowsession", nothing);
    const intruder = new Browser(issuer);
    await intruder.submit(await logIn(intruder, issuer), "/connect");
    assert.equal((await intruder.open(authUrl(issuer))).html, "");
    await db.query("CREATE TABLE copy_tb AS SELECT * FROM oidc_records_tb");

    assert.match((await reset(new Browser(issuer), authUrl(issuer))).html, /logged in as/);
    const columns = "model, id_hash, payload, grant_id, uid, consumed_at, expires_at";
    const [saved] = await db.query<ResultSetHeader>(
      `INSERT INTO oidc_records_tb (${columns}) SELECT ${columns} FROM copy_tb
        WHERE model IN ('Session', 'Grant')`,
    );
    assert.ok(saved.affectedRows >= 2);
    assert.match((await intruder.open(authUrl(issuer))).html, /Log in to Server App/);
  });

  test("an old password checked just before a reset doesn't log in after it", async (t) => {
    let checked = () => {};
    let release = () => {};
    const passwordChecked = new Promise<void>((resolve) => {
      checked = resolve;
    });
    const resetDone = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { issuer } = await startWithMeddler(t, "slowlogin", async (action) => {
      if (action === "log_in") {
        checked();
        await resetDone;
      }
      return undefined;
    });
    const intruder = new Browser(issuer);
    const login = logIn(intruder, issuer);
    await passwordChecked;
    await reset(new Browser(issuer), authUrl(issuer));
    // Login times count in whole seconds, and the login must not be saved by a coincidence.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    release();
    assert.doesNotMatch((await login).html, /logged in as/);
    assert.match((await intruder.open(authUrl(issuer))).html, /Log in to Server App/);
  });

  test("works in a browser that is logged in, when the app asks for a fresh login", async (t) => {
    const { issuer } = await startWithMeddler(t, "freshlogin", nothing);
    const browser = new Browser(issuer);
    await browser.submit(await logIn(browser, issuer), "/connect");
    const done = await reset(browser, authUrl(issuer, { prompt: "login" }));
    assert.match(done.html, /logged in as <strong dir="auto">Maya/);
    const { url } = await browser.submit(done, "/connect");
    assert.ok(url.searchParams.get("code"));
  });

  test("can be sent again when the logins couldn't be ended", async (t) => {
    const { issuer, db } = await startWithMeddler(t, "faultyend", nothing);
    const intruder = new Browser(issuer);
    await intruder.submit(await logIn(intruder, issuer), "/connect");

    await db.query("RENAME TABLE login_resets_tb TO away_tb");
    await db.query(
      "CREATE TABLE login_resets_tb (subject VARCHAR(255), reset_at BIGINT, CHECK (reset_at < 0))",
    );
    const browser = new Browser(issuer);
    const failed = await reset(browser, authUrl(issuer));
    assert.equal(failed.status, 503);
    assert.match(failed.html, /enter your new password again/);

    await db.query("DROP TABLE login_resets_tb");
    await db.query("RENAME TABLE away_tb TO login_resets_tb");
    const done = await browser.submit(failed, "/new-password", { password: TEST_PASSWORD });
    assert.match(done.html, /logged in as <strong dir="auto">Maya/);
    assert.match((await intruder.open(authUrl(issuer))).html, /Log in to Server App/);
  });

  test("ends the logins even if 1.0's reply is lost", async (t) => {
    let lose = true;
    const { issuer } = await startWithMeddler(t, "lostreply", async (action) =>
      action === "set_password" && lose ? "lose the reply" : undefined,
    );
    const intruder = new Browser(issuer);
    await intruder.submit(await logIn(intruder, issuer), "/connect");
    const browser = new Browser(issuer);
    const failed = await reset(browser, authUrl(issuer));
    assert.equal(failed.status, 503);
    assert.match((await intruder.open(authUrl(issuer))).html, /Log in to Server App/);

    lose = false;
    const done = await browser.submit(failed, "/new-password", { password: TEST_PASSWORD });
    assert.match(done.html, /logged in as <strong dir="auto">Maya/);
  });
});

test("the test code works in place of an emailed one, but not for an unknown email", async (t) => {
  const { issuer } = await startServer(t, "testcode", { testCode: "DAPAY" });
  for (const [email, status] of [
    [MAYA, 200],
    ["nobody@example.org", 401],
  ] as const) {
    const browser = new Browser(issuer);
    const page = await browser.submit(await browser.open(authUrl(issuer)), "/login", {
      email,
      way: "code",
    });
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
  await assert.rejects(
    mailer.sendCode(MAYA, "login", "12345", "Test App", "en"),
    (error: Error) => {
      assert.match(error.message, /Can't reach the email service/);
      assert.doesNotMatch(String(error.stack), /maya|12345/);
      return true;
    },
  );
});

test("finds by email and sets passwords only for the exact person", async (t) => {
  const accounts = createAccounts(await accountsApi(t));
  assert.equal((await accounts.findByEmail("MAYA@example.org"))?.buwanaId, 101);
  assert.equal(await accounts.findByEmail("máya@example.org"), undefined);
  assert.equal(await accounts.findByEmail("nobody@example.org"), undefined);
  assert.equal(await accounts.setPassword("buwana_101", "a new password"), undefined);
  assert.ok(await accounts.logIn(MAYA, TEST_PASSWORD));
});
