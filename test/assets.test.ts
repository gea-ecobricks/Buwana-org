import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import { addVersion, serveAssets } from "../src/assets.ts";

test("files can be kept for good under their version, and for an hour without it", async (t) => {
  const html = '<img src="/assets/art/sun.svg"><p>"/assets/x"</p><a href="/account">';
  assert.equal(
    addVersion(html, "v-0123"),
    '<img src="/assets/v-0123/art/sun.svg"><p>"/assets/x"</p><a href="/account">',
  );
  assert.equal(addVersion(html, undefined), html);

  const server = express().use("/assets", serveAssets("v-0123")).listen(0);
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const get = async (path: string) => {
    const reply = await fetch(`http://127.0.0.1:${port}/assets/${path}`);
    await reply.arrayBuffer();
    return [reply.status, reply.headers.get("cache-control")];
  };
  assert.deepEqual(await get("v-0123/style.css"), [200, "public, max-age=31536000, immutable"]);
  // A page from before the last release still finds its pictures, but doesn't keep them for good.
  assert.deepEqual(await get("v-abcd/art/sun.svg"), [200, "public, max-age=3600"]);
  assert.deepEqual(await get("style.css"), [200, "public, max-age=3600"]);
  assert.equal((await get("v-0123/nothing.css"))[0], 404);
});
