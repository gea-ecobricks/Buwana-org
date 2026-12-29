import net from "node:net";

const CLIENT_SSL = 0x0800;

export type Greeting = { version: string; tls: boolean };

/** Reads the first packet a MySQL or MariaDB server sends, before any login. */
export function parseGreeting(packet: Buffer): Greeting {
  const body = packet.subarray(4);
  if (body[0] === 0xff) {
    throw new Error(`The database refused this computer: ${body.subarray(3).toString()}`);
  }
  const end = body.indexOf(0, 1);
  // After the version: thread id (4), auth data (8), filler (1), capabilities (2).
  const flags = end + 1 + 13;
  if (body[0] !== 10 || end < 0 || body.length < flags + 2) {
    throw new Error("The reply isn't from a MySQL or MariaDB server");
  }
  return {
    version: body.subarray(1, end).toString(),
    tls: (body.readUInt16LE(flags) & CLIENT_SSL) !== 0,
  };
}

export function readGreeting(host: string, port: number, timeoutMs = 10_000): Promise<Greeting> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    let data = Buffer.alloc(0);
    const fail = (error: Error) => {
      socket.destroy();
      reject(error);
    };
    socket.setTimeout(timeoutMs, () => fail(new Error("No reply in time")));
    socket.on("error", fail);
    socket.on("close", () => reject(new Error("The connection closed without a greeting")));
    socket.on("data", (chunk: Buffer) => {
      data = Buffer.concat([data, chunk]);
      if (data.length < 4 || data.length < 4 + data.readUIntLE(0, 3)) return;
      try {
        resolve(parseGreeting(data));
        socket.destroy();
      } catch (error) {
        fail(error as Error);
      }
    });
  });
}
