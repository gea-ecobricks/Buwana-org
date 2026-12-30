// Prepares this computer for development: an empty database, keys and a test app.
// It deletes and remakes the development database each time.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { readOwnDb } from "../src/config.ts";
import { generateKeys } from "../src/keys.ts";
import { TEST_PASSWORD } from "./accounts-api.ts";
import { resetDatabase } from "./databases.ts";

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
  const app = {
    client_id: "test-app",
    client_name: "Test App",
    token_endpoint_auth_method: "none",
    redirect_uris: ["http://localhost:4000/callback"],
    grant_types: ["authorization_code", "refresh_token"],
    scope: "openid offline_access buwana:basic buwana:profile buwana:community buwana:bioregion",
  };
  writeFileSync("local/apps.json", JSON.stringify([app], null, 2));
}
console.log(
  `Ready. Log in as maya@example.org or budi@example.org, with the password ${TEST_PASSWORD}`,
);
