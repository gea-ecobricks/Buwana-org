import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const CODE_LENGTH = 6;
export const CODE_LIFE = 10 * MINUTE;
/** How long the page counts down before offering a new code, as on 1.0. */
export const NEW_CODE_WAIT = MINUTE;
/** Six digits can be guessed in 1,000,000 tries, so this and the limits below all matter. */
const MAX_TRIES = 5;

/**
 * How many codes can be asked for. A browser where the person has logged in before has limits of its
 * own, so that a stranger who knows their email can't use up their codes. The others are only for
 * browsers that aren't recognised.
 */
export const LIMITS = {
  browser: { hour: 5, day: 10 },
  /** One email, from one network address. Below the next, so that one stranger can't use it up. */
  emailAndAddress: { day: 5 },
  /** One email, from anywhere. */
  email: { day: 10 },
  /** One network address, for any emails. People at an event may share an address. */
  address: { hour: 50, day: 100 },
  /** Codes really sent, to everyone. Raise this as more apps move to 2.0. */
  everyone: { hour: 200, day: 1000 },
};
export type Limit = keyof typeof LIMITS;

/** How long a browser is recognised after a login. */
export const BROWSER_LIFE = 365 * DAY;

export type Purpose = "login" | "reset" | "sign_up";

export type Accepted =
  | { purpose: "login" | "reset"; subject: string }
  /** Nobody has an account yet, so the code only proves who reads this email. */
  | { purpose: "sign_up"; provesEmail: (email: string) => boolean };

export type EmailCodes = {
  /**
   * Makes a code for one login in progress, or says which limit was reached. Pass no subject for an
   * email without an account, so that the limits don't show who has one. A sign-up never has one.
   */
  create(request: {
    uid: string;
    purpose: Purpose;
    email: string;
    subject: string | undefined;
    /** From `networkOf`. */
    network: string;
    /** What `recognise` gave this browser, if anything. */
    browser: string | undefined;
  }): Promise<{ code: string } | { limit: Limit }>;
  /** Makes a token for a browser where this person has just logged in. */
  recognise(subject: string): string;
  /**
   * Accepts the newest code. Returns nothing if it is wrong, old, ended or tried too often. The same
   * code is accepted again in the same login, because pages are reloaded and buttons double-clicked.
   */
  check(uid: string, typed: string): Promise<Accepted | undefined>;
  /** Who may choose a new password in this login: someone whose reset code was just accepted. */
  findReset(uid: string): Promise<string | undefined>;
  /** Ends every code and reset in progress for a person, except those of one login if given. */
  cancelAll(subject: string, exceptUid?: string): Promise<void>;
};

const now = () => Math.floor(Date.now() / 1000);

export function createEmailCodes(db: Pool, secret: string, testCode?: string): EmailCodes {
  // A plain hash of six digits, or of an email, is easy to reverse by trying them all.
  const hash = (kind: string, value: string) =>
    createHmac("sha256", secret).update(`${kind}:${value}`).digest("hex");

  async function newest(uid: string): Promise<RowDataPacket | undefined> {
    const [rows] = await db.execute<RowDataPacket[]>(
      "SELECT * FROM email_codes_tb WHERE uid_hash = ? ORDER BY code_id DESC LIMIT 1",
      [hash("uid", uid)],
    );
    return rows[0];
  }

  /** Not after a password reset: whoever knew the old password may have logged in there. */
  async function isRecognised(browser: string, subject: string): Promise<boolean> {
    const [issued = "", random = "", signature = ""] = browser.split(".");
    const right = Buffer.from(hash("browser", `${issued}.${random}:${subject}`));
    const given = Buffer.from(signature);
    if (given.length !== right.length || !timingSafeEqual(given, right)) return false;
    if (Number(issued) <= now() - BROWSER_LIFE) return false;
    const [resets] = await db.execute<RowDataPacket[]>(
      "SELECT 1 FROM login_resets_tb WHERE subject = ? AND reset_at > ?",
      [subject, Number(issued)],
    );
    return resets.length === 0;
  }

  // Both count the codes other than the new one, which is `codeId`.
  async function limitForBrowser(
    codeId: number,
    emailHash: string,
    browserHash: string,
    time: number,
  ): Promise<Limit | undefined> {
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS day, COALESCE(SUM(created_at > ?), 0) AS hour
         FROM email_codes_tb
        WHERE email_hash = ? AND created_at > ? AND browser_hash = ? AND code_id <> ?`,
      [time - HOUR, emailHash, time - DAY, browserHash, codeId],
    );
    const { day, hour } = LIMITS.browser;
    return rows[0]?.day >= day || Number(rows[0]?.hour) >= hour ? "browser" : undefined;
  }

  async function limitForStranger(
    codeId: number,
    emailHash: string,
    addressHash: string,
    time: number,
  ): Promise<Limit | undefined> {
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT SUM(same_email AND same_address) AS email_and_address, SUM(same_email) AS email,
              SUM(same_address) AS address, SUM(same_address AND recent) AS address_hour,
              SUM(sent) AS everyone, SUM(sent AND recent) AS everyone_hour
         FROM (SELECT email_hash = ? AS same_email, COALESCE(address_hash = ?, 0) AS same_address,
                      created_at > ? AS recent, 
                      (subject IS NOT NULL OR purpose = 'sign_up') AS sent
                 FROM email_codes_tb
                WHERE created_at > ? AND browser_hash IS NULL AND code_id <> ?) AS codes`,
      [emailHash, addressHash, time - HOUR, time - DAY, codeId],
    );
    const count = (name: string) => Number(rows[0]?.[name] ?? 0);
    if (count("email_and_address") >= LIMITS.emailAndAddress.day) return "emailAndAddress";
    if (count("email") >= LIMITS.email.day) return "email";
    const { address, everyone } = LIMITS;
    if (count("address") >= address.day || count("address_hour") >= address.hour) return "address";
    if (count("everyone") >= everyone.day || count("everyone_hour") >= everyone.hour) {
      return "everyone";
    }
    return undefined;
  }

  return {
    recognise(subject) {
      const start = `${now()}.${randomBytes(16).toString("base64url")}`;
      return `${start}.${hash("browser", `${start}:${subject}`)}`;
    },

    async create({ uid, purpose, email, subject, network, browser }) {
      const code = String(randomInt(10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
      const emailHash = hash("email", email);
      const addressHash = hash("address", network);
      const recognised = subject && browser && (await isRecognised(browser, subject));
      const browserHash = recognised ? hash("browser", browser) : null;
      const time = now();
      const [saved] = await db.execute<ResultSetHeader>(
        `INSERT INTO email_codes_tb (uid_hash, purpose, email_hash, address_hash, browser_hash,
           subject, code_hash, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          hash("uid", uid),
          purpose,
          emailHash,
          addressHash,
          browserHash,
          subject ?? null,
          hash("code", `${uid}:${code}`),
          time,
          time + CODE_LIFE,
        ],
      );
      // Count after saving, so that requests made at the same time can't all slip through.
      const limit = browserHash
        ? await limitForBrowser(saved.insertId, emailHash, browserHash, time)
        : await limitForStranger(saved.insertId, emailHash, addressHash, time);
      if (!limit) return { code };
      await db.execute("DELETE FROM email_codes_tb WHERE code_id = ?", [saved.insertId]);
      return { limit };
    },

    async check(uid, typed) {
      const row = await newest(uid);
      if (!row) return undefined;
      // Count the try before checking it, so parallel guesses can't get past the limit. Once a code
      // is accepted there is nothing left to guess.
      const [attempt] = await db.execute<ResultSetHeader>(
        `UPDATE email_codes_tb SET tries = tries + (accepted_at IS NULL)
          WHERE code_id = ? AND (tries < ? OR accepted_at IS NOT NULL) AND ended_at IS NULL
            AND expires_at > ?`,
        [row.code_id, MAX_TRIES, now()],
      );
      if (attempt.affectedRows === 0) return undefined;
      if (!row.subject && row.purpose !== "sign_up") return undefined;

      const code = typed.replace(/\s/g, "").toUpperCase();
      const right = hash("code", `${uid}:${code}`) === row.code_hash;
      const isTestCode = testCode !== undefined && code === testCode;
      if (!right && !isTestCode) return undefined;

      const [accepted] = await db.execute<ResultSetHeader>(
        `UPDATE email_codes_tb SET accepted_at = ?, expires_at = ?
          WHERE code_id = ? AND accepted_at IS NULL AND ended_at IS NULL`,
        [now(), now() + CODE_LIFE, row.code_id],
      );
      if (accepted.affectedRows === 0) {
        // Either accepted before, which is fine, or ended in the meantime.
        const [open] = await db.execute<RowDataPacket[]>(
          "SELECT 1 FROM email_codes_tb WHERE code_id = ? AND ended_at IS NULL",
          [row.code_id],
        );
        if (open.length === 0) return undefined;
      }
      return row.purpose === "sign_up"
        ? { purpose: "sign_up", provesEmail: (email) => hash("email", email) === row.email_hash }
        : { purpose: row.purpose, subject: row.subject };
    },

    async findReset(uid) {
      const row = await newest(uid);
      const ready =
        row?.purpose === "reset" && row.accepted_at && !row.ended_at && row.expires_at > now();
      return ready ? row.subject : undefined;
    },

    async cancelAll(subject, exceptUid) {
      await db.execute(
        `UPDATE email_codes_tb SET ended_at = ?
          WHERE subject = ? AND ended_at IS NULL AND uid_hash <> ?`,
        [now(), subject, exceptUid === undefined ? "" : hash("uid", exceptUid)],
      );
    },
  };
}

/** Codes are kept for a day, to count them. */
export async function deleteOldCodes(db: Pool): Promise<void> {
  await db.execute("DELETE FROM email_codes_tb WHERE created_at <= ?", [now() - DAY]);
}
