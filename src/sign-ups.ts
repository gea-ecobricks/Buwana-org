import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Pool, RowDataPacket } from "mysql2/promise";

/**
 * What a person has filled in so far. The account is only made once their email is confirmed. After
 * that, `subject` takes the place of the password, and says who may finish the last steps.
 */
export type SignUp = {
  name: string;
  email?: string;
  password?: string;
  subject?: string;
  /** When they began to prove who they are. */
  startedAt?: number;
};

/**
 * Keeps unfinished sign-ups. Each is encrypted with a key that only the person's browser holds, so
 * the database alone shows no names, emails or passwords.
 */
export type SignUps = {
  /** Returns the key for the browser: the one given, or a new one. */
  save(uid: string, key: string | undefined, signUp: SignUp): Promise<string>;
  read(uid: string, key: string | undefined): Promise<SignUp | undefined>;
  remove(uid: string, key: string | undefined): Promise<void>;
};

/** As long as a login may take. */
export const SIGN_UP_LIFE = 60 * 60;

const now = () => Math.floor(Date.now() / 1000);
const CIPHER = "aes-256-gcm";
const isKey = (key: string | undefined): key is string => /^[\w-]{43}$/.test(key ?? "");

/** The key belongs to one login in progress. */
const idOf = (uid: string, key: string) =>
  createHash("sha256").update(`sign-up:${uid}:${key}`).digest("hex");

export function createSignUps(db: Pool): SignUps {
  return {
    async save(uid, given, signUp) {
      const key = isKey(given) ? given : randomBytes(32).toString("base64url");
      const iv = randomBytes(12);
      const cipher = createCipheriv(CIPHER, Buffer.from(key, "base64url"), iv);
      const text = Buffer.concat([cipher.update(JSON.stringify(signUp), "utf8"), cipher.final()]);
      const answers = Buffer.concat([iv, cipher.getAuthTag(), text]);
      const expires = now() + SIGN_UP_LIFE;
      await db.execute(
        `INSERT INTO sign_ups_tb (id_hash, answers, expires_at) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE answers = ?, expires_at = ?`,
        [idOf(uid, key), answers, expires, answers, expires],
      );
      return key;
    },

    async read(uid, key) {
      if (!isKey(key)) return undefined;
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT answers FROM sign_ups_tb WHERE id_hash = ? AND expires_at > ?",
        [idOf(uid, key), now()],
      );
      const answers: Buffer | undefined = rows[0]?.answers;
      if (!answers) return undefined;
      const decipher = createDecipheriv(
        CIPHER,
        Buffer.from(key, "base64url"),
        answers.subarray(0, 12),
      );
      decipher.setAuthTag(answers.subarray(12, 28));
      const text = Buffer.concat([decipher.update(answers.subarray(28)), decipher.final()]);
      return JSON.parse(text.toString("utf8"));
    },

    async remove(uid, key) {
      if (isKey(key))
        await db.execute("DELETE FROM sign_ups_tb WHERE id_hash = ?", [idOf(uid, key)]);
    },
  };
}

export async function deleteOldSignUps(db: Pool): Promise<void> {
  await db.execute("DELETE FROM sign_ups_tb WHERE expires_at <= ?", [now()]);
}

/**
 * Returns the name as it will be saved, or nothing if it can't be one. 1.0 and the apps don't all
 * expect quotes or brackets in a name, so those are refused, and O'Brien gets a curly apostrophe.
 */
export function readName(typed: string): string | undefined {
  const name = typed.normalize("NFC").replace(/'/g, "’").replace(/\s+/g, " ").trim();
  return name.length <= 100 && /\p{L}/u.test(name) && !/[<>"\\\p{Cc}]/u.test(name)
    ? name
    : undefined;
}

/** The first word is the first name, and the rest is the last name, as on 1.0. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const [firstName = "", ...rest] = name.split(" ");
  return { firstName, lastName: rest.join(" ") };
}

/** 1.0 has room for 100 plain characters. The pattern is the one browsers use, plus a dot. */
export function readEmail(typed: string): string | undefined {
  const email = typed.trim().toLowerCase();
  return email.length <= 100 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email)
    ? email
    : undefined;
}

/** In every language, because people may know the word in another one. */
const ECOBRICK = ["ecobrick", "ecoladrillo", "écobrique", "ecobrique", "إيكوبريك"];

export const isEcobrick = (typed: string) =>
  ECOBRICK.includes(typed.normalize("NFC").trim().toLowerCase());
