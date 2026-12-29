import { readFileSync } from "node:fs";
import type { ClientMetadata, JWKS } from "oidc-provider";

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
  /** Buwana 1.0's database: the only home for accounts until 1.0 retires. */
  accountsDb: DatabaseConfig;
  /** Buwana 2.0's own database. */
  ownDb: DatabaseConfig;
};

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} isn't set. See .env.example`);
  return value;
}

function readDatabase(env: Env, prefix: "DB1" | "DB2"): DatabaseConfig {
  const caFile = env[`${prefix}_CA_FILE`];
  return {
    host: required(env, `${prefix}_HOST`),
    port: Number(env[`${prefix}_PORT`] || 3306),
    name: required(env, `${prefix}_NAME`),
    user: required(env, `${prefix}_USER`),
    password: required(env, `${prefix}_PASSWORD`),
    ...(caFile && { ca: readFileSync(caFile, "utf8") }),
  };
}

export function readDatabases(env: Env): Pick<Config, "accountsDb" | "ownDb"> {
  return { accountsDb: readDatabase(env, "DB1"), ownDb: readDatabase(env, "DB2") };
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function readConfig(env: Env): Config {
  const issuer = required(env, "ISSUER");
  const { protocol, hostname, origin } = new URL(issuer);
  if (issuer !== origin) throw new Error("ISSUER must be an address with no path or final slash");
  if (protocol !== "https:" && hostname !== "localhost" && hostname !== "127.0.0.1") {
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
    ...readDatabases(env),
  };
}
