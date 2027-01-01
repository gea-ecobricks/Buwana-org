import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import type { Pool } from "mysql2/promise";
import type { ClientMetadata } from "oidc-provider";
import { startAccountsApi } from "../dev/accounts-api.ts";
import { resetDatabase } from "../dev/databases.ts";
import { type Email, startEmailApi } from "../dev/email-api.ts";
import { type AccountsApi, createAccounts } from "../src/accounts.ts";
import { createApp } from "../src/app.ts";
import type { DatabaseConfig } from "../src/config.ts";
import { createPool } from "../src/database.ts";
import { createMailer } from "../src/email.ts";
import { generateKeys } from "../src/keys.ts";
import { createNewsletters } from "../src/newsletters.ts";

export const CALLBACK = "http://localhost:4000/callback";
export const ALL_SCOPES =
  "openid offline_access buwana:basic buwana:profile buwana:community buwana:bioregion";

export const COOKIE_KEY = "test-only-".repeat(4);

const APPS: ClientMetadata[] = [
  {
    client_id: "server-app",
    client_name: "Server App",
    client_secret: "a-made-up-secret-for-tests-only",
    redirect_uris: [CALLBACK],
    post_logout_redirect_uris: ["http://localhost:4000/goodbye"],
    grant_types: ["authorization_code", "refresh_token"],
    id_token_signed_response_alg: "ML-DSA-65",
    tos_uri: "https://app.example.org/terms",
    look: { wordmark: "/assets/apps/server-app/wordmark.svg", slogan: "Made up for tests" },
    scope: ALL_SCOPES,
  },
  {
    client_id: "browser-app",
    client_name: "Browser App",
    token_endpoint_auth_method: "none",
    redirect_uris: [CALLBACK],
    grant_types: ["authorization_code", "refresh_token"],
    scope: "openid offline_access buwana:basic",
  },
];

/**
 * A stand-in for 1.0's accounts API, or the real code when TEST_ACCOUNTS_API_URL points to the
 * test copy that tests/accounts_api/compose.yaml starts in the Buwana 1.0 repository.
 */
export async function accountsApi(t: Pick<TestContext, "after">): Promise<AccountsApi> {
  const key = "test-only-key-test-only-key-test-only-key";
  const real = process.env.TEST_ACCOUNTS_API_URL;
  if (real) return { url: real, key };
  const { server, url } = await startAccountsApi(key, 0);
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { url, key };
}

/** Test files run at the same time, so each gets a database of its own. */
export async function startServer(
  t: Pick<TestContext, "after">,
  label: string,
  options: {
    api?: AccountsApi;
    testCode?: string;
    apps?: ClientMetadata[];
    newslettersUrl?: string;
  } = {},
): Promise<{
  issuer: string;
  db: Pool;
  emails: Email[];
  /** Starts the app again with other cookie keys, and the same database. */
  restart: (cookieKeys: string[]) => void;
}> {
  const ownDb: DatabaseConfig = {
    host: "127.0.0.1",
    port: 3318,
    name: `buwana_${label}_test`,
    user: "root",
    password: "dev-only",
  };
  await resetDatabase(ownDb);
  const db = createPool(ownDb);
  const accounts = createAccounts(options.api ?? (await accountsApi(t)));
  const emails: Email[] = [];
  const mail = await startEmailApi("test-only", 0, (email) => emails.push(email));
  const mailer = createMailer({ url: mail.url, key: "test-only", from: "test@example.org" });

  const { newslettersUrl } = options;
  const newsletters = newslettersUrl
    ? createNewsletters({ url: newslettersUrl, key: "made-up:00" })
    : undefined;

  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const config = {
    issuer,
    cookieKeys: [COOKIE_KEY],
    emailCodesKey: "test-only-codes-".repeat(3),
    jwks: generateKeys(),
    apps: options.apps ?? APPS,
    testCode: options.testCode,
  };
  server.on("request", createApp(config, accounts, mailer, db, newsletters));
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    mail.server.closeAllConnections();
    mail.server.close();
    await db.query(`DROP DATABASE ${ownDb.name}`);
    await db.end();
  });
  const restart = (cookieKeys: string[]) => {
    server.removeAllListeners("request");
    server.on("request", createApp({ ...config, cookieKeys }, accounts, mailer, db, newsletters));
  };
  return { issuer, db, emails, restart };
}

/** Just enough of a browser: it keeps cookies by path, and follows redirects within Buwana. */
export class Browser {
  #cookies = new Map<string, { value: string; path: string; maxAge?: number }>();
  #issuer: string;
  #address: string;

  /** The app believes the address, as it does when nginx sends it. */
  constructor(issuer: string, address = "192.0.2.1") {
    this.#issuer = issuer;
    this.#address = address;
  }

  async #request(url: URL, form?: Record<string, string>): Promise<Response> {
    const cookie = [...this.#cookies]
      .filter(([, { path }]) => url.pathname.startsWith(path))
      .map(([name, { value }]) => `${name}=${value}`)
      .join("; ");
    const response = await fetch(url, {
      redirect: "manual",
      headers: { cookie, "x-forwarded-for": this.#address },
      ...(form && { method: "POST", body: new URLSearchParams(form) }),
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = line.split("; ");
      const name = pair.slice(0, pair.indexOf("="));
      const value = pair.slice(name.length + 1);
      const path = attributes.find((a) => a.toLowerCase().startsWith("path="))?.slice(5) ?? "/";
      const maxAge = attributes.find((a) => a.toLowerCase().startsWith("max-age="))?.slice(8);
      if (value) {
        this.#cookies.set(name, { value, path, ...(maxAge && { maxAge: Number(maxAge) }) });
      } else this.#cookies.delete(name);
    }
    return response;
  }

  cookie(name: string) {
    return this.#cookies.get(name);
  }

  /** Stops at a page, or at the address that leads back to the app. */
  async open(address: string | URL, form?: Record<string, string>) {
    let url = new URL(address, this.#issuer);
    let response = await this.#request(url, form);
    for (let hops = 0; response.status >= 300 && response.status < 400; hops++) {
      if (hops > 10) throw new Error("Too many redirects");
      url = new URL(response.headers.get("location") ?? "", url);
      if (url.origin !== this.#issuer) return { url, status: response.status, html: "" };
      response = await this.#request(url);
    }
    return { url, status: response.status, html: await response.text() };
  }

  /** Submits the form on the page whose action ends this way. */
  submit(page: { html: string }, action: string, form: Record<string, string> = {}) {
    return this.open(this.#addressOf(page, action), form);
  }

  /** The first click of a double-click: the server gets the form, but the reply isn't followed. */
  async submitAndIgnore(page: { html: string }, action: string, form: Record<string, string> = {}) {
    await this.#request(new URL(this.#addressOf(page, action), this.#issuer), form);
  }

  #addressOf(page: { html: string }, action: string): string {
    const match = [...page.html.matchAll(/action="([^"]+)"/g)].find(([, url]) =>
      url?.endsWith(action),
    );
    if (!match?.[1]) throw new Error(`No ${action} form on this page: ${page.html}`);
    return match[1];
  }
}

export async function waitForEmail(emails: Email[], count: number): Promise<Email> {
  for (let i = 0; i < 100 && emails.length < count; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const email = emails[count - 1];
  assert.ok(email, "no email arrived");
  return email;
}

export function codeIn(email: Email): string {
  const code = /^\d{6}$/m.exec(email.text)?.[0];
  assert.ok(code, "no 6-digit code in the email");
  return code;
}
