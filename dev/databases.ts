import { readFileSync } from "node:fs";
import { join } from "node:path";
import bcrypt from "bcryptjs";
import mysql from "mysql2/promise";
import type { DatabaseConfig } from "../src/config.ts";
import { connectionOptions, isLocal } from "../src/database.ts";

export const TEST_PASSWORD = "made-up-password";

const readSql = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");

/** Deletes and remakes a database, so it refuses anything that could be a real one. */
async function recreate(config: DatabaseConfig, sql: string): Promise<mysql.Connection> {
  // An SSH tunnel makes 1.0's real database look local, so check the name as well.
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
  await connection.query(sql);
  return connection;
}

export async function resetDatabases(accountsDb: DatabaseConfig, ownDb: DatabaseConfig) {
  const own = await recreate(ownDb, readSql("db/schema.sql"));
  await own.end();

  const accounts = await recreate(accountsDb, readSql("dev/accounts.sql"));
  // PHP writes bcrypt hashes with this prefix.
  const hash = bcrypt.hashSync(TEST_PASSWORD, 10).replace(/^\$2b\$/, "$2y$");
  const people = [
    {
      buwana_id: 101,
      open_id: "7d9f3c1e-made-up-open-id",
      first_name: "Maya",
      last_name: "Test",
      full_name: "Maya Test",
      email: "maya@example.org",
      earthling_emoji: "🐢",
      color_mode: "dark",
      created_at: "2025-06-01 08:30:00",
      birth_date: "1990-02-03",
      country_id: 1,
      continent_code: "AS",
      community_id: 7,
      watershed_id: 3,
      location_full: "Test Town, Philippines",
      location_watershed: "Test River",
      location_lat: "16.40000000",
      location_long: "120.60000000",
      brikcoin_balance: "12.50000",
    },
    // An older account, which 1.0 knows as buwana_102.
    {
      buwana_id: 102,
      open_id: null,
      first_name: "Budi",
      full_name: "Budi",
      email: "budi@example.org",
    },
  ];
  for (const person of people) {
    await accounts.query("INSERT INTO users_tb SET ?", [{ ...person, password_hash: hash }]);
    await accounts.query("INSERT INTO credentials_tb SET ?", [
      { buwana_id: person.buwana_id, credential_type: "email", credential_key: person.email },
    ]);
  }
  await accounts.end();
}
