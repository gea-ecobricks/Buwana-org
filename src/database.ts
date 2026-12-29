import mysql from "mysql2/promise";
import type { DatabaseConfig } from "./config.ts";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

export function isLocal(config: DatabaseConfig): boolean {
  return LOCAL_HOSTS.has(config.host);
}

/** A remote database must prove who it is over TLS. A local one may be the end of an SSH tunnel. */
export function connectionOptions(config: DatabaseConfig): mysql.PoolOptions {
  return {
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    charset: "utf8mb4",
    // Dates reach apps exactly as 1.0 sends them.
    dateStrings: true,
    ...(!isLocal(config) && {
      ssl: { rejectUnauthorized: true, verifyIdentity: true, ...(config.ca && { ca: config.ca }) },
    }),
  };
}

export function createPool(config: DatabaseConfig): mysql.Pool {
  return mysql.createPool({ ...connectionOptions(config), database: config.name });
}
