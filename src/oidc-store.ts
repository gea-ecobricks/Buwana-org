import { createHash } from "node:crypto";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { type Adapter, type AdapterPayload, errors } from "oidc-provider";

const now = () => Math.floor(Date.now() / 1000);
const hash = (id: string) => createHash("sha256").update(id).digest("hex");

/**
 * Keeps oidc-provider's sessions, codes, tokens and grants in 2.0's database.
 * A token's ID is the token itself, so only its hash is stored: someone who reads the
 * database can't use what they find.
 */
export function createStore(db: Pool): (model: string) => Adapter {
  async function findOne(where: string, values: string[]): Promise<AdapterPayload | undefined> {
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT payload, consumed_at FROM oidc_records_tb WHERE ${where} AND expires_at > ? LIMIT 1`,
      [...values, now()],
    );
    const row = rows[0];
    if (!row) return undefined;
    return { ...row.payload, ...(row.consumed_at !== null && { consumed: row.consumed_at }) };
  }

  return (model) => ({
    async upsert(id, payload, expiresIn) {
      if (!expiresIn) throw new Error(`${model} needs an expiry`);
      const { jti, ...stored } = payload;
      // Sessions are also looked up by uid, which needs their ID. Their cookies are signed,
      // so the ID alone can't be used to log in.
      const saved = model === "Session" ? payload : stored;
      await db.execute(
        `INSERT INTO oidc_records_tb (model, id_hash, payload, grant_id, uid, expires_at)
         VALUES (?, ?, ?, ?, ?, ?) AS new
         ON DUPLICATE KEY UPDATE payload = new.payload, grant_id = new.grant_id,
                                 uid = new.uid, expires_at = new.expires_at`,
        [
          model,
          hash(id),
          JSON.stringify(saved),
          payload.grantId ?? null,
          payload.uid ?? null,
          now() + expiresIn,
        ],
      );
    },

    async find(id) {
      const payload = await findOne("model = ? AND id_hash = ?", [model, hash(id)]);
      return payload && { ...payload, jti: id };
    },

    findByUid: (uid) => findOne("model = ? AND uid = ?", [model, uid]),

    // Only used by the device flow, which is off.
    findByUserCode: async () => undefined,

    async consume(id) {
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE oidc_records_tb SET consumed_at = ?
          WHERE model = ? AND id_hash = ? AND consumed_at IS NULL`,
        [now(), model, hash(id)],
      );
      // Two requests raced to use the same code or token. Only the first may have it.
      if (result.affectedRows === 0) throw new errors.InvalidGrant("already used");
    },

    async destroy(id) {
      await db.execute("DELETE FROM oidc_records_tb WHERE model = ? AND id_hash = ?", [
        model,
        hash(id),
      ]);
    },

    async revokeByGrantId(grantId) {
      await db.execute("DELETE FROM oidc_records_tb WHERE grant_id = ?", [grantId]);
    },
  });
}

/**
 * Logs a person out everywhere, and cancels their tokens and grants.
 * A login that has been accepted but not finished would open a new session, so it goes too.
 */
export async function endLogins(db: Pool, subject: string): Promise<void> {
  await db.execute("DELETE FROM oidc_records_tb WHERE account_id = ?", [subject]);
  await db.execute(
    `DELETE FROM oidc_records_tb
      WHERE model = 'Interaction' AND payload->>'$.result.login.accountId' = ?`,
    [subject],
  );
}

export async function deleteExpired(db: Pool): Promise<void> {
  await db.execute("DELETE FROM oidc_records_tb WHERE expires_at <= ?", [now()]);
}
