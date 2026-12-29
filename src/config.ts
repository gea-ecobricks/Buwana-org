import { readFileSync } from "node:fs";
import type { ClientMetadata, JWKS } from "oidc-provider";
import type { AccountsApi } from "./accounts.ts";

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
  jwks: JWKS;
  apps: ClientMetadata[];
  /** Buwana 1.0 is the only home for accounts until it retires. */
  accountsApi: AccountsApi;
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

  return {
    issuer,
    port: Number(env.PORT || 3000),
    cookieKeys,
    jwks: readJson(required(env, "KEYS_FILE")),
    apps: readJson(required(env, "APPS_FILE")),
    accountsApi: readAccountsApi(env),
    ownDb: readOwnDb(env),
  };
}
