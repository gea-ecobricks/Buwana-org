import { createHmac } from "node:crypto";

/** The Earthen newsletters, which run on Ghost at earthen.io. */
export type NewslettersApi = {
  /** Such as https://earthen.io/ghost/api/admin */
  url: string;
  /** `<id>:<secret>`, from one of Ghost's custom integrations. It opens the whole site. */
  key: string;
};

export type Newsletter = {
  id: string;
  slug: string;
  name: string;
  description: string;
  sender: string;
};

export type Newsletters = {
  /** The newsletters to choose from, and which of them this person gets. */
  offer(email: string): Promise<{ newsletters: Newsletter[]; chosen: string[] }>;
  /** Makes these the ones the person gets. Others that they couldn't choose from stay as they are. */
  choose(email: string, name: string, chosen: string[]): Promise<void>;
};

type Member = { id: string; newsletters?: { id: string }[] };

const TIMEOUT = 5000;
const LIST_LIFE = 10 * 60 * 1000;

/** Ghost wants a new token, signed with the key, that lasts at most 5 minutes. */
function tokenFrom(key: string): string {
  const [id = "", secret = ""] = key.split(":");
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const start = `${encode({ alg: "HS256", kid: id, typ: "JWT" })}.${encode({ iat: now, exp: now + 240, aud: "/admin/" })}`;
  const signature = createHmac("sha256", Buffer.from(secret, "hex")).update(start);
  return `${start}.${signature.digest("base64url")}`;
}

export function createNewsletters(api: NewslettersApi): Newsletters {
  let list: { newsletters: Newsletter[]; until: number } | undefined;

  // Errors here end up in the log, so they must never quote the address, which can hold an email.
  async function ask<T>(method: "GET" | "POST" | "PUT", path: string, body?: object): Promise<T> {
    let status: number;
    let reply: string;
    try {
      const response = await fetch(`${api.url}${path}`, {
        method,
        headers: {
          authorization: `Ghost ${tokenFrom(api.key)}`,
          "accept-version": "v5.0",
          ...(body && { "content-type": "application/json" }),
        },
        ...(body && { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT),
      });
      status = response.status;
      reply = await response.text();
    } catch (error) {
      const { name, cause } = error as { name: string; cause?: { code?: string } };
      throw new Error(`Can't reach the newsletters: ${cause?.code ?? name}`);
    }
    if (status < 200 || status > 299) throw new Error(`The newsletters replied with ${status}`);
    try {
      return JSON.parse(reply) as T;
    } catch {
      throw new Error("The newsletters sent an unexpected reply");
    }
  }

  async function listAll(): Promise<Newsletter[]> {
    if (list && list.until > Date.now()) return list.newsletters;
    type Reply = { newsletters: Record<string, string | null>[] };
    const reply = await ask<Reply>("GET", "/newsletters/?filter=status:active&limit=50");
    const newsletters = reply.newsletters.map((one) => ({
      id: one.id ?? "",
      slug: one.slug ?? "",
      name: one.name ?? "",
      description: one.description ?? "",
      sender: one.sender_name ?? "",
    }));
    list = { newsletters, until: Date.now() + LIST_LIFE };
    return newsletters;
  }

  async function find(email: string): Promise<Member | undefined> {
    // In Ghost's filters, text goes in single quotes, and an email may contain one.
    const filter = `email:'${email.replace(/[\\']/g, "\\$&")}'`;
    const query = new URLSearchParams({ filter, include: "newsletters", limit: "1" });
    return (await ask<{ members: Member[] }>("GET", `/members/?${query}`)).members[0];
  }

  return {
    async offer(email) {
      const [newsletters, member] = await Promise.all([listAll(), find(email)]);
      return { newsletters, chosen: (member?.newsletters ?? []).map(({ id }) => id) };
    },

    async choose(email, name, wanted) {
      const [newsletters, member] = await Promise.all([listAll(), find(email)]);
      const offered = newsletters.map(({ id }) => id);
      const before = (member?.newsletters ?? []).map(({ id }) => id);
      const after = [
        ...before.filter((id) => !offered.includes(id)),
        ...offered.filter((id) => wanted.includes(id)),
      ];
      if (after.length === before.length && after.every((id) => before.includes(id))) return;
      const chosen = { newsletters: after.map((id) => ({ id })) };
      if (member) await ask("PUT", `/members/${member.id}/`, { members: [chosen] });
      else await ask("POST", "/members/", { members: [{ email, name, ...chosen }] });
    },
  };
}
