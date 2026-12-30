// Runs Buwana 2.0 on this computer, with stand-ins for 1.0's accounts API and for Mailgun beside it.
// A stand-in only starts when its address in .env is the local one.
import { readAccountsApi, readEmailApi } from "../src/config.ts";
import { startAccountsApi } from "./accounts-api.ts";
import { startEmailApi } from "./email-api.ts";

const { url, key } = readAccountsApi(process.env);
if (new URL(url).host === "localhost:3301") await startAccountsApi(key, 3301);

const email = readEmailApi(process.env);
if (new URL(email.url).host === "localhost:3302") {
  await startEmailApi(email.key, 3302, ({ to, subject, text }) =>
    console.log(`\n--- Email to ${to}: ${subject}\n\n${text}---\n`),
  );
}

await import("../src/server.ts");
