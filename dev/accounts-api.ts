import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { type Account, isGoodPassword, subjectOf } from "../src/accounts.ts";
import { isCountry, isEarthling, isSpoken } from "../src/lists.ts";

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

/** 1.0 replies with the English names. */
const COUNTRY_NAMES = new Intl.DisplayNames("en", { type: "region" });
const LANGUAGE_NAMES = new Intl.DisplayNames("en", { type: "language" });

/** Forgotten when the stand-in stops, like the people who sign up. */
type Passwords = Map<number, string>;

function answer(
  question: Record<string, unknown>,
  people: Account[],
  passwords: Passwords,
): Account | null | undefined {
  if (question.action === "find") {
    return people.find((person) => subjectOf(person) === question.subject) ?? null;
  }
  if (question.action === "log_in") {
    const person = people.find(({ email }) => email === question.credential);
    const password = (person && passwords.get(person.buwanaId)) ?? TEST_PASSWORD;
    return (question.password === password && person) || null;
  }
  if (question.action === "find_by_email") {
    const email = String(question.credential).toLowerCase();
    return people.find((person) => person.email === email) ?? null;
  }
  if (question.action === "set_password") {
    const password = String(question.password);
    if (!isGoodPassword(password)) return undefined;
    const person = people.find((one) => subjectOf(one) === question.subject);
    if (person) passwords.set(person.buwanaId, password);
    return person ?? null;
  }
  if (question.action === "save_profile") {
    const [emoji, country, language] = [question.emoji, question.country, question.language].map(
      String,
    ) as [string, string, string];
    if (!isEarthling(emoji) || !isCountry(country) || !isSpoken(language)) return undefined;
    const person = people.find((one) => subjectOf(one) === question.subject);
    if (!person) return null;
    person.emoji = emoji;
    person.country = COUNTRY_NAMES.of(country) ?? null;
    person.language = LANGUAGE_NAMES.of(language) ?? null;
    return person;
  }
  if (question.action === "sign_up") {
    const { firstName, lastName, language } = question;
    const email = String(question.email).toLowerCase();
    const password = String(question.password);
    if (!firstName || !question.email || !isGoodPassword(password)) return undefined;
    if (people.some((person) => person.email === email)) return null;
    const buwanaId = Math.max(...people.map((person) => person.buwanaId)) + 1;
    const person: Account = {
      ...NOBODY_IN_PARTICULAR,
      buwanaId,
      openId: `buwana_${buwanaId}`,
      email,
      firstName: String(firstName),
      lastName: String(lastName) || null,
      role: "ecobricker",
      createdAt: new Date().toISOString().slice(0, 19).replace("T", " "),
      language: LANGUAGE_NAMES.of(String(language)) ?? null,
    };
    people.push(person);
    passwords.set(buwanaId, password);
    return person;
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
  const people = PEOPLE.map((person) => ({ ...person }));
  const server = createServer(async (req, res) => {
    const reply = (status: number, body: object) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.headers["x-buwana-key"] !== key) return reply(401, { error: "not_allowed" });
    const account = answer((await json(req)) as Record<string, unknown>, people, passwords);
    if (account === undefined) return reply(400, { error: "invalid_request" });
    reply(200, { account });
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const { port: actual } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${actual}/api/buwana2_accounts.php` };
}
