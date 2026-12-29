import assert from "node:assert/strict";
import { test } from "node:test";
import { TEST_PASSWORD } from "../dev/databases.ts";
import { createAccounts, subjectOf } from "../src/accounts.ts";
import { startServer } from "./helpers.ts";

test("the permanent ID follows 1.0's rule", () => {
  assert.equal(subjectOf({ buwanaId: 5, openId: "abc" }), "abc");
  assert.equal(subjectOf({ buwanaId: 5, openId: null }), "buwana_5");
});

test("accounts", async (t) => {
  const { accounts: db, issuer } = await startServer(t, "accounts");
  const accounts = createAccounts(db);

  await t.test("the home page says hello", async () => {
    const response = await fetch(issuer);
    assert.equal(await response.text(), "Hello from Buwana 2.0");
  });

  await t.test("finds a person only by their exact permanent ID", async () => {
    assert.equal((await accounts.findBySubject("7d9f3c1e-made-up-open-id"))?.buwanaId, 101);
    assert.equal((await accounts.findBySubject("buwana_102"))?.buwanaId, 102);
    // Maya has an open_id, so this is not her ID.
    assert.equal(await accounts.findBySubject("buwana_101"), undefined);
    assert.equal(await accounts.findBySubject("7D9F3C1E-MADE-UP-OPEN-ID"), undefined);
  });

  await t.test("refuses an email that belongs to two accounts, as 1.0 does", async () => {
    await db.query("INSERT INTO credentials_tb SET buwana_id = 101, credential_key = 'shared'");
    await db.query("INSERT INTO credentials_tb SET buwana_id = 102, credential_key = 'shared'");
    assert.equal(await accounts.logIn("shared", TEST_PASSWORD), undefined);
  });

  await t.test("stops after 5 wrong tries, even at the same time", async () => {
    const email = "budi@example.org";
    await Promise.all(Array.from({ length: 5 }, () => accounts.logIn(email, "wrong")));
    assert.equal(await accounts.logIn(email, TEST_PASSWORD), undefined);

    await db.query(
      "UPDATE credentials_tb SET failed_last_tm = NOW() - INTERVAL 11 MINUTE WHERE credential_key = ?",
      [email],
    );
    assert.equal((await accounts.logIn(email, TEST_PASSWORD))?.buwanaId, 102);
  });
});
