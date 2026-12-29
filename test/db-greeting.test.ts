import assert from "node:assert/strict";
import { test } from "node:test";
import { parseGreeting } from "../scripts/db-greeting.ts";

function greeting(flags: number): Buffer {
  const capabilities = Buffer.alloc(2);
  capabilities.writeUInt16LE(flags);
  const body = Buffer.concat([
    Buffer.from("\x0a10.11.20-MariaDB\0"),
    Buffer.alloc(13),
    capabilities,
  ]);
  return Buffer.concat([Buffer.from([body.length, 0, 0, 0]), body]);
}

test("sees when a database offers encryption", () => {
  assert.deepEqual(parseGreeting(greeting(0xffff)), { version: "10.11.20-MariaDB", tls: true });
});

test("sees when a database doesn't offer encryption", () => {
  assert.equal(parseGreeting(greeting(0xf7ff)).tls, false);
});

test("reports a blocked computer", () => {
  const packet = Buffer.from("\x00\x00\x00\x00\xff\x6a\x04Host is not allowed", "latin1");
  assert.throws(() => parseGreeting(packet), /Host is not allowed/);
});
