import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { Pool, RowDataPacket } from "mysql2/promise";
import * as oidc from "openid-client";
import { TEST_PASSWORD } from "../dev/accounts-api.ts";
import { ALL_SCOPES, Browser, CALLBACK, startServer } from "./helpers.ts";

const MAYA = { email: "maya@example.org", password: TEST_PASSWORD };
const BUDI = { email: "budi@example.org", password: TEST_PASSWORD };
const SERVER_APP = { id: "server-app", secret: "a-made-up-secret-for-tests-only" };
const BROWSER_APP = { id: "browser-app", secret: undefined };

describe("logging in", () => {
  let issuer: string;
  let db: Pool;
  const cleanups: (() => unknown)[] = [];
  before(async () => {
    ({ issuer, db } = await startServer(
      { after: (fn) => cleanups.push(fn as () => unknown) },
      "login",
    ));
  });
  after(async () => {
    for (const cleanup of cleanups) await cleanup();
  });

  function discover(app: { id: string; secret: string | undefined }) {
    return oidc.discovery(
      new URL(issuer),
      app.id,
      app.secret ? { id_token_signed_response_alg: "ML-DSA-65" } : undefined,
      app.secret ? oidc.ClientSecretBasic(app.secret) : oidc.None(),
      { execute: [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks] },
    );
  }

  /** An app starting a login, using an ordinary OpenID Connect library. */
  async function startLogin(app: { id: string; secret: string | undefined }, scope: string) {
    const config = await discover(app);
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: CALLBACK,
      scope,
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      ...(scope.includes("offline_access") && { prompt: "consent" }),
    });
    const finish = (callback: URL) =>
      oidc.authorizationCodeGrant(config, callback, {
        pkceCodeVerifier: verifier,
        expectedState: state,
        expectedNonce: nonce,
        idTokenExpected: true,
      });
    return { config, url, finish };
  }

  async function logIn(
    app: { id: string; secret: string | undefined },
    person: typeof MAYA,
    scope: string,
    browser = new Browser(issuer),
  ) {
    const login = await startLogin(app, scope);
    const consent = await browser.submit(await browser.open(login.url), "/login", person);
    assert.match(consent.html, /will be able to/);
    const callback = await browser.submit(consent, "/connect");
    assert.equal(callback.url.origin, new URL(CALLBACK).origin);
    const tokens = await login.finish(callback.url);
    const claims = tokens.claims();
    assert.ok(claims);
    return { ...login, browser, callback: callback.url, tokens, claims };
  }

  test("gives an app with a secret the details 1.0 sends, signed with ML-DSA-65", async () => {
    const { config, tokens, claims } = await logIn(SERVER_APP, MAYA, ALL_SCOPES);
    const header = JSON.parse(
      Buffer.from(tokens.id_token?.split(".")[0] ?? "", "base64url").toString(),
    );
    assert.equal(header.alg, "ML-DSA-65");
    assert.equal(claims.exp - claims.iat, 600);
    assert.equal(tokens.expires_in, 1800);

    const expected = {
      sub: "7d9f3c1e-made-up-open-id",
      buwana_id: 101,
      email: "maya@example.org",
      given_name: "Maya",
      "buwana:earthlingEmoji": "🐢",
      family_name: "Test",
      last_name: "Test",
      created_at: "2025-06-01 08:30:00",
      role: "user",
      language: "English",
      country: "Philippines",
      birth_date: "1990-02-03",
      zoneinfo: "Etc/GMT",
      community_id: 7,
      brikcoin_balance: 12.5,
      "buwana:community": "Test Village",
      continent: "Asia",
      location_full: "Test Town, Philippines",
      location_watershed: "Test River",
      watershed_name: "Test River",
      watershed_id: 3,
      color_mode: "dark",
      idauth: "none",
      account_type: "member",
    };
    const about = (all: object) =>
      Object.fromEntries(
        Object.entries(all).filter(
          ([name]) => !["iss", "aud", "exp", "iat", "nonce", "at_hash", "sid"].includes(name),
        ),
      );
    assert.deepEqual(about(claims), expected);
    const userinfo = await oidc.fetchUserInfo(config, tokens.access_token, claims.sub);
    assert.deepEqual(about(userinfo), expected);
  });

  test("gives an app without a secret only what it asked for, signed with ES256", async () => {
    const { claims, tokens } = await logIn(BROWSER_APP, BUDI, "openid buwana:basic");
    assert.equal(claims.sub, "buwana_102");
    assert.equal(claims.buwana_id, 102);
    assert.equal(claims.idauth, "none");
    assert.equal(claims["buwana:earthlingEmoji"], "🌏");
    assert.equal(claims.country, undefined);
    assert.equal(tokens.refresh_token, undefined);
  });

  test("refuses permissions the app isn't registered for", async () => {
    const { url } = await startLogin(BROWSER_APP, "openid buwana:profile");
    const { url: callback } = await new Browser(issuer).open(url);
    assert.equal(callback.searchParams.get("error"), "invalid_scope");
  });

  test("ignores permissions Buwana doesn't know, as 1.0 does", async () => {
    const { claims } = await logIn(BROWSER_APP, BUDI, "openid email profile buwana:basic");
    assert.equal(claims.sub, "buwana_102");
    assert.equal(claims.email, "budi@example.org");
  });

  test("refuses an app without a secret that skips PKCE", async () => {
    const { url } = await startLogin(BROWSER_APP, "openid");
    url.searchParams.delete("code_challenge");
    url.searchParams.delete("code_challenge_method");
    const { url: callback } = await new Browser(issuer).open(url);
    assert.equal(callback.searchParams.get("error"), "invalid_request");
  });

  test("never sends a person to an address the app didn't register", async () => {
    const { url } = await startLogin(BROWSER_APP, "openid");
    url.searchParams.set("redirect_uri", "http://localhost:4000/elsewhere");
    const page = await new Browser(issuer).open(url);
    assert.equal(page.status, 400);
    assert.match(page.html, /Something went wrong/);
  });

  test("tells the app nothing about a person who says no thanks", async () => {
    const browser = new Browser(issuer);
    const { url } = await startLogin(BROWSER_APP, "openid buwana:basic");
    const consent = await browser.submit(await browser.open(url), "/login", MAYA);
    const { url: callback } = await browser.submit(consent, "/exit");
    assert.deepEqual([...callback.searchParams.keys()].sort(), [
      "error",
      "error_description",
      "iss",
      "state",
    ]);
    assert.equal(callback.searchParams.get("error"), "access_denied");
  });

  test("replies the same way to a wrong password and an unknown person", async () => {
    const replies = [];
    for (const person of [
      { ...BUDI, password: "wrong" },
      { email: "nobody@example.org", password: "wrong" },
    ]) {
      const browser = new Browser(issuer);
      const { url } = await startLogin(BROWSER_APP, "openid");
      const page = await browser.submit(await browser.open(url), "/login", person);
      replies.push([
        page.status,
        page.html.replaceAll(person.email, "").replace(/interaction\/[\w-]+/g, ""),
      ]);
    }
    assert.equal(replies[0]?.[0], 401);
    assert.deepEqual(replies[0], replies[1]);
  });

  test("a code works once, and using it again cancels the tokens it gave", async () => {
    const { config, callback, finish, tokens, claims } = await logIn(SERVER_APP, MAYA, "openid");
    await assert.rejects(finish(callback), { error: "invalid_grant" });
    await assert.rejects(oidc.fetchUserInfo(config, tokens.access_token, claims.sub));
  });

  test("replaces the refresh token at each use, and cancels the login if one is reused", async () => {
    const { config, tokens, claims } = await logIn(BROWSER_APP, MAYA, "openid offline_access");
    const first = tokens.refresh_token ?? "";
    const next = await oidc.refreshTokenGrant(config, first);
    assert.ok(next.refresh_token && next.refresh_token !== first);
    assert.equal(next.claims()?.sub, claims.sub);
    await oidc.fetchUserInfo(config, next.access_token, claims.sub);

    await assert.rejects(oidc.refreshTokenGrant(config, first), { error: "invalid_grant" });
    await assert.rejects(oidc.refreshTokenGrant(config, next.refresh_token), {
      error: "invalid_grant",
    });
  });

  test("only one of two simultaneous uses of a refresh token succeeds", async () => {
    const { config, tokens } = await logIn(BROWSER_APP, MAYA, "openid offline_access");
    const token = tokens.refresh_token ?? "";
    const results = await Promise.allSettled([
      oidc.refreshTokenGrant(config, token),
      oidc.refreshTokenGrant(config, token),
    ]);
    assert.ok(results.filter(({ status }) => status === "fulfilled").length <= 1);
  });

  test("a cancelled token stops working", async () => {
    const { config, tokens, claims } = await logIn(SERVER_APP, MAYA, "openid");
    await oidc.fetchUserInfo(config, tokens.access_token, claims.sub);
    await oidc.tokenRevocation(config, tokens.access_token);
    await assert.rejects(oidc.fetchUserInfo(config, tokens.access_token, claims.sub));
  });

  test("logging out ends the session and its tokens", async () => {
    const { config, browser, tokens, claims } = await logIn(SERVER_APP, MAYA, "openid");
    const page = await browser.open(
      oidc.buildEndSessionUrl(config, {
        id_token_hint: tokens.id_token ?? "",
        post_logout_redirect_uri: "http://localhost:4000/goodbye",
      }),
    );
    const xsrf = /name="xsrf" value="([^"]+)"/.exec(page.html)?.[1] ?? "";
    const { url } = await browser.submit(page, "/confirm", { xsrf, logout: "yes" });
    assert.equal(url.href, "http://localhost:4000/goodbye");
    await assert.rejects(oidc.fetchUserInfo(config, tokens.access_token, claims.sub));

    const again = await browser.open((await startLogin(SERVER_APP, "openid")).url);
    assert.match(again.html, /Log in to Server App/);
  });

  test("a second login in the same browser needs no password", async () => {
    const { browser } = await logIn(SERVER_APP, MAYA, "openid");
    const { url, finish } = await startLogin(SERVER_APP, "openid");
    const { url: callback } = await browser.open(url);
    assert.equal((await finish(callback)).claims()?.sub, "7d9f3c1e-made-up-open-id");
  });

  test("agreeing again starts a new year", async () => {
    const { browser } = await logIn(BROWSER_APP, MAYA, "openid offline_access");
    const now = Math.floor(Date.now() / 1000);
    const soon = now + 3600;
    await db.query(
      `UPDATE oidc_records_tb SET expires_at = ?, payload = JSON_SET(payload, '$.exp', ?)
        WHERE model = 'Grant'`,
      [soon, soon],
    );

    const { url, finish } = await startLogin(BROWSER_APP, "openid offline_access");
    const { url: callback } = await browser.submit(await browser.open(url), "/connect");
    await finish(callback);
    const [rows] = await db.query<RowDataPacket[]>(
      "SELECT MAX(expires_at) AS latest FROM oidc_records_tb WHERE model = 'Grant'",
    );
    assert.ok(rows[0]?.latest >= now + 365 * 24 * 60 * 60);
  });

  test("another browser can't take over a login in progress", async () => {
    const { url } = await startLogin(BROWSER_APP, "openid");
    const page = await new Browser(issuer).open(url);
    const stolen = await new Browser(issuer).submit(page, "/login", MAYA);
    assert.equal(stolen.status, 400);
    assert.match(stolen.html, /This login has ended/);
  });

  test("keeps no usable token in the database", async () => {
    const { tokens } = await logIn(BROWSER_APP, MAYA, "openid offline_access");
    const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM oidc_records_tb");
    const everything = JSON.stringify(rows);
    assert.ok(rows.length > 0);
    assert.ok(!everything.includes(tokens.access_token));
    assert.ok(!everything.includes(tokens.refresh_token ?? ""));
  });
});
