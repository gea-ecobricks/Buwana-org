// Prepares this computer for development: an empty database, keys and the test apps.
// It deletes and remakes the development database each time.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { readOwnDb } from "../src/config.ts";
import { generateKeys } from "../src/keys.ts";
import { TEST_PASSWORD } from "./accounts-api.ts";
import { resetDatabase } from "./databases.ts";
import { addTestApps } from "./test-apps.ts";

await resetDatabase(readOwnDb(process.env));

mkdirSync("local", { recursive: true });
if (!existsSync("local/signing-keys.json")) {
  writeFileSync("local/signing-keys.json", JSON.stringify(generateKeys(), null, 2), {
    mode: 0o600,
  });
}
if (!existsSync("local/accounts-api-key")) {
  writeFileSync("local/accounts-api-key", randomBytes(32).toString("base64url"), { mode: 0o600 });
}
if (!existsSync("local/email-api-key")) {
  writeFileSync("local/email-api-key", randomBytes(32).toString("base64url"), { mode: 0o600 });
}
if (!existsSync("local/apps.json")) {
  writeFileSync("local/apps.json", "[]");
}
addTestApps("local/apps.json", process.env.ISSUER ?? "");
console.log(
  `Ready. Run "npm run dev", then log in as maya@example.org or budi@example.org, with the password ${TEST_PASSWORD}`,
);
