import { join } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import type { Pool } from "mysql2/promise";
import { createAccounts } from "./accounts.ts";
import type { Config } from "./config.ts";
import { interactionRoutes } from "./interactions.ts";
import { logEvent } from "./log.ts";
import { PAGE_HEADERS, renderPage } from "./pages.ts";
import { createProvider } from "./provider.ts";

export function createApp(
  config: Pick<Config, "issuer" | "cookieKeys" | "jwks" | "apps">,
  databases: { accounts: Pool; own: Pool },
): express.Express {
  const accounts = createAccounts(databases.accounts);
  const provider = createProvider(config, accounts, databases.own);

  const app = express();
  app.disable("x-powered-by");
  app.use("/assets", express.static(join(import.meta.dirname, "../public"), { maxAge: "1h" }));

  app.get("/", (_req, res) => {
    res.type("text/plain").send("Hello from Buwana 2.0");
  });
  app.use("/interaction", interactionRoutes(provider, accounts));
  app.use(provider.callback());

  app.use(async (error: Error, _req: Request, res: Response, next: NextFunction) => {
    logEvent("server_error", { error: error.message });
    if (res.headersSent) return next(error);
    res
      .status(500)
      .set(PAGE_HEADERS)
      .send(
        await renderPage("message", {
          title: "Something went wrong",
          message: "Buwana can't log you in right now. Please try again in a few minutes.",
        }),
      );
  });
  return app;
}
