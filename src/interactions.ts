import express, { type NextFunction, type Request, type Response, Router } from "express";
import type Provider from "oidc-provider";
import { errors } from "oidc-provider";
import { type Account, type Accounts, isGoodPassword, subjectOf } from "./accounts.ts";
import type { Mailer } from "./email.ts";
import { CODE_LIFE, type EmailCodes, type Purpose } from "./email-codes.ts";
import { logEvent } from "./log.ts";
import { describePermissions, PAGE_HEADERS, type PageData, renderPage } from "./pages.ts";

async function send(res: Response, status: number, view: string, data: PageData) {
  res
    .status(status)
    .set(PAGE_HEADERS)
    .send(await renderPage(view, data, { cookies: res.req.headers.cookie, app: res.locals.app }));
}

type Parts = {
  provider: Provider;
  accounts: Accounts;
  codes: EmailCodes;
  mailer: Mailer;
  /** Returns the earliest login time that is accepted from now on. */
  endLogins: (subject: string, currentUid: string) => Promise<number>;
  /** Shows phones a number pad for codes. */
  digitsOnly: boolean;
  /** Off only for development without HTTPS. */
  secureCookies: boolean;
};

/** Remembers what the code page shows. An email doesn't belong in an address or in the database. */
const CODE_PAGE_COOKIE = "code_page";

function readCodePage(req: Request): { purpose: Purpose; email: string } | undefined {
  const pair = req.headers.cookie?.split("; ").find((c) => c.startsWith(`${CODE_PAGE_COOKIE}=`));
  if (!pair) return undefined;
  const saved = new URLSearchParams(pair.slice(CODE_PAGE_COOKIE.length + 1));
  const email = saved.get("email");
  return email
    ? { purpose: saved.get("purpose") === "reset" ? "reset" : "login", email }
    : undefined;
}

const now = () => Math.floor(Date.now() / 1000);
const textOf = (value: unknown) => (typeof value === "string" ? value : "");

/** Runs work with the same key one after another. Enough for one server process, which 2.0 is. */
function createTurns() {
  const last = new Map<string, Promise<void>>();
  return async (key: string, work: () => Promise<void>): Promise<void> => {
    const mine = (last.get(key) ?? Promise.resolve()).then(work);
    // The next one runs even if this one fails.
    const settled = mine.catch(() => {});
    last.set(key, settled);
    try {
      await mine;
    } finally {
      if (last.get(key) === settled) last.delete(key);
    }
  };
}

/** The pages people see in the middle of a login. The cookie for each login is checked by the library. */
export function interactionRoutes(parts: Parts): Router {
  const { provider, accounts, codes, mailer, endLogins, digitsOnly, secureCookies } = parts;
  const router = Router();
  const inTurn = createTurns();
  const form = express.urlencoded({ extended: false, limit: "10kb" });

  const codePageCookie = (uid: string) => ({
    httpOnly: true,
    path: `/interaction/${uid}`,
    sameSite: "lax" as const,
    secure: secureCookies,
  });

  /** The email must not stay in the browser once the login is over. */
  function forgetCodePage(res: Response, uid: string) {
    res.clearCookie(CODE_PAGE_COOKIE, codePageCookie(uid));
  }

  async function load(req: Request, res: Response, expected?: "login" | "consent") {
    const details = await provider.interactionDetails(req, res);
    if (details.uid !== req.params.uid || (expected && details.prompt.name !== expected)) {
      throw new errors.SessionNotFound("this step of the login is over");
    }
    const app = await provider.Client.find(String(details.params.client_id));
    if (!app) throw new errors.InvalidClient("unknown app");
    res.locals.app = app.metadata();
    return { details, app, appName: app.clientName ?? app.clientId };
  }

  router.get("/:uid", async (req, res) => {
    const { details, appName } = await load(req, res);
    if (details.prompt.name === "login") {
      const hint = details.params.login_hint;
      await send(res, 200, "login", {
        title: `Log in to ${appName}`,
        heading: "Welcome back!",
        lead: `Log in to ${appName} with your Buwana account.`,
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
      lead: `${appName} will be able to:`,
      uid: details.uid,
      account,
      permissions: describePermissions(String(details.params.scope)),
    });
  });

  router.post("/:uid/login", form, async (req, res) => {
    // The login page's switch chooses between a password and an emailed code.
    if (req.body?.way === "code") return sendCode("login")(req, res);
    const { details, app, appName } = await load(req, res, "login");
    const { email, password } = req.body ?? {};
    const startedAt = now();
    const credential = typeof email === "string" ? email.trim() : "";
    const account =
      credential && typeof password === "string" && password
        ? await accounts.logIn(credential, password)
        : undefined;

    if (!account) {
      logEvent("login_failed", { app: app.clientId });
      await send(res, 401, "login", {
        title: `Log in to ${appName}`,
        heading: "Welcome back!",
        lead: `Log in to ${appName} with your Buwana account.`,
        uid: details.uid,
        email: credential,
        failed: true,
      });
      return;
    }
    logEvent("login_succeeded", { app: app.clientId });
    await finishLogin(req, res, subjectOf(account), startedAt);
  });

  /**
   * `ts` is when the person began to prove who they are, not when that was accepted. If their
   * password is reset in between, the login is then refused.
   */
  async function acceptLogin(req: Request, res: Response, subject: string, ts: number) {
    const returnTo = await provider.interactionResult(
      req,
      res,
      { login: { accountId: subject, ts } },
      { mergeWithLastSubmission: false },
    );
    forgetCodePage(res, String(req.params.uid));
    return returnTo;
  }

  async function finishLogin(req: Request, res: Response, subject: string, ts: number) {
    res.redirect(303, await acceptLogin(req, res, subject, ts));
  }

  function sendCode(purpose: Purpose) {
    return async (req: Request, res: Response) => {
      const { details, app, appName } = await load(req, res, "login");
      const email = textOf(req.body?.email).trim().toLowerCase();
      const title = purpose === "reset" ? "Reset your password" : "Log in with a code";
      if (!email) {
        await send(res, 200, "email", { title, uid: details.uid, purpose });
        return;
      }

      const account = await accounts.findByEmail(email);
      const subject = account && subjectOf(account);
      const code = await codes.create(details.uid, purpose, email, subject);
      if (!code) {
        logEvent("code_limit_reached", { app: app.clientId });
        await send(res, 429, "message", {
          title: "Too many codes",
          message: "This email has been sent too many codes. Please try again later.",
          back: details.uid,
        });
        return;
      }
      if (account) {
        // Don't wait for it: a slower reply, or an error, would show that the account exists.
        mailer.sendCode(email, purpose, code, appName).then(
          () => logEvent("code_sent", { app: app.clientId }),
          (error: Error) => logEvent("email_failed", { app: app.clientId, error: error.message }),
        );
      }
      // Reloading the page that this leads to doesn't send another code.
      res.cookie(CODE_PAGE_COOKIE, new URLSearchParams({ purpose, email }).toString(), {
        ...codePageCookie(details.uid),
        encode: String,
        maxAge: CODE_LIFE * 1000,
      });
      res.redirect(303, `/interaction/${details.uid}/code`);
    };
  }
  router.get("/:uid/code", async (req, res) => {
    const { details } = await load(req, res, "login");
    const page = readCodePage(req);
    if (!page) {
      res.redirect(303, `/interaction/${details.uid}`);
      return;
    }
    await send(res, 200, "code", {
      ...page,
      title: "Check your email",
      uid: details.uid,
      digitsOnly,
      failed: false,
    });
  });
  router.post("/:uid/code", form, sendCode("login"));
  router.post("/:uid/reset", form, sendCode("reset"));

  router.post("/:uid/check-code", form, async (req, res) => {
    const { details, app } = await load(req, res, "login");
    const startedAt = now();
    const accepted = await codes.check(details.uid, textOf(req.body?.code));
    if (!accepted) {
      logEvent("code_refused", { app: app.clientId });
      await send(res, 401, "code", {
        title: "Check your email",
        uid: details.uid,
        purpose: req.body?.purpose === "reset" ? "reset" : "login",
        email: textOf(req.body?.email),
        digitsOnly,
        failed: true,
      });
      return;
    }
    if (accepted.purpose === "reset") {
      await send(res, 200, "new-password", {
        title: "Choose a new password",
        uid: details.uid,
        failed: false,
      });
      return;
    }
    logEvent("login_succeeded", { app: app.clientId });
    await finishLogin(req, res, accepted.subject, startedAt);
  });

  router.post("/:uid/new-password", form, async (req, res) => {
    const { details } = await load(req, res, "login");
    // If the form is sent twice, the second waits to see how the first ends.
    await inTurn(details.uid, () => setNewPassword(req, res));
  });

  async function setNewPassword(req: Request, res: Response) {
    const { details, app } = await load(req, res, "login");
    const password = textOf(req.body?.password);
    const subject = await codes.findReset(details.uid);
    if (!subject) {
      const accepted = details.result?.login?.accountId;
      if (!accepted) throw new errors.SessionNotFound("no accepted code for this login");
      // The form was sent twice, and the first was saved. Go on, unless this password is another.
      if (await isPasswordOf(accepted, password)) {
        res.redirect(303, details.returnTo);
        return;
      }
      await send(res, 409, "message", {
        title: "Your password was already changed",
        message:
          "We saved the new password you sent first, but not the one you sent after it. " +
          "Log in with the first one, or reset your password again.",
        back: details.uid,
      });
      return;
    }
    const page = { title: "Choose a new password", uid: details.uid };
    if (!isGoodPassword(password)) {
      await send(res, 400, "new-password", { ...page, failed: true });
      return;
    }

    // This login may belong to a session that is about to end. It must outlive it.
    if (details.session?.uid) {
      const { uid, ...session } = details.session;
      details.session = session as typeof details.session;
      await details.save(details.exp - now());
    }
    let account: Account | undefined;
    let returnTo: string | undefined;
    try {
      let loginTime: number;
      try {
        account = await accounts.setPassword(subject, password);
      } finally {
        // Whoever knew the old password must not stay logged in, or finish a reset of their own. If
        // 1.0's reply was lost, the password may have changed all the same.
        loginTime = await endLogins(subject, details.uid);
        await codes.cancelAll(subject, details.uid);
      }
      if (account) returnTo = await acceptUnlessOver(req, res, subject, loginTime);
      // Last, so that the person can send the form again if anything above fails.
      await codes.cancelAll(subject);
    } catch (error) {
      logEvent("password_reset_failed", { app: app.clientId, error: (error as Error).message });
      await send(res, 503, "new-password", { ...page, failed: false, retry: true });
      return;
    }
    if (!account) throw new errors.SessionNotFound("no account for this reset");
    logEvent("password_reset", { app: app.clientId });
    if (returnTo === undefined) {
      forgetCodePage(res, details.uid);
      await send(res, 400, "message", {
        title: "This login has ended",
        message: "Your new password is saved. Please go back to the app and log in with it.",
      });
      return;
    }
    res.redirect(303, returnTo);
  }

  /** Returns nothing if the login ran out in the meantime. Trying again can't help then. */
  async function acceptUnlessOver(req: Request, res: Response, subject: string, ts: number) {
    try {
      return await acceptLogin(req, res, subject, ts);
    } catch (error) {
      if (error instanceof errors.SessionNotFound) return undefined;
      throw error;
    }
  }

  async function isPasswordOf(subject: string, password: string): Promise<boolean> {
    if (!isGoodPassword(password)) return false;
    const email = (await accounts.findBySubject(subject))?.email;
    const account = email ? await accounts.logIn(email, password) : undefined;
    return account !== undefined && subjectOf(account) === subject;
  }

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
    const { details } = await load(req, res);
    forgetCodePage(res, details.uid);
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
