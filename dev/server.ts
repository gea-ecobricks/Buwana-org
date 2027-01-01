// Runs Buwana 2.0 on this computer, with stand-ins for 1.0's accounts API, Mailgun and the
// newsletters beside it.
// A stand-in only starts when its address in .env is the local one.
import { readAccountsApi, readEmailApi } from "../src/config.ts";
import { startAccountsApi } from "./accounts-api.ts";
import { startEmailApi } from "./email-api.ts";
import { startNewslettersApi } from "./newsletters-api.ts";
import { createTestApp, type ReceivedEmail } from "./test-app.ts";
import { TEST_APP_PORT, testAppAddress } from "./test-apps.ts";

const { url, key } = readAccountsApi(process.env);
const madeUp = new URL(url).host === "localhost:3301";
if (madeUp) await startAccountsApi(key, 3301);

const email = readEmailApi(process.env);
if (new URL(email.url).host === "localhost:3302") {
  const received: ReceivedEmail[] = [];
  await startEmailApi(email.key, 3302, (one) => {
    // Its page shows these to anyone, so it leaves out what someone sends to a real address.
    if (one.to.endsWith("@example.org")) received.unshift({ ...one, at: new Date() });
    received.length = Math.min(received.length, 20);
    console.log(`\n--- Email to ${one.to}: ${one.subject}\n\n${one.text}---\n`);
  });

  // It shows these emails to anyone, so only made-up people may get them.
  const { ISSUER: issuer = "" } = process.env;
  if (madeUp) {
    createTestApp(issuer, received).listen(TEST_APP_PORT, "127.0.0.1", (error) => {
      if (error) throw error;
      console.log(`Try it at ${testAppAddress(issuer)}/`);
    });
  }
}

// The test copy's settings don't mention newsletters, so this sets them.
if (madeUp && !process.env.NEWSLETTERS_API_URL) {
  process.env.NEWSLETTERS_API_URL = (await startNewslettersApi(3304)).url;
}

await import("../src/server.ts");
