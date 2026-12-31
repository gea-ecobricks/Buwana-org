import { randomBytes } from "node:crypto";
import { join } from "node:path";
import ejs from "ejs";
import express, { type NextFunction, type Request, type Response } from "express";
import * as oidc from "openid-client";
import { LANGUAGES } from "../src/language.ts";
import type { Email } from "./email-api.ts";
import {
  TEST_APP_PATH,
  TEST_APPS,
  TEST_SCOPES,
  type TestApp,
  testAppAddress,
} from "./test-apps.ts";

/** What one browser is doing. Kept in memory, and forgotten when the server restarts. */
type Visit = {
  asked?: { app: TestApp; verifier: string; state: string; nonce: string } | undefined;
  logins: Map<string, { claims: Record<string, unknown>; idToken: string }>;
  problem?: string | undefined;
};
const MAX_VISITS = 500;
const COOKIE = "test_app";

export type ReceivedEmail = Email & { at: Date };

/**
 * Two made-up apps for trying Buwana in a browser, and the emails to the made-up people. Anyone can
 * open these pages, so they must never run beside real accounts.
 */
export function createTestApp(
  issuer: string,
  emails: ReceivedEmail[],
  address = testAppAddress(issuer),
): express.Express {
  const secure = issuer.startsWith("https:");
  const visits = new Map<string, Visit>();
  const configs = new Map<string, Promise<oidc.Configuration>>();

  /** Asks Buwana for its addresses once for each app, or again if that failed. */
  function configOf(app: TestApp): Promise<oidc.Configuration> {
    const known = configs.get(app.id);
    if (known) return known;
    const config = oidc.discovery(
      new URL(issuer),
      app.id,
      { id_token_signed_response_alg: app.signedWith },
      oidc.None(),
      {
        execute: [oidc.enableNonRepudiationChecks, ...(secure ? [] : [oidc.allowInsecureRequests])],
      },
    );
    configs.set(app.id, config);
    config.catch(() => configs.delete(app.id));
    return config;
  }

  function visitOf(req: Request, res: Response): Visit {
    const cookie = req.headers.cookie
      ?.split("; ")
      .find((pair) => pair.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1);
    const known = cookie && visits.get(cookie);
    if (known) return known;
    const id = randomBytes(24).toString("base64url");
    const visit: Visit = { logins: new Map() };
    visits.set(id, visit);
    const oldest = visits.keys().next().value;
    if (visits.size > MAX_VISITS && oldest) visits.delete(oldest);
    res.cookie(COOKIE, id, { httpOnly: true, path: TEST_APP_PATH, sameSite: "lax", secure });
    return visit;
  }

  const appIn = (req: Request) => TEST_APPS.find(({ id }) => id === req.query.app);
  const askedFor = (req: Request, name: string) => {
    const value = req.query[name];
    return typeof value === "string" && value ? { [name]: value } : {};
  };

  const server = express();
  server.disable("x-powered-by");
  const pages = express.Router();
  server.use(TEST_APP_PATH, pages);

  pages.use((_req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'none'; style-src ${issuer}; font-src ${issuer}; img-src ${issuer}; base-uri 'none'; frame-ancestors 'none'`,
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    });
    next();
  });

  pages.get("/", async (req, res) => {
    const visit = visitOf(req, res);
    const { problem } = visit;
    visit.problem = undefined;
    const page = { issuer, address, apps: TEST_APPS, languages: LANGUAGES, emails, visit, problem };
    res.type("html").send(await ejs.renderFile(join(import.meta.dirname, "test-app.ejs"), page));
  });

  pages.get("/login", async (req, res) => {
    const app = appIn(req);
    if (!app) return res.redirect(303, `${address}/`);
    const visit = visitOf(req, res);
    const verifier = oidc.randomPKCECodeVerifier();
    const asked = { app, verifier, state: oidc.randomState(), nonce: oidc.randomNonce() };
    visit.asked = asked;
    const url = oidc.buildAuthorizationUrl(await configOf(app), {
      redirect_uri: `${address}/callback`,
      scope: TEST_SCOPES,
      state: asked.state,
      nonce: asked.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      ...askedFor(req, "lang"),
      ...askedFor(req, "mode"),
      ...askedFor(req, "prompt"),
    });
    res.redirect(303, url.href);
  });

  pages.get("/callback", async (req, res) => {
    const visit = visitOf(req, res);
    const { asked } = visit;
    visit.asked = undefined;
    if (!asked) {
      visit.problem = "No login was started in this browser. Try again.";
    } else {
      const callback = new URL(`${address}/callback`);
      callback.search = new URL(req.originalUrl, address).search;
      try {
        const tokens = await oidc.authorizationCodeGrant(await configOf(asked.app), callback, {
          pkceCodeVerifier: asked.verifier,
          expectedState: asked.state,
          expectedNonce: asked.nonce,
          idTokenExpected: true,
        });
        visit.logins.set(asked.app.id, {
          claims: { ...tokens.claims() },
          idToken: tokens.id_token ?? "",
        });
      } catch (error) {
        const { message, error: name } = error as Error & { error?: string };
        visit.problem =
          name === "access_denied"
            ? `You chose not to connect. ${asked.app.name} got the standard answer for that: access_denied.`
            : `The login failed: ${message}`;
      }
    }
    // Off the address with the code, so that reloading the page doesn't use it twice.
    res.redirect(303, `${address}/`);
  });

  pages.get("/logout", async (req, res) => {
    const app = appIn(req);
    const visit = visitOf(req, res);
    const login = app && visit.logins.get(app.id);
    if (!app || !login) return res.redirect(303, `${address}/`);
    // Buwana's logout ends the session that both apps' logins came from.
    visit.logins.clear();
    const url = oidc.buildEndSessionUrl(await configOf(app), {
      id_token_hint: login.idToken,
      post_logout_redirect_uri: `${address}/`,
    });
    res.redirect(303, url.href);
  });

  pages.use((error: Error, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    console.error(`The test app failed: ${error.message}`);
    res.status(500).type("text").send("The test app couldn't reach Buwana. Try again in a minute.");
  });
  return server;
}
