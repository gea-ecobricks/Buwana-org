import assert from "node:assert/strict";
import { test } from "node:test";
import { listApps } from "../src/landing.ts";
import { fillBold, fillLink, LANGUAGES, languageLinks, textsIn } from "../src/language.ts";
import { ALL_SCOPES, Browser, CALLBACK, codeIn, startServer, waitForEmail } from "./helpers.ts";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string"
      ? [[prefix + key, value] as [string, string]]
      : flatten(value, `${prefix}${key}.`),
  );
}
const holesIn = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

function authUrl(issuer: string, more: Record<string, string> = {}): URL {
  const url = new URL("/auth", issuer);
  url.search = new URLSearchParams({
    client_id: "server-app",
    redirect_uri: CALLBACK,
    response_type: "code",
    scope: ALL_SCOPES,
    prompt: "consent",
    ...more,
  }).toString();
  return url;
}

test("every language has the same texts, with the same holes to fill", () => {
  const english = flatten(textsIn("en"));
  for (const { code } of LANGUAGES) {
    const texts = flatten(textsIn(code));
    assert.deepEqual(
      texts.map(([key]) => key),
      english.map(([key]) => key),
      code,
    );
    texts.forEach(([key, text], i) => {
      assert.ok(text.trim(), `${code} ${key} is empty`);
      assert.deepEqual(holesIn(text), holesIn(english[i]?.[1] ?? ""), `${code} ${key}`);
    });
  }
});

test("nothing put in a text can add HTML to a page", () => {
  assert.equal(
    fillBold("<i>{name}</i>", { name: '<b>"{name}' }),
    '&#60;i&#62;<strong dir="auto">&#60;b&#62;&#34;{name}</strong>&#60;/i&#62;',
  );
  assert.match(fillLink("{link}", 'x"y', "<z>"), /href="x&#34;y".*>&#60;z&#62;</);
  const links = languageLinks('/a?x="><script>&lang=en');
  assert.ok(links.every(({ href }) => /^\/a\?x=[^"<>]+&lang=[a-z]{2}$/.test(href)));
});

test("the language of the pages", async (t) => {
  const { issuer, emails, db } = await startServer(t, "language");
  const languageOf = (html: string) => /<html lang="(\w+)"/.exec(html)?.[1];
  const landingFor = async (header: string) => {
    const reply = await fetch(issuer, { headers: { "accept-language": header } });
    return languageOf(await reply.text());
  };

  await t.test("follows the browser until one is chosen, or else is English", async () => {
    assert.equal(await landingFor("id-ID,id;q=0.9,en;q=0.8"), "id");
    assert.equal(await landingFor("zh-CN"), "zh");
    assert.equal(await landingFor("sv, de;q=0.5, en;q=0.3"), "de");
    assert.equal(await landingFor("sv"), "en");
    assert.equal(await landingFor("*"), "en");
  });

  await t.test("is the one an app asks for, and stays for later pages", async () => {
    const requests: Record<string, string>[] = [{ lang: "fr" }, { ui_locales: "sv fr-CA es" }];
    for (const asked of requests) {
      const browser = new Browser(issuer);
      const page = await browser.open(authUrl(issuer, asked));
      assert.equal(languageOf(page.html), "fr");
      assert.equal(browser.cookie("language")?.maxAge, 31536000);
      assert.equal(languageOf((await browser.open("/")).html), "fr");
    }
  });

  await t.test("ignores a language Buwana doesn't have", async () => {
    const browser = new Browser(issuer);
    const page = await browser.open(authUrl(issuer, { lang: '"><script>' }));
    assert.equal(languageOf(page.html), "en");
    assert.equal(browser.cookie("language"), undefined);
  });

  await t.test("the menu leads to the same page, in every language", async () => {
    const browser = new Browser(issuer);
    const start = await browser.open(authUrl(issuer));
    for (const { code } of LANGUAGES) {
      const link = new RegExp(`href="([^"]+)" lang="${code}"`).exec(start.html)?.[1];
      assert.ok(link);
      const page = await browser.open(link);
      assert.equal(page.url.pathname, start.url.pathname);
      assert.equal(languageOf(page.html), code);
      assert.ok(page.html.includes(textsIn(code).welcomeBack), code);
      assert.equal(page.html.includes('dir="rtl"'), code === "ar");
    }
  });

  await t.test("every page and email of a login can be shown in every language", async () => {
    for (const { code } of LANGUAGES) {
      const texts = textsIn(code);
      const browser = new Browser(issuer);
      const login = await browser.open(authUrl(issuer, { lang: code }));
      const refused = await browser.submit(login, "/login", { email: "x@y.z", password: "wrong" });
      const ask = await browser.submit(login, "/login", { way: "code" });
      emails.length = 0;
      // Otherwise the limit on codes would stop the later languages.
      await db.query("DELETE FROM email_codes_tb");
      const sent = await browser.submit(ask, "/code", { email: "maya@example.org" });
      const email = await waitForEmail(emails, 1);
      assert.equal(email.subject, texts.loginEmailSubject);
      const wrong = await browser.submit(sent, "/check-code", { code: "wrong" });
      const consent = await browser.submit(wrong, "/check-code", { code: codeIn(email) });
      const landing = await browser.open("/");
      const lost = await browser.open("/interaction/unknown");
      const pages = { login, refused, ask, sent, wrong, consent, landing, lost };
      for (const [name, { html }] of Object.entries(pages)) {
        assert.equal(languageOf(html), code, name);
        assert.doesNotMatch(html, /\{\w+\}|undefined|\[object/, `${code} ${name}`);
      }
      assert.ok(consent.html.includes(texts.noThanks));
      assert.ok(consent.html.includes(texts.permissions.offline_access.replaceAll("'", "&#39;")));
    }
  });

  await t.test("can be changed on the page for a new password, without a new code", async () => {
    const browser = new Browser(issuer);
    const login = await browser.open(authUrl(issuer));
    emails.length = 0;
    await db.query("DELETE FROM email_codes_tb");
    const sent = await browser.submit(login, "/login", { way: "code", email: "maya@example.org" });
    const asked = sent.url.pathname.replace(/\/code$/, "");
    assert.equal((await browser.open(`${asked}/new-password`)).url.pathname, asked);
    const reset = await browser.open(`${asked}/reset`, { email: "maya@example.org" });
    await waitForEmail(emails, 2);
    const resetEmail = emails.find(({ subject }) => subject === textsIn("en").resetEmailSubject);
    assert.ok(resetEmail);
    const page = await browser.submit(reset, "/check-code", { code: codeIn(resetEmail) });
    const link = /href="([^"]+)" lang="es"/.exec(page.html)?.[1] ?? "";
    const spanish = await browser.open(link);
    assert.ok(spanish.html.includes(textsIn("es").chooseNewPassword));
    assert.match(spanish.html, /action="[^"]+\/new-password"/);
  });
});

test("the landing page leads to 1.0's pages in the same language", () => {
  const app = listApps("id", textsIn("id")).find(({ name }) => name === "EarthCal");
  assert.match(app?.login ?? "", /^https:\/\/buwana\.ecobricks\.org\/id\/login\.php\?app=ecal_/);
});
