import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";

export type Email = { to: string; subject: string; text: string };

/** Stands in for Mailgun, for development and tests. It hands over each email instead of sending it. */
export async function startEmailApi(
  key: string,
  port: number,
  receive: (email: Email) => void,
): Promise<{ server: Server; url: string }> {
  const authorization = `Basic ${Buffer.from(`api:${key}`).toString("base64")}`;
  const server = createServer(async (req, res) => {
    const form = new URLSearchParams(await text(req));
    if (req.headers.authorization !== authorization) {
      res.writeHead(401).end();
      return;
    }
    const field = (name: string) => form.get(name) ?? "";
    receive({ to: field("to"), subject: field("subject"), text: field("text") });
    res.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const { port: actual } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${actual}/messages` };
}
