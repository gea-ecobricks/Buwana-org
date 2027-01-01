import { createAccounts } from "./accounts.ts";
import { createApp } from "./app.ts";
import { readConfig } from "./config.ts";
import { createPool } from "./database.ts";
import { createMailer } from "./email.ts";
import { deleteOldCodes } from "./email-codes.ts";
import { logEvent } from "./log.ts";
import { createNewsletters } from "./newsletters.ts";
import { deleteExpired } from "./oidc-store.ts";
import { deleteOldSignUps } from "./sign-ups.ts";

const config = readConfig(process.env);
const db = createPool(config.ownDb);

// Local only: nginx faces the internet.
const app = createApp(
  config,
  createAccounts(config.accountsApi),
  createMailer(config.emailApi),
  db,
  config.newslettersApi && createNewsletters(config.newslettersApi),
);
app.listen(config.port, "127.0.0.1", (error) => {
  if (error) throw error;
  console.log(`Buwana 2.0 listening on ${config.issuer}`);
});

const HOUR = 60 * 60 * 1000;
setInterval(() => {
  Promise.all([deleteExpired(db), deleteOldCodes(db), deleteOldSignUps(db)]).catch((error: Error) =>
    logEvent("cleanup_failed", { error: error.message }),
  );
}, HOUR).unref();
