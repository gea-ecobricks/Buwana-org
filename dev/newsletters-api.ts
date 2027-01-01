import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";

/** The slugs are Earthen's own, so that the pages show the right pictures. The rest is made up. */
const NEWSLETTERS = [
  ["default-newsletter", "Earthen", "News from the world of regenerative technology."],
  ["gobrik-news-updates", "GoBrik News", "What's new on GoBrik."],
  ["gea-trainers", "GEA Trainers", "For ecobrick trainers around the world."],
  ["gea-trainer-newsletter-indonesian", "Pelatih GEA", "Untuk para pelatih ecobrick di Indonesia."],
  ["updates-by-russell", "Ayyew", "Updates and essays."],
].map(([slug = "", name, description], i) => ({
  id: `made-up-${i + 1}`,
  slug,
  name,
  description,
  sender_name: "Earthen",
  status: "active",
}));

type Member = { id: string; email: string; name?: string; newsletters: { id: string }[] };

/** Stands in for Ghost at earthen.io, for development and tests. It forgets everyone when it stops. */
export async function startNewslettersApi(
  port: number,
): Promise<{ server: Server; url: string; members: Member[] }> {
  const members: Member[] = [];
  const server = createServer(async (req, res) => {
    const reply = (status: number, body: object) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (!/^Ghost [\w-]+\.[\w-]+\.[\w-]+$/.test(req.headers.authorization ?? "")) {
      return reply(401, {});
    }
    const { pathname, searchParams } = new URL(req.url ?? "/", "http://localhost");
    if (pathname === "/newsletters/") return reply(200, { newsletters: NEWSLETTERS });
    if (req.method === "GET") {
      const email = /^email:'(.*)'$/.exec(searchParams.get("filter") ?? "")?.[1];
      const wanted = email?.replace(/\\(.)/g, "$1");
      return reply(200, { members: members.filter((member) => member.email === wanted) });
    }
    const [change] = ((await json(req)) as { members: Member[] }).members;
    if (!change) return reply(422, {});
    if (req.method === "POST") {
      if (members.some(({ email }) => email === change.email)) return reply(422, {});
      const member = { ...change, id: String(members.length + 1) };
      members.push(member);
      return reply(201, { members: [member] });
    }
    const member = members.find(({ id }) => pathname === `/members/${id}/`);
    if (!member) return reply(404, {});
    member.newsletters = change.newsletters;
    reply(200, { members: [member] });
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const { port: actual } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${actual}`, members };
}
