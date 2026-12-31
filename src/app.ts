import { join } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import type { Pool } from "mysql2/promise";
import type { Accounts } from "./accounts.ts";
import type { Config } from "./config.ts";
import type { Mailer } from "./email.ts";
import { createEmailCodes } from "./email-codes.ts";
import { interactionRoutes } from "./interactions.ts";
import { LISTED_APPS } from "./landing.ts";
import { logEvent } from "./log.ts";
import { keepAppTheme } from "./look.ts";
import { endLogins } from "./oidc-store.ts";
import { PAGE_HEADERS, renderPage } from "./pages.ts";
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
  app.use("/assets", express.static(join(import.meta.dirname, "../public"), { maxAge: "1h" }));

  app.get("/", async (req, res) => {
    const heading =
      "Buwana is an open-source login system for regenerative web applications, developed by the Global Ecobrick Alliance.";
    const page = {
      title: "Login for regenerative apps",
      heading,
      description: heading,
      listed: LISTED_APPS,
    };
    res.set(PAGE_HEADERS).send(await renderPage("landing", page, { cookies: req.headers.cookie }));
  });
  const secureCookies = config.issuer.startsWith("https:");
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
    res
      .status(500)
      .set(PAGE_HEADERS)
      .send(
        await renderPage(
          "message",
          {
            title: "Something went wrong",
            message: "Buwana can't log you in right now. Please try again in a few minutes.",
          },
          { cookies: req.headers.cookie },
        ),
      );
  });
  return app;
}
