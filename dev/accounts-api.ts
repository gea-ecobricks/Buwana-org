import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { type Account, isGoodPassword, subjectOf } from "../src/accounts.ts";

export const TEST_PASSWORD = "made-up-password";

const NOBODY_IN_PARTICULAR: Omit<Account, "buwanaId" | "firstName" | "email"> = {
  openId: null,
  lastName: null,
  emoji: null,
  colorMode: "light",
  createdAt: null,
  role: "user",
  geaStatus: "null",
  profilePic: "null",
  birthDate: null,
  timeZone: "Etc/GMT",
  brikcoinBalance: "0.00000",
  connectedAppIds: null,
  language: "English",
  country: null,
  continent: null,
  communityId: null,
  community: null,
  locationFull: null,
  locationWatershed: null,
  watershedId: null,
  watershed: null,
};

/** The same made-up people as tests/accounts_api/people.sql in the Buwana 1.0 repository. */
const PEOPLE: Account[] = [
  {
    ...NOBODY_IN_PARTICULAR,
    buwanaId: 101,
    openId: "7d9f3c1e-made-up-open-id",
    email: "maya@example.org",
    firstName: "Maya",
    lastName: "Test",
    emoji: "🐢",
    colorMode: "dark",
    createdAt: "2025-06-01 08:30:00",
    birthDate: "1990-02-03",
    brikcoinBalance: "12.50000",
    country: "Philippines",
    continent: "Asia",
    communityId: 7,
    community: "Test Village",
    locationFull: "Test Town, Philippines",
    locationWatershed: "Test River",
    watershedId: 3,
    watershed: "Test River",
  },
  // An older account, which 1.0 knows as buwana_102.
  { ...NOBODY_IN_PARTICULAR, buwanaId: 102, firstName: "Budi", email: "budi@example.org" },
];

/** Forgotten when the stand-in stops. */
type Passwords = Map<number, string>;

function answer(
  question: Record<string, unknown>,
  passwords: Passwords,
): Account | null | undefined {
  if (question.action === "find") {
    return PEOPLE.find((person) => subjectOf(person) === question.subject) ?? null;
  }
  if (question.action === "log_in") {
    const person = PEOPLE.find(({ email }) => email === question.credential);
    const password = (person && passwords.get(person.buwanaId)) ?? TEST_PASSWORD;
    return (question.password === password && person) || null;
  }
  if (question.action === "find_by_email") {
    const email = String(question.credential).toLowerCase();
    return PEOPLE.find((person) => person.email === email) ?? null;
  }
  if (question.action === "set_password") {
    const password = String(question.password);
    if (!isGoodPassword(password)) return undefined;
    const person = PEOPLE.find((one) => subjectOf(one) === question.subject);
    if (person) passwords.set(person.buwanaId, password);
    return person ?? null;
  }
  return undefined;
}

/**
 * Stands in for 1.0's accounts API, for development and tests. It doesn't limit wrong passwords;
 * the real one does, and is tested in the Buwana 1.0 repository.
 */
export async function startAccountsApi(
  key: string,
  port: number,
): Promise<{ server: Server; url: string }> {
  const passwords: Passwords = new Map();
  const server = createServer(async (req, res) => {
    const reply = (status: number, body: object) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.headers["x-buwana-key"] !== key) return reply(401, { error: "not_allowed" });
    const account = answer((await json(req)) as Record<string, unknown>, passwords);
    if (account === undefined) return reply(400, { error: "invalid_request" });
    reply(200, { account });
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const { port: actual } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${actual}/api/buwana2_accounts.php` };
}
