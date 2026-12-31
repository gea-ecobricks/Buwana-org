import { createHmac, randomInt } from "node:crypto";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const CODE_LENGTH = 5;
export const CODE_LIFE = 10 * MINUTE;
/** Five digits can be guessed in 100,000 tries, so both limits matter. */
const MAX_TRIES = 5;
const MAX_PER_HOUR = 5;
const MAX_PER_DAY = 10;

export type Purpose = "login" | "reset";

export type EmailCodes = {
  /**
   * Makes a code for one login in progress. Pass no subject for an email without an account, so
   * that the limits don't show who has one. Returns nothing when the email has had too many codes.
   */
  create(
    uid: string,
    purpose: Purpose,
    email: string,
    subject: string | undefined,
  ): Promise<string | undefined>;
  /**
   * Accepts the newest code. Returns nothing if it is wrong, old, ended or tried too often. The same
   * code is accepted again in the same login, because pages are reloaded and buttons double-clicked.
   */
  check(uid: string, typed: string): Promise<{ purpose: Purpose; subject: string } | undefined>;
  /** Who may choose a new password in this login: someone whose reset code was just accepted. */
  findReset(uid: string): Promise<string | undefined>;
  /** Ends every code and reset in progress for a person, except those of one login if given. */
  cancelAll(subject: string, exceptUid?: string): Promise<void>;
};

const now = () => Math.floor(Date.now() / 1000);

export function createEmailCodes(db: Pool, secret: string, testCode?: string): EmailCodes {
  // A plain hash of five digits, or of an email, is easy to reverse by trying them all.
  const hash = (kind: string, value: string) =>
    createHmac("sha256", secret).update(`${kind}:${value}`).digest("hex");

  async function newest(uid: string): Promise<RowDataPacket | undefined> {
    const [rows] = await db.execute<RowDataPacket[]>(
      "SELECT * FROM email_codes_tb WHERE uid_hash = ? ORDER BY code_id DESC LIMIT 1",
      [hash("uid", uid)],
    );
    return rows[0];
  }

  return {
    async create(uid, purpose, email, subject) {
      const code = String(randomInt(10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
      const emailHash = hash("email", email);
      const time = now();
      const [saved] = await db.execute<ResultSetHeader>(
        `INSERT INTO email_codes_tb
           (uid_hash, purpose, email_hash, subject, code_hash, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          hash("uid", uid),
          purpose,
          emailHash,
          subject ?? null,
          hash("code", `${uid}:${code}`),
          time,
          time + CODE_LIFE,
        ],
      );
      // Count after saving, so that requests made at the same time can't all slip through.
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT COUNT(*) AS today, COALESCE(SUM(created_at > ?), 0) AS this_hour
           FROM email_codes_tb WHERE email_hash = ? AND created_at > ?`,
        [time - HOUR, emailHash, time - DAY],
      );
      if (rows[0]?.today > MAX_PER_DAY || Number(rows[0]?.this_hour) > MAX_PER_HOUR) {
        await db.execute("DELETE FROM email_codes_tb WHERE code_id = ?", [saved.insertId]);
        return undefined;
      }
      return code;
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
      if (attempt.affectedRows === 0 || !row.subject) return undefined;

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
      return { purpose: row.purpose, subject: row.subject };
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
