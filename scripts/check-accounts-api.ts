// Tests the link to 1.0's accounts API, using the settings in .env. It changes nothing on 1.0.
import { createAccounts } from "../src/accounts.ts";
import { readAccountsApi } from "../src/config.ts";

const TRIES = 5;
const api = readAccountsApi(process.env);
const nobody = `check-${crypto.randomUUID()}`;
let failed = false;

async function check(name: string, run: () => Promise<string | undefined>) {
  const problem = await run().catch((error: Error) => error.message);
  if (problem) failed = true;
  console.log(problem ? `FAIL  ${name}: ${problem}` : `PASS  ${name}`);
}

console.log(`Checking ${api.url}\n`);
await check("A wrong key is refused", async () => {
  try {
    await createAccounts({ ...api, key: "a-wrong-key" }).findBySubject(nobody);
    return "it was accepted";
  } catch (error) {
    return (error as Error).message.endsWith("status 401") ? undefined : (error as Error).message;
  }
});

const times: number[] = [];
await check("Our key is accepted, and an unknown person isn't found", async () => {
  const accounts = createAccounts(api);
  for (let i = 0; i < TRIES; i++) {
    const start = performance.now();
    if (await accounts.findBySubject(nobody)) return "it found somebody";
    times.push(Math.round(performance.now() - start));
  }
  return undefined;
});
if (times.length) console.log(`\nTime for each question, in milliseconds: ${times.join(", ")}`);

console.log(failed ? "\nRESULT: the link isn't ready." : "\nRESULT: the link works.");
process.exitCode = failed ? 1 : 0;
