import express, { type NextFunction, type Request, type Response, Router } from "express";
import type Provider from "oidc-provider";
import { errors } from "oidc-provider";
import { type Accounts, subjectOf } from "./accounts.ts";
import { logEvent } from "./log.ts";
import { describePermissions, PAGE_HEADERS, type PageData, renderPage } from "./pages.ts";

async function send(res: Response, status: number, view: string, data: PageData) {
  res
    .status(status)
    .set(PAGE_HEADERS)
    .send(await renderPage(view, data));
}

/** The pages people see in the middle of a login. The cookie for each login is checked by the library. */
export function interactionRoutes(provider: Provider, accounts: Accounts): Router {
  const router = Router();
  const form = express.urlencoded({ extended: false, limit: "10kb" });

  async function load(req: Request, res: Response, expected?: "login" | "consent") {
    const details = await provider.interactionDetails(req, res);
    if (details.uid !== req.params.uid || (expected && details.prompt.name !== expected)) {
      throw new errors.SessionNotFound("this step of the login is over");
    }
    const app = await provider.Client.find(String(details.params.client_id));
    if (!app) throw new errors.InvalidClient("unknown app");
    return { details, app, appName: app.clientName ?? app.clientId };
  }

  router.get("/:uid", async (req, res) => {
    const { details, appName } = await load(req, res);
    if (details.prompt.name === "login") {
      const hint = details.params.login_hint;
      await send(res, 200, "login", {
        title: `Log in to ${appName}`,
        uid: details.uid,
        email: typeof hint === "string" ? hint : "",
        failed: false,
      });
      return;
    }

    const account = await accounts.findBySubject(details.session?.accountId ?? "");
    if (!account) throw new errors.SessionNotFound("no account for this login");
    await send(res, 200, "consent", {
      title: `Connect to ${appName}`,
      uid: details.uid,
      appName,
      account,
      permissions: describePermissions(String(details.params.scope)),
    });
  });

  router.post("/:uid/login", form, async (req, res) => {
    const { details, app, appName } = await load(req, res, "login");
    const { email, password } = req.body ?? {};
    const credential = typeof email === "string" ? email.trim() : "";
    const account =
      credential && typeof password === "string" && password
        ? await accounts.logIn(credential, password)
        : undefined;

    if (!account) {
      logEvent("login_failed", { app: app.clientId });
      await send(res, 401, "login", {
        title: `Log in to ${appName}`,
        uid: details.uid,
        email: credential,
        failed: true,
      });
      return;
    }
    logEvent("login_succeeded", { app: app.clientId });
    await provider.interactionFinished(
      req,
      res,
      { login: { accountId: subjectOf(account) } },
      { mergeWithLastSubmission: false },
    );
  });

  // All or nothing: a person agrees to everything the app asks for, or doesn't connect.
  router.post("/:uid/connect", async (req, res) => {
    const { details, app } = await load(req, res, "consent");
    const grant =
      (details.grantId && (await provider.Grant.find(details.grantId))) ||
      new provider.Grant({ accountId: details.session?.accountId, clientId: app.clientId });
    grant.addOIDCScope(String(details.params.scope));
    // A saved grant keeps its old end date. Agreeing again starts a new year.
    grant.exp = undefined;
    const grantId = await grant.save();
    logEvent("app_connected", { app: app.clientId });
    await provider.interactionFinished(
      req,
      res,
      { consent: { grantId } },
      { mergeWithLastSubmission: true },
    );
  });

  router.post("/:uid/exit", async (req, res) => {
    await load(req, res);
    await provider.interactionFinished(
      req,
      res,
      { error: "access_denied", error_description: "The person chose not to connect" },
      { mergeWithLastSubmission: false },
    );
  });

  router.use(async (error: Error, _req: Request, res: Response, next: NextFunction) => {
    if (!(error instanceof errors.SessionNotFound)) return next(error);
    await send(res, 400, "message", {
      title: "This login has ended",
      message: "Please go back to the app and start again.",
    });
  });

  return router;
}
