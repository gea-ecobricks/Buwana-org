import bcrypt from "bcryptjs";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";

/**
 * Everything 2.0 knows about people comes through this module, so the way it reaches 1.0's
 * accounts (direct link, SSH tunnel or private API) can change without touching the login code.
 */
export type Account = {
  buwanaId: number;
  openId: string | null;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  emoji: string | null;
  colorMode: string | null;
  createdAt: string | null;
  role: string | null;
  geaStatus: string | null;
  profilePic: string | null;
  birthDate: string | null;
  timeZone: string | null;
  brikcoinBalance: string | null;
  connectedAppIds: string | null;
  language: string | null;
  country: string | null;
  continent: string | null;
  communityId: number | null;
  community: string | null;
  locationFull: string | null;
  locationWatershed: string | null;
  watershedId: number | null;
  watershed: string | null;
};

export type Accounts = {
  findBySubject(subject: string): Promise<Account | undefined>;
  /** Returns nothing for a wrong password, an unknown person or too many tries. */
  logIn(credential: string, password: string): Promise<Account | undefined>;
};

/** The permanent ID apps know a person by. It must be exactly what 1.0 sends. */
export function subjectOf(account: Pick<Account, "buwanaId" | "openId">): string {
  return account.openId || `buwana_${account.buwanaId}`;
}

// Compared when nobody matches, so that a reply doesn't come back faster for an unknown person.
const UNUSED_HASH = bcrypt.hashSync("nobody has this password", 10);

// Matches the lookups in 1.0's token.php.
const SELECT_ACCOUNT = `
  SELECT u.buwana_id AS buwanaId, u.open_id AS openId, u.email, u.first_name AS firstName,
         u.last_name AS lastName, u.earthling_emoji AS emoji, u.color_mode AS colorMode,
         u.created_at AS createdAt, u.role, u.gea_status AS geaStatus,
         u.profile_pic AS profilePic, u.birth_date AS birthDate, u.time_zone AS timeZone,
         u.brikcoin_balance AS brikcoinBalance, u.connected_app_ids AS connectedAppIds,
         u.community_id AS communityId, u.location_full AS locationFull,
         u.location_watershed AS locationWatershed, u.watershed_id AS watershedId,
         l.language_name_en AS language, c.country_name AS country,
         ct.continent_name_en AS continent, cm.com_name AS community,
         w.watershed_name_en AS watershed
    FROM users_tb u
    LEFT JOIN countries_tb c ON u.country_id = c.country_id
    LEFT JOIN languages_tb l ON u.language_id = l.language_id
    LEFT JOIN continents_tb ct ON u.continent_code = ct.continent_code
    LEFT JOIN communities_tb cm ON u.community_id = cm.community_id
    LEFT JOIN watersheds_tb w ON u.watershed_id = w.watershed_id`;

export function createAccounts(db: Pool): Accounts {
  async function findOne(where: string, value: string | number): Promise<Account | undefined> {
    const [rows] = await db.execute<(Account & RowDataPacket)[]>(
      `${SELECT_ACCOUNT} WHERE ${where} LIMIT 1`,
      [value],
    );
    return rows[0];
  }

  return {
    async findBySubject(subject) {
      const account =
        (await findOne("u.open_id = ?", subject)) ??
        (/^buwana_\d+$/.test(subject)
          ? await findOne("u.buwana_id = ?", Number(subject.slice("buwana_".length)))
          : undefined);
      // The database ignores letter case, and an old buwana_<id> may since have gained an open_id.
      return account && subjectOf(account) === subject ? account : undefined;
    },

    async logIn(credential, password) {
      // Count the try before checking it, so parallel guesses can't get past the limit.
      // The count is shared with 1.0: 5 tries, then 10 minutes' wait.
      const [attempt] = await db.execute<ResultSetHeader>(
        `UPDATE credentials_tb
            SET failed_password_count = IF(failed_last_tm >= NOW() - INTERVAL 10 MINUTE,
                                           COALESCE(failed_password_count, 0), 0) + 1,
                failed_last_tm = NOW()
          WHERE credential_key = ?
            AND NOT (COALESCE(failed_last_tm >= NOW() - INTERVAL 10 MINUTE, 0)
                     AND COALESCE(failed_password_count, 0) >= 5)`,
        [credential],
      );
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT u.buwana_id, u.password_hash
           FROM credentials_tb c JOIN users_tb u ON u.buwana_id = c.buwana_id
          WHERE c.credential_key = ? LIMIT 2`,
        [credential],
      );
      // Like 1.0, refuse a credential that belongs to more than one account.
      const match = attempt.affectedRows > 0 && rows.length === 1 ? rows[0] : undefined;
      const correct = await bcrypt.compare(password, match?.password_hash || UNUSED_HASH);
      if (!match?.password_hash || !correct) return undefined;

      await db.execute(
        `UPDATE credentials_tb
            SET failed_password_count = 0, last_login = NOW(), times_used = times_used + 1
          WHERE credential_key = ?`,
        [credential],
      );
      await db.execute(
        "UPDATE users_tb SET last_login = NOW(), login_count = login_count + 1 WHERE buwana_id = ?",
        [match.buwana_id],
      );
      return findOne("u.buwana_id = ?", match.buwana_id);
    },
  };
}
