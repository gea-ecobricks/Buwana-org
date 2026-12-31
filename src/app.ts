import { join } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import type { Pool } from "mysql2/promise";
import type { Accounts } from "./accounts.ts";
import type { Config } from "./config.ts";
import type { Mailer } from "./email.ts";
import { createEmailCodes } from "./email-codes.ts";
import { interactionRoutes } from "./interactions.ts";
import { listApps } from "./landing.ts";
import { chooseLanguage, textsIn } from "./language.ts";
import { logEvent } from "./log.ts";
import { keepAppTheme } from "./look.ts";
import { endLogins } from "./oidc-store.ts";
import { PAGE_HEADERS, renderPage, renderPrivacy } from "./pages.ts";
import { createProvider } from "./provider.ts";

export function createApp(
  config: Pick<Config, "issuer" | "cookieKeys" | "emailCodesKey" | "jwks" | "apps" | "testCode">,
  accounts: Accounts,
  mailer: Mailer,
  db: Pool,
): express.Express {
  const provider = createProvider(config, accounts, db);
  const codes = createEmailCodes(db, config.emailCodesKey, config.testCode);

  const app = express();
  app.disable("x-powered-by");
  // nginx runs on this computer, and always replaces the header that says who is calling.
  app.set("trust proxy", "loopback");
  app.use("/assets", express.static(join(import.meta.dirname, "../public"), { maxAge: "1h" }));

  const secureCookies = config.issuer.startsWith("https:");
  app.use((req, res, next) => {
    res.locals.language = chooseLanguage(req, res, secureCookies);
    next();
  });

  app.get("/", async (req, res) => {
    const { language } = res.locals;
    const texts = textsIn(language);
    const page = {
      title: texts.landingTitle,
      heading: texts.landingHeading,
      description: texts.landingHeading,
      listed: listApps(language, texts),
    };
    const visit = { cookies: req.headers.cookie, language, here: req.originalUrl };
    res.set(PAGE_HEADERS).send(await renderPage("landing", page, visit));
  });
  app.get("/privacy", async (req, res) => {
    const visit = {
      cookies: req.headers.cookie,
      language: res.locals.language,
      here: req.originalUrl,
      app: config.apps.find(({ client_id }) => client_id === req.query.app),
    };
    res.set(PAGE_HEADERS).send(await renderPrivacy(visit));
  });
  app.get("/auth", (req, res, next) => {
    keepAppTheme(req, res, secureCookies);
    next();
  });
  app.use(
    "/interaction",
    interactionRoutes({
      provider,
      accounts,
      codes,
      mailer,
      endLogins: (subject, currentUid) => endLogins(db, subject, currentUid),
      digitsOnly: !config.testCode,
      secureCookies,
    }),
  );
  app.use(provider.callback());

  app.use(async (error: Error, req: Request, res: Response, next: NextFunction) => {
    logEvent("server_error", { error: error.message });
    if (res.headersSent) return next(error);
    const { language = "en" } = res.locals;
    const texts = textsIn(language);
    res
      .status(500)
      .set(PAGE_HEADERS)
      .send(
        await renderPage(
          "message",
          {
            title: texts.somethingWrong,
            message: texts.cannotLogIn,
          },
          {
            cookies: req.headers.cookie,
            language,
            here: req.method === "GET" ? req.originalUrl : undefined,
          },
        ),
      );
  });
  return app;
}
