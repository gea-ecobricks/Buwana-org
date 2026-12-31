import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type TestContext, test } from "node:test";
import { TEST_PASSWORD } from "../dev/accounts-api.ts";
import { createAccounts, subjectOf } from "../src/accounts.ts";
import { readAccountsApi } from "../src/config.ts";
import { accountsApi, Browser, CALLBACK, startServer } from "./helpers.ts";

const MAYA = "7d9f3c1e-made-up-open-id";

/** An accounts API that always gives the same reply. */
async function brokenApi(t: TestContext, status: number, body: string, headers = {}) {
  const server = createServer((_req, res) => res.writeHead(status, headers).end(body));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  return { url, key: "unused" };
}

test("the permanent ID follows 1.0's rule", () => {
  assert.equal(subjectOf({ buwanaId: 5, openId: "abc" }), "abc");
  assert.equal(subjectOf({ buwanaId: 5, openId: null }), "buwana_5");
});

test("finds a person only by their exact permanent ID", async (t) => {
  const accounts = createAccounts(await accountsApi(t));
  assert.equal((await accounts.findBySubject(MAYA))?.buwanaId, 101);
  assert.equal((await accounts.findBySubject("buwana_102"))?.buwanaId, 102);
  // Maya has an open_id, so this is not her ID.
  assert.equal(await accounts.findBySubject("buwana_101"), undefined);
  assert.equal(await accounts.findBySubject(MAYA.toUpperCase()), undefined);
});

test("logs a person in only with their password", async (t) => {
  const accounts = createAccounts(await accountsApi(t));
  assert.equal((await accounts.logIn("maya@example.org", TEST_PASSWORD))?.buwanaId, 101);
  assert.equal(await accounts.logIn("maya@example.org", "wrong"), undefined);
  assert.equal(await accounts.logIn("nobody@example.org", TEST_PASSWORD), undefined);
});

test("a wrong key is an error, not an unknown person", async (t) => {
  const accounts = createAccounts({ ...(await accountsApi(t)), key: "wrong" });
  await assert.rejects(accounts.findBySubject(MAYA), /status 401/);
});

test("doesn't trust a reply about a different person", async (t) => {
  const reply = JSON.stringify({ account: { buwanaId: 7, openId: null } });
  const accounts = createAccounts(await brokenApi(t, 200, reply));
  assert.equal(await accounts.findBySubject("buwana_8"), undefined);
});

test("refuses broken replies, without quoting them", async (t) => {
  const elsewhere = { location: "http://127.0.0.1:1/" };
  for (const [status, body, headers] of [
    [200, "Connection failed for maya@example.org"],
    [200, '{"account":{"email":"maya@example.org"}}'],
    [200, "{}"],
    [500, "maya@example.org"],
    [307, "", elsewhere],
  ] as const) {
    const accounts = createAccounts(await brokenApi(t, status, body, headers));
    await assert.rejects(accounts.logIn("maya@example.org", TEST_PASSWORD), (error: Error) => {
      assert.match(error.message, /1\.0's accounts/);
      assert.doesNotMatch(String(error.stack), /maya|made-up/);
      return true;
    });
  }
});

test("shows a clear page when 1.0 can't be reached", async (t) => {
  const { issuer } = await startServer(t, "accounts", {
    api: { url: "http://127.0.0.1:1/", key: "unused" },
  });
  assert.match(await (await fetch(issuer)).text(), /an open-source login system/);

  const browser = new Browser(issuer);
  const login = new URL("/auth", issuer);
  login.search = new URLSearchParams({
    client_id: "server-app",
    redirect_uri: CALLBACK,
    response_type: "code",
    scope: "openid",
  }).toString();
  const page = await browser.submit(await browser.open(login), "/login", {
    email: "maya@example.org",
    password: TEST_PASSWORD,
  });
  assert.equal(page.status, 500);
  assert.match(page.html, /can&#39;t log you in right now/);
});

test("only calls a remote accounts API over https", () => {
  assert.throws(
    () => readAccountsApi({ ACCOUNTS_API_URL: "http://buwana.ecobricks.org/api" }),
    /must use https/,
  );
});
