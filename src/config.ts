import { readFileSync } from "node:fs";
import type { ClientMetadata, JWKS } from "oidc-provider";
import type { AccountsApi } from "./accounts.ts";
import type { EmailApi } from "./email.ts";
import type { NewslettersApi } from "./newsletters.ts";

export type DatabaseConfig = {
  host: string;
  port: number;
  name: string;
  user: string;
  password: string;
  /** Private certificate authority, in PEM form. Only used for remote databases. */
  ca?: string;
};

export type Config = {
  issuer: string;
  port: number;
  cookieKeys: string[];
  /** Hashes emailed codes. Separate from the cookie keys, so that those can change at any time. */
  emailCodesKey: string;
  jwks: JWKS;
  apps: ClientMetadata[];
  /** Buwana 1.0 is the only home for accounts until it retires. */
  accountsApi: AccountsApi;
  emailApi: EmailApi;
  /** Without it, sign-up has no step for newsletters. */
  newslettersApi: NewslettersApi | undefined;
  /** Accepted in place of any emailed code. Only possible with made-up accounts. */
  testCode: string | undefined;
  /** Buwana 2.0's own database. */
  ownDb: DatabaseConfig;
};

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} isn't set. See .env.example`);
  return value;
}

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

export function readOwnDb(env: Env): DatabaseConfig {
  return {
    host: required(env, "DB2_HOST"),
    port: Number(env.DB2_PORT || 3306),
    name: required(env, "DB2_NAME"),
    user: required(env, "DB2_USER"),
    password: required(env, "DB2_PASSWORD"),
    ...(env.DB2_CA_FILE && { ca: readFileSync(env.DB2_CA_FILE, "utf8") }),
  };
}

export function readAccountsApi(env: Env): AccountsApi {
  const url = required(env, "ACCOUNTS_API_URL");
  const { protocol, hostname } = new URL(url);
  if (protocol !== "https:" && !isLocalHost(hostname)) {
    throw new Error("ACCOUNTS_API_URL must use https");
  }
  const key = readFileSync(required(env, "ACCOUNTS_API_KEY_FILE"), "utf8").trim();
  if (key.length < 32) throw new Error("The accounts API key must have at least 32 characters");
  return { url, key };
}

export function readEmailApi(env: Env): EmailApi {
  const url = required(env, "EMAIL_API_URL");
  const { protocol, hostname } = new URL(url);
  if (protocol !== "https:" && !isLocalHost(hostname)) {
    throw new Error("EMAIL_API_URL must use https");
  }
  const key = readFileSync(required(env, "EMAIL_API_KEY_FILE"), "utf8").trim();
  if (!key) throw new Error("The email API key is empty");
  return { url, key, from: required(env, "EMAIL_FROM") };
}

export function readNewslettersApi(env: Env): NewslettersApi | undefined {
  const url = env.NEWSLETTERS_API_URL;
  if (!url) return undefined;
  const { protocol, hostname } = new URL(url);
  // The stand-in takes any key.
  if (isLocalHost(hostname)) return { url, key: "made-up:00" };
  if (protocol !== "https:") throw new Error("NEWSLETTERS_API_URL must use https");
  if (isLocalHost(new URL(required(env, "ACCOUNTS_API_URL")).hostname)) {
    throw new Error("Made-up people must not reach the real newsletters");
  }
  const key = readFileSync(required(env, "NEWSLETTERS_API_KEY_FILE"), "utf8").trim();
  if (!/^[0-9a-f]+:[0-9a-f]+$/.test(key)) throw new Error("The newsletters API key looks wrong");
  return { url, key };
}

/**
 * The test code opens every account, so the server won't start if it could meet real ones:
 * a stand-in for 1.0's accounts runs on the same computer, and the real 1.0 never does.
 */
export function readTestCode(env: Env): string | undefined {
  const code = env.TEST_CODE;
  if (!code) return undefined;
  const accountsHost = new URL(required(env, "ACCOUNTS_API_URL")).hostname;
  const ownHost = new URL(required(env, "ISSUER")).hostname;
  if (!isLocalHost(accountsHost) || ownHost === "buwana.org") {
    throw new Error("TEST_CODE only works with made-up accounts. Remove it from the settings");
  }
  return code.toUpperCase();
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function readConfig(env: Env): Config {
  const issuer = required(env, "ISSUER");
  const { protocol, hostname, origin } = new URL(issuer);
  if (issuer !== origin) throw new Error("ISSUER must be an address with no path or final slash");
  if (protocol !== "https:" && !isLocalHost(hostname)) {
    throw new Error("ISSUER must use https");
  }

  const cookieKeys = required(env, "COOKIE_KEYS").split(",");
  if (cookieKeys.some((key) => key.length < 32)) {
    throw new Error("Each of the COOKIE_KEYS must have at least 32 characters");
  }
  const emailCodesKey = required(env, "EMAIL_CODES_KEY");
  if (emailCodesKey.length < 32) {
    throw new Error("EMAIL_CODES_KEY must have at least 32 characters");
  }

  return {
    issuer,
    port: Number(env.PORT || 3300),
    cookieKeys,
    emailCodesKey,
    jwks: readJson(required(env, "KEYS_FILE")),
    apps: readJson(required(env, "APPS_FILE")),
    accountsApi: readAccountsApi(env),
    emailApi: readEmailApi(env),
    newslettersApi: readNewslettersApi(env),
    testCode: readTestCode(env),
    ownDb: readOwnDb(env),
  };
}
