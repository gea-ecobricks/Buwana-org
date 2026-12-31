import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { listApps } from "../src/landing.ts";
import { LANGUAGES, textsIn } from "../src/language.ts";
import { checkLook, readTheme } from "../src/look.ts";
import { Browser, CALLBACK, startServer } from "./helpers.ts";

function authUrl(issuer: string, more: Record<string, string> = {}): URL {
  const url = new URL("/auth", issuer);
  url.search = new URLSearchParams({
    client_id: "server-app",
    redirect_uri: CALLBACK,
    response_type: "code",
    scope: "openid buwana:basic",
    ...more,
  }).toString();
  return url;
}

test("the look of the pages", async (t) => {
  const { issuer } = await startServer(t, "look_pages");

  await t.test("follows the device until a mode is known", async () => {
    const page = await new Browser(issuer).open(authUrl(issuer));
    assert.doesNotMatch(page.html, /data-theme/);
    assert.match(page.html, /media="\(prefers-color-scheme: dark\)"/);
  });

  await t.test("matches the mode an app sends, and keeps it for later pages", async () => {
    const browser = new Browser(issuer);
    const page = await browser.open(authUrl(issuer, { mode: "dark" }));
    assert.match(page.html, /<html lang="en" dir="ltr" data-theme="dark">/);
    assert.equal(browser.cookie("color_mode")?.maxAge, 31536000);
    const next = await browser.submit(page, "/login", { way: "code" });
    assert.match(next.html, /data-theme="dark"/);
  });

  await t.test("doesn't keep a mode that only came from the device", async () => {
    const browser = new Browser(issuer);
    await browser.open(authUrl(issuer, { mode: "dark", mode_source: "system" }));
    assert.equal(browser.cookie("color_mode")?.value, "dark");
    assert.equal(browser.cookie("color_mode")?.maxAge, undefined);
  });

  await t.test("ignores any other mode", async () => {
    const browser = new Browser(issuer);
    const page = await browser.open(authUrl(issuer, { mode: '"><script>' }));
    assert.equal(browser.cookie("color_mode"), undefined);
    assert.doesNotMatch(page.html, /data-theme/);
    assert.equal(readTheme("color_mode=blue"), undefined);
  });

  await t.test("shows an app's own images, and Buwana's where it has none", async () => {
    const page = await new Browser(issuer).open(authUrl(issuer));
    assert.match(page.html, /src="\/assets\/apps\/server-app\/wordmark\.svg" alt="Server App"/);
    assert.match(page.html, /src="\/assets\/art\/banner-day\.svg"/);
    assert.match(page.html, /Made up for tests/);
    assert.match(page.html, /href="https:\/\/app\.example\.org\/terms"/);
  });

  await t.test("explains Buwana's privacy, with the name of the app", async () => {
    const browser = new Browser(issuer);
    const page = await browser.open(authUrl(issuer));
    assert.match(page.html, /href="\/privacy\?app=server-app"/);
    for (const { code } of LANGUAGES) {
      const privacy = await browser.open(`/privacy?app=server-app&lang=${code}`);
      assert.equal(privacy.status, 200);
      assert.match(privacy.html, /Server App/);
      assert.doesNotMatch(privacy.html, /\{\w+\}|\sstyle=/);
    }
    const unknown = await browser.open("/privacy?app=%3Cscript%3E&lang=en");
    assert.equal(unknown.status, 200);
    assert.doesNotMatch(unknown.html, /<script>/);
  });

  await t.test("uses only files that exist, and nothing the browser would block", async () => {
    const login = await new Browser(issuer).open(authUrl(issuer));
    const landing = await new Browser(issuer).open("/");
    const html = login.html + landing.html;
    const style = await (await fetch(new URL("/assets/style.css", issuer))).text();
    const files = [
      ...[...html.matchAll(/(?:src|srcset|href)="\/assets\/([^"]+)"/g)].map((m) => m[1] ?? ""),
      ...[...style.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1] ?? ""),
    ].filter((file) => !file.startsWith("apps/"));
    assert.ok(files.length > 10);
    for (const file of files) {
      assert.ok(existsSync(join(import.meta.dirname, "../public", file)), `${file} is missing`);
    }
    assert.doesNotMatch(html, /<style|\sstyle=|\son[a-z]+=|<script(?! src="\/assets\/)/);
  });
});

test("the landing page lists every app, with links that a browser can open", async (t) => {
  const { issuer } = await startServer(t, "landing");
  const browser = new Browser(issuer);
  const { html, status } = await browser.open("/");
  assert.equal(status, 200);
  for (const app of listApps("en", textsIn("en"))) {
    assert.ok(html.includes(`<h2>${app.name}</h2>`), app.name);
    for (const link of [app.login, app.signUp]) {
      if (link) assert.equal(new URL(link).protocol, "https:");
    }
  }
  // Looking around must not start a login.
  assert.equal(browser.cookie("_interaction"), undefined);
});

test("refuses a look that the pages can't show", () => {
  checkLook(undefined);
  checkLook({ banner: "/assets/apps/a/banner.svg", slogan: "Hello" });
  assert.throws(() => checkLook({ banner: "https://example.org/banner.svg" }), /in \/assets\//);
  assert.throws(() => checkLook({ colour: "/assets/a" }), /Unknown part/);
  assert.throws(() => checkLook("blue"), /must be an object/);
});
