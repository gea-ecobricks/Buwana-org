// Prepares this computer for development: made-up accounts, signing keys and a test app.
// It deletes and remakes the development databases each time.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { readDatabases } from "../src/config.ts";
import { generateKeys } from "../src/keys.ts";
import { resetDatabases, TEST_PASSWORD } from "./databases.ts";

const { accountsDb, ownDb } = readDatabases(process.env);
await resetDatabases(accountsDb, ownDb);

mkdirSync("local", { recursive: true });
if (!existsSync("local/signing-keys.json")) {
  writeFileSync("local/signing-keys.json", JSON.stringify(generateKeys(), null, 2), {
    mode: 0o600,
  });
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
