import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { TEST_PASSWORD } from "../dev/accounts-api.ts";
import { createTestApp, type ReceivedEmail } from "../dev/test-app.ts";
import { addTestApps, describeTestApps, testAppAddress } from "../dev/test-apps.ts";
import { Browser, startServer } from "./helpers.ts";

test("adds the test apps once, keeps the others, and refuses the live copy", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "buwana-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = join(folder, "apps.json");
  const other = { client_id: "another", client_name: "Another" };
  writeFileSync(file, JSON.stringify([other]));
  for (let i = 0; i < 2; i++) addTestApps(file, "https://test.buwana.org");
  const apps = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(apps.length, 3);
  assert.deepEqual(apps[0], other);
  assert.deepEqual(apps[1].redirect_uris, ["https://test.buwana.org/test-app/callback"]);

  const before = readFileSync(file, "utf8");
  assert.throws(() => addTestApps(file, "https://buwana.org"), /live copy/);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(testAppAddress("http://localhost:3300"), "http://localhost:3303/test-app");
});

test("the test apps log in, share one login, show emails and log out", async (t) => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const address = `${site}/test-app`;
  const { issuer } = await startServer(t, "test_app", { apps: describeTestApps(address) });
  const emails: ReceivedEmail[] = [];
  server.on("request", createTestApp(issuer, emails, address));

  const app = new Browser(site);
  const buwana = new Browser(issuer);
  const start = await app.open("/test-app/login?app=test-app-one&lang=fr&mode=dark");
  const login = await buwana.open(start.url);
  assert.match(login.html, /<html lang="fr" dir="ltr" data-theme="dark">/);
  const person = { email: "maya@example.org", password: TEST_PASSWORD };
  const consent = await buwana.submit(login, "/login", person);
  const home = await app.open((await buwana.submit(consent, "/connect")).url);
  assert.match(home.html, /signed with ES256/);
  assert.match(home.html, /7d9f3c1e-made-up-open-id/);

  // The other app only asks for permission, not for the password.
  const second = await buwana.open((await app.open("/test-app/login?app=test-app-two")).url);
  const refused = await app.open((await buwana.submit(second, "/exit")).url);
  assert.match(refused.html, /You chose not to connect/);
  assert.doesNotMatch((await app.open("/test-app/")).html, /You chose not to connect/);
  const third = await buwana.open((await app.open("/test-app/login?app=test-app-two")).url);
  const both = await app.open((await buwana.submit(third, "/connect")).url);
  assert.match(both.html, /signed with ML-DSA-65/);

  // Someone else sees none of this, but everyone sees the emails.
  emails.push({ to: "maya@example.org", subject: "<b>Hi", text: "12345", at: new Date() });
  const other = await new Browser(site).open("/test-app/");
  assert.doesNotMatch(other.html, /made-up-open-id/);
  assert.match(other.html, /&lt;b&gt;Hi/);
  const lost = await new Browser(site).open("/test-app/callback?code=x&state=y");
  assert.match(lost.html, /No login was started/);

  const logout = await buwana.open((await app.open("/test-app/logout?app=test-app-two")).url);
  const xsrf = /name="xsrf" value="([^"]+)"/.exec(logout.html)?.[1] ?? "";
  const back = await buwana.submit(logout, "/confirm", { xsrf, logout: "yes" });
  assert.equal(back.url.href, `${address}/`);
  assert.doesNotMatch((await app.open(back.url)).html, /made-up-open-id/);
  const again = await buwana.open((await app.open("/test-app/login?app=test-app-one")).url);
  assert.match(again.html, /id="password"/);
});
