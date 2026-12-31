import type { Pool } from "mysql2/promise";
import Provider, { type KoaContextWithOIDC } from "oidc-provider";
import { type Accounts, subjectOf } from "./accounts.ts";
import { CLAIMS_BY_SCOPE, claimsOf } from "./claims.ts";
import type { Config } from "./config.ts";
import { type Language, type Texts, textsIn } from "./language.ts";
import { logEvent } from "./log.ts";
import { checkLook } from "./look.ts";
import { createStore } from "./oidc-store.ts";
import { PAGE_HEADERS, type PageData, renderPage } from "./pages.ts";

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;

async function sendPage(
  ctx: KoaContextWithOIDC,
  view: string,
  describe: (texts: Texts) => PageData,
) {
  ctx.set(PAGE_HEADERS);
  // The library runs inside Express, which has already chosen the language.
  const { language } = (ctx.res as unknown as { locals: { language: Language } }).locals;
  ctx.body = await renderPage(view, describe(textsIn(language)), {
    cookies: ctx.get("cookie"),
    language,
    here: ctx.method === "GET" ? ctx.originalUrl : undefined,
    app: ctx.oidc?.client?.metadata(),
  });
}

export function createProvider(
  config: Pick<Config, "issuer" | "cookieKeys" | "jwks" | "apps">,
  accounts: Accounts,
  db: Pool,
): Provider {
  const provider = new Provider(config.issuer, {
    adapter: createStore(db),
    clients: config.apps,
    extraClientMetadata: {
      properties: ["look", "terms"],
      validator(_ctx, name, value) {
        if (name === "look") checkLook(value);
        else if (value !== undefined && typeof value !== "string") {
          throw new Error("An app's terms must be text");
        }
      },
    },
    jwks: config.jwks,
    cookies: { keys: config.cookieKeys },

    // RSA isn't used in 2.0. Each app is set to one of these.
    enabledJWA: { idTokenSigningAlgValues: ["ES256", "ML-DSA-65"] },
    clientDefaults: { id_token_signed_response_alg: "ES256" },

    scopes: ["openid", "offline_access", "buwana:profile.read", "buwana:profile.write"],
    claims: CLAIMS_BY_SCOPE,
    // Apps on 1.0 read a person's details from the ID token, so 2.0 puts them there too.
    conformIdTokenClaims: false,
    async findAccount(_ctx, subject) {
      const account = await accounts.findBySubject(subject);
      return account && { accountId: subjectOf(account), claims: () => claimsOf(account) };
    },

    ttl: {
      AuthorizationCode: MINUTE,
      IdToken: 10 * MINUTE,
      AccessToken: 30 * MINUTE,
      // Replaced at each use, so this counts from the last use.
      RefreshToken: 60 * DAY,
      // Nobody stays logged in for longer than this without agreeing again.
      Grant: 365 * DAY,
      Interaction: 60 * MINUTE,
      Session: 14 * DAY,
    },
    rotateRefreshToken: true,

    interactions: { url: (_ctx, interaction) => `/interaction/${interaction.uid}` },
    features: {
      devInteractions: { enabled: false },
      resourceIndicators: { enabled: false },
      revocation: { enabled: true },
      rpInitiatedLogout: {
        logoutSource: (ctx, form) =>
          sendPage(ctx, "logout", (texts) => ({ title: texts.logOutOfBuwana, form })),
        postLogoutSuccessSource: (ctx) =>
          sendPage(ctx, "message", (texts) => ({
            title: texts.loggedOut,
            message: texts.loggedOutText,
          })),
      },
    },

    // Browsers may only call from the addresses an app has registered.
    clientBasedCORS: (_ctx, origin, client) =>
      (client.redirectUris ?? []).some((uri) => URL.parse(uri)?.origin === origin),

    renderError: (ctx, out) =>
      sendPage(ctx, "message", (texts) => ({
        title: texts.somethingWrong,
        message: texts.somethingWrongText,
        detail: out.error_description || out.error,
      })),
  });

  // In production nginx handles HTTPS, and must overwrite the X-Forwarded headers.
  provider.proxy = config.issuer.startsWith("https:");

  provider.on("server_error", (_ctx, error) => logEvent("server_error", { error: error.message }));
  provider.on("grant.error", (ctx, error) =>
    logEvent("token_refused", { app: ctx.oidc?.client?.clientId, error: error.message }),
  );
  provider.on("revocation.error", (_ctx, error) =>
    logEvent("revocation_refused", { error: error.message }),
  );
  return provider;
}
