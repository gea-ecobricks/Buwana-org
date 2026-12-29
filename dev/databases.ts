import { readFileSync } from "node:fs";
import { join } from "node:path";
import mysql from "mysql2/promise";
import type { DatabaseConfig } from "../src/config.ts";
import { connectionOptions, isLocal } from "../src/database.ts";

/** Deletes and remakes a database, so it refuses anything that could be a real one. */
export async function resetDatabase(config: DatabaseConfig) {
  if (!isLocal(config) || !/^\w+_(dev|test)$/.test(config.name)) {
    throw new Error(`Refusing to replace ${config.name} on ${config.host}`);
  }
  const connection = await mysql.createConnection({
    ...connectionOptions(config),
    multipleStatements: true,
  });
  await connection.query(
    `DROP DATABASE IF EXISTS ${config.name}; CREATE DATABASE ${config.name}; USE ${config.name}`,
  );
  await connection.query(readFileSync(join(import.meta.dirname, "../db/schema.sql"), "utf8"));
  await connection.end();
}
