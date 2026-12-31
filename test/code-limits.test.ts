import assert from "node:assert/strict";
import { beforeEach, describe, type TestContext, test } from "node:test";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { networkOf } from "../src/address.ts";
import { createEmailCodes, type EmailCodes, LIMITS } from "../src/email-codes.ts";
import { startServer } from "./helpers.ts";

const SECRET = "test-only-codes-".repeat(3);
const MAYA = { email: "maya@example.org", subject: "maya" };
const BUDI = { email: "budi@example.org", subject: "budi" };

describe("limits on emailed codes", () => {
  let db: Pool;
  let codes: EmailCodes;
  let people = 0;

  async function prepare(t: TestContext, label: string) {
    ({ db } = await startServer(t, label));
    codes = createEmailCodes(db, SECRET);
  }
  beforeEach(() => {
    people = 0;
  });

  const stranger = () => ({ email: `p${++people}@example.org`, subject: `p${people}` });

  /** Says "sent", or which limit was reached. */
  async function ask(
    person: { email: string; subject: string | undefined },
    network = "192.0.2.1",
    browser?: string,
  ) {
    const uid = `login-${Math.random()}`;
    const made = await codes.create({ uid, purpose: "login", ...person, network, browser });
    return "limit" in made ? made.limit : "sent";
  }

  /** Fills the table as if this many codes had been asked for a moment ago. */
  async function pretend(count: number, network: string | null, known: boolean) {
    const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM email_codes_tb LIMIT 1");
    const row = rows[0] ?? {};
    const columns = Object.keys(row).filter((column) => column !== "code_id");
    const fake = Array.from({ length: count }, (_, i) => ({
      ...row,
      email_hash: `made-up-${i}`,
      address_hash: network ?? `made-up-${i}`,
      subject: known ? "someone" : null,
    }));
    await db.query(`INSERT INTO email_codes_tb (${columns.join(", ")}) VALUES ?`, [
      fake.map((one) => columns.map((column) => (one as Record<string, unknown>)[column])),
    ]);
  }

  test("one network address, for any emails", async (t) => {
    await prepare(t, "limits_address");
    // Emails without an account count too, or the limit would show who has one.
    const nobody = () => ({ ...stranger(), subject: undefined });
    for (let i = 0; i < LIMITS.address.hour; i++) {
      assert.equal(await ask(i % 2 ? stranger() : nobody()), "sent");
    }
    assert.equal(await ask(stranger()), "address");
    assert.equal(await ask(nobody()), "address");
    assert.equal(await ask(stranger(), "192.0.2.2"), "sent");

    await db.query("UPDATE email_codes_tb SET created_at = created_at - 3601");
    for (let i = 0; i < LIMITS.address.day - LIMITS.address.hour; i++) {
      assert.equal(await ask(stranger()), "sent");
    }
    await db.query("UPDATE email_codes_tb SET created_at = created_at - 3601");
    assert.equal(await ask(stranger()), "address");
  });

  test("everyone together, but not browsers that are recognised", async (t) => {
    await prepare(t, "limits_everyone");
    const mine = codes.recognise(MAYA.subject);
    await ask(stranger());
    // Only codes that were really sent count, so made-up emails can't use up the limit.
    await pretend(LIMITS.everyone.day, null, false);
    assert.equal(await ask(stranger()), "sent");
    await pretend(LIMITS.everyone.hour - 2, null, true);
    assert.equal(await ask(stranger()), "everyone");
    // The answer is the same without an account.
    assert.equal(await ask({ ...stranger(), subject: undefined }), "everyone");
    assert.equal(await ask(MAYA, "192.0.2.1", mine), "sent");

    await db.query("UPDATE email_codes_tb SET created_at = created_at - 3601");
    assert.equal(await ask(stranger()), "sent");
    await pretend(LIMITS.everyone.day - LIMITS.everyone.hour, null, true);
    await db.query("UPDATE email_codes_tb SET created_at = created_at - 3601");
    assert.equal(await ask(stranger()), "everyone");
  });

  test("a browser is recognised only for its own person, for a year, until a reset", async (t) => {
    await prepare(t, "limits_browser");
    const mine = codes.recognise(MAYA.subject);
    for (let i = 0; i < LIMITS.emailAndAddress.day; i++) {
      await ask(MAYA);
      await ask(BUDI);
    }
    const [issued = "", random = "", signature = ""] = mine.split(".");
    const refused = [
      "",
      "a.b",
      "é".repeat(64),
      `${issued}.${random}.${"é".repeat(64)}`,
      `${Number(issued) + 1}.${random}.${signature}`,
      createEmailCodes(db, "another-key-".repeat(4)).recognise(MAYA.subject),
    ];
    for (const token of refused) {
      assert.equal(await ask(MAYA, "192.0.2.1", token), "emailAndAddress", token);
    }
    assert.equal(await ask(BUDI, "192.0.2.1", mine), "emailAndAddress");
    assert.equal(await ask(MAYA, "192.0.2.1", mine), "sent");

    t.mock.timers.enable({ apis: ["Date"], now: Date.now() - 366 * 24 * 60 * 60 * 1000 });
    const old = codes.recognise(MAYA.subject);
    t.mock.timers.reset();
    assert.equal(await ask(MAYA, "192.0.2.1", old), "emailAndAddress");

    const reset = "INSERT INTO login_resets_tb (subject, reset_at) VALUES (?, ?)";
    await db.query(reset, [MAYA.subject, Number(issued) + 1]);
    assert.equal(await ask(MAYA, "192.0.2.1", mine), "emailAndAddress");
  });

  test("requests at the same time can't get past a limit", async (t) => {
    await prepare(t, "limits_parallel");
    const answers = await Promise.all(Array.from({ length: 20 }, () => ask(MAYA)));
    const sent = answers.filter((answer) => answer === "sent").length;
    assert.ok(sent <= LIMITS.emailAndAddress.day, `${sent} were sent`);
  });

  test("keeps no network address, and still works with rows from before", async (t) => {
    await prepare(t, "limits_stored");
    await ask(MAYA, "192.0.2.1");
    const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM email_codes_tb");
    assert.match(rows[0]?.address_hash, /^[0-9a-f]{64}$/);
    assert.doesNotMatch(JSON.stringify(rows), /192\.0\.2/);
    await db.query("UPDATE email_codes_tb SET address_hash = NULL");
    assert.equal(await ask(MAYA), "sent");
  });
});

test("a network address counts once, however it is written", () => {
  assert.equal(networkOf("192.0.2.1"), "192.0.2.1");
  assert.equal(networkOf("::ffff:192.0.2.1"), "192.0.2.1");
  const home = "2001:db8:1:2::/64";
  for (const address of ["2001:db8:1:2::1", "2001:DB8:1:2:ffff:0:0:9", "2001:0db8:1:2::%eth0"]) {
    assert.equal(networkOf(address), home);
  }
  assert.equal(networkOf("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(networkOf("::1"), "0:0:0:0::/64");
  assert.equal(networkOf(undefined), "unknown");
});
