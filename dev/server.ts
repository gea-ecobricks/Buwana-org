// Runs Buwana 2.0 on this computer, with the stand-in for 1.0's accounts API beside it.
// When ACCOUNTS_API_URL points elsewhere, such as at the real API, only Buwana 2.0 starts.
import { readAccountsApi } from "../src/config.ts";
import { startAccountsApi } from "./accounts-api.ts";

const { url, key } = readAccountsApi(process.env);
if (new URL(url).host === "localhost:3001") await startAccountsApi(key, 3001);

await import("../src/server.ts");
