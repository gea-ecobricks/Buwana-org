// Tests the encrypted link to Buwana 1.0's database. Read-only.
// The password is never sent unless the link is encrypted.
import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";
import { readGreeting } from "./db-greeting.ts";

const NEEDED = [
  "users_tb",
  "credentials_tb",
  "communities_tb",
  "user_app_connections_tb",
  "countries_tb",
  "languages_tb",
  "continents_tb",
  "watersheds_tb",
];
const FORBIDDEN = ["apps_tb", "app_owners_tb", "authorization_codes_tb"];

const env = process.env;
const host = env.DB1_HOST || "buwana.ecobricks.org";
const port = Number(env.DB1_PORT || 3306);
const viaSsh = env.DB1_TUNNEL === "ssh";

let failed = false;
function report(ok: boolean, message: string) {
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  ${message}`);
}

function errorCode(error: unknown): string {
  const { code, message } = error as { code?: string; message?: string };
  return code || message || String(error);
}

async function checkLink(): Promise<void> {
  let tls: boolean;
  try {
    const greeting = await readGreeting(host, port);
    tls = greeting.tls;
    report(true, `Reached ${host}:${port} (${greeting.version})`);
  } catch (error) {
    report(false, `Can't reach ${host}:${port}: ${errorCode(error)}`);
    return;
  }

  if (viaSsh) {
    const local = host === "127.0.0.1";
    report(local, local ? "Using an SSH tunnel" : "DB1_TUNNEL=ssh needs DB1_HOST=127.0.0.1");
    if (!local) return;
  } else {
    report(tls, tls ? "The database offers encryption" : "The database doesn't offer encryption");
    if (!tls) return;
  }

  const { DB1_NAME, DB1_USER, DB1_PASSWORD, DB1_CA_FILE } = env;
  if (!DB1_NAME || !DB1_USER || !DB1_PASSWORD) {
    report(false, "Set DB1_NAME, DB1_USER and DB1_PASSWORD in .env to test the login");
    return;
  }

  let connection: mysql.Connection;
  try {
    connection = await mysql.createConnection({
      host,
      port,
      database: DB1_NAME,
      user: DB1_USER,
      password: DB1_PASSWORD,
      ...(viaSsh
        ? {}
        : {
            ssl: {
              rejectUnauthorized: true,
              verifyIdentity: true,
              ...(DB1_CA_FILE && { ca: readFileSync(DB1_CA_FILE) }),
            },
          }),
    });
    report(true, "Logged in");
  } catch (error) {
    report(false, `Login failed: ${errorCode(error)}`);
    return;
  }

  try {
    for (const table of NEEDED) {
      try {
        await connection.query(`SELECT 1 FROM ${table} LIMIT 1`);
        report(true, `Can read ${table}`);
      } catch (error) {
        report(false, `Can't read ${table}: ${errorCode(error)}`);
      }
    }
    for (const table of FORBIDDEN) {
      try {
        await connection.query(`SELECT 1 FROM ${table} LIMIT 1`);
        report(false, `Can read ${table}, which 2.0 must not reach`);
      } catch (error) {
        const denied = errorCode(error) === "ER_TABLEACCESS_DENIED_ERROR";
        report(
          denied,
          denied ? `Kept out of ${table}` : `Couldn't check ${table}: ${errorCode(error)}`,
        );
      }
    }
  } finally {
    await connection.end();
  }
}

await checkLink();
console.log(failed ? "\nRESULT: the link isn't ready." : "\nRESULT: the link works.");
process.exitCode = failed ? 1 : 0;
