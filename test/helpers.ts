import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import type { ClientMetadata } from "oidc-provider";
import { resetDatabases } from "../dev/databases.ts";
import { createApp } from "../src/app.ts";
import type { DatabaseConfig } from "../src/config.ts";
import { createPool } from "../src/database.ts";
import { generateKeys } from "../src/keys.ts";

export const CALLBACK = "http://localhost:4000/callback";
export const ALL_SCOPES =
  "openid offline_access buwana:basic buwana:profile buwana:community buwana:bioregion";

const APPS: ClientMetadata[] = [
  {
    client_id: "server-app",
    client_name: "Server App",
    client_secret: "a-made-up-secret-for-tests-only",
    redirect_uris: [CALLBACK],
    post_logout_redirect_uris: ["http://localhost:4000/goodbye"],
    grant_types: ["authorization_code", "refresh_token"],
    id_token_signed_response_alg: "ML-DSA-65",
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

function database(port: number, name: string): DatabaseConfig {
  return { host: "127.0.0.1", port, name, user: "root", password: "dev-only" };
}

/** Test files run at the same time, so each gets databases of its own. */
export async function startServer(t: Pick<TestContext, "after">, label: string) {
  const accountsDb = database(3317, `accounts_${label}_test`);
  const ownDb = database(3318, `buwana_${label}_test`);
  await resetDatabases(accountsDb, ownDb);
  const pools = { accounts: createPool(accountsDb), own: createPool(ownDb) };

  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  server.on(
    "request",
    createApp(
      { issuer, cookieKeys: ["test-only-".repeat(4)], jwks: generateKeys(), apps: APPS },
      pools,
    ),
  );
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await pools.accounts.query(`DROP DATABASE ${accountsDb.name}`);
    await pools.own.query(`DROP DATABASE ${ownDb.name}`);
    await Promise.all([pools.accounts.end(), pools.own.end()]);
  });
  return { issuer, ...pools };
}

/** Just enough of a browser: it keeps cookies by path, and follows redirects within Buwana. */
export class Browser {
  #cookies = new Map<string, { value: string; path: string }>();
  #issuer: string;

  constructor(issuer: string) {
    this.#issuer = issuer;
  }

  async #request(url: URL, form?: Record<string, string>): Promise<Response> {
    const cookie = [...this.#cookies]
      .filter(([, { path }]) => url.pathname.startsWith(path))
      .map(([name, { value }]) => `${name}=${value}`)
      .join("; ");
    const response = await fetch(url, {
      redirect: "manual",
      headers: { cookie },
      ...(form && { method: "POST", body: new URLSearchParams(form) }),
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = line.split("; ");
      const name = pair.slice(0, pair.indexOf("="));
      const value = pair.slice(name.length + 1);
      const path = attributes.find((a) => a.toLowerCase().startsWith("path="))?.slice(5) ?? "/";
      if (value) this.#cookies.set(name, { value, path });
      else this.#cookies.delete(name);
    }
    return response;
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
    const match = [...page.html.matchAll(/action="([^"]+)"/g)].find(([, url]) =>
      url?.endsWith(action),
    );
    if (!match?.[1]) throw new Error(`No ${action} form on this page: ${page.html}`);
    return this.open(match[1], form);
  }
}
