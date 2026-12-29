import { createApp } from "./app.ts";
import { readConfig } from "./config.ts";
import { createPool } from "./database.ts";
import { logEvent } from "./log.ts";
import { deleteExpired } from "./oidc-store.ts";

const config = readConfig(process.env);
const databases = { accounts: createPool(config.accountsDb), own: createPool(config.ownDb) };

// Local only: nginx faces the internet.
createApp(config, databases).listen(config.port, "127.0.0.1", (error) => {
  if (error) throw error;
  console.log(`Buwana 2.0 listening on ${config.issuer}`);
});

const HOUR = 60 * 60 * 1000;
setInterval(() => {
  deleteExpired(databases.own).catch((error: Error) =>
    logEvent("cleanup_failed", { error: error.message }),
  );
}, HOUR).unref();
