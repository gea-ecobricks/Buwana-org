import express, { type NextFunction, type Request, type Response, Router } from "express";
import type Provider from "oidc-provider";
import { errors } from "oidc-provider";
import { type Account, type Accounts, isGoodPassword, subjectOf } from "./accounts.ts";
import { networkOf } from "./address.ts";
import type { Mailer } from "./email.ts";
import {
  type Accepted,
  BROWSER_LIFE,
  CODE_LIFE,
  type EmailCodes,
  NEW_CODE_WAIT,
  type Purpose,
} from "./email-codes.ts";
import { fill, type Texts, textsIn } from "./language.ts";
import {
  EARTHLINGS,
  isCountry,
  isEarthling,
  isSpoken,
  listCountries,
  listLanguages,
  nativeName,
} from "./lists.ts";
import { logEvent } from "./log.ts";
import type { Newsletter, Newsletters } from "./newsletters.ts";
import { describePermissions, PAGE_HEADERS, type PageData, renderPage } from "./pages.ts";
import {
  isEcobrick,
  readEmail,
  readName,
  SIGN_UP_LIFE,
  type SignUp,
  type SignUps,
  splitName,
} from "./sign-ups.ts";

/** `here` is for pages that answer a form: the address that shows the same page, for the language menu. */
async function send(res: Response, status: number, view: string, data: PageData, here?: string) {
  const { method, originalUrl, headers } = res.req;
  const visit = {
    cookies: headers.cookie,
    language: res.locals.language,
    here: method === "GET" ? originalUrl : here,
    app: res.locals.app,
  };
  res
    .status(status)
    .set(PAGE_HEADERS)
    .send(await renderPage(view, data, visit));
}

const textsFor = (res: Response): Texts => textsIn(res.locals.language);

const loginPage = (texts: Texts, app: string) => ({
  title: fill(texts.logInTo, { app }),
  heading: texts.welcomeBack,
  lead: fill(texts.loginLead, { app }),
});

/** 1.0's pictures for each newsletter, by its slug. */
const PICTURED = [
  "default-newsletter",
  "gea-trainers",
  "gea-trainer-newsletter-indonesian",
  "gobrik-news-updates",
  "updates-by-russell",
];

function showNewsletter(one: Newsletter) {
  const pictured = PICTURED.includes(one.slug);
  return {
    ...one,
    image: pictured && `/assets/art/newsletters/${one.slug}.webp`,
    icon: pictured && `/assets/art/newsletters/${one.slug}-icon.webp`,
    spoken: nativeName(one.slug.endsWith("-indonesian") ? "id" : "en"),
  };
}

type Parts = {
  provider: Provider;
  accounts: Accounts;
  codes: EmailCodes;
  signUps: SignUps;
  mailer: Mailer;
  newsletters: Newsletters | undefined;
  /** Returns the earliest login time that is accepted from now on. */
  endLogins: (subject: string, currentUid: string) => Promise<number>;
  /** Shows phones a number pad for codes. */
  digitsOnly: boolean;
  /** Off only for development without HTTPS. */
  secureCookies: boolean;
};

/** Remembers what the code page shows. An email doesn't belong in an address or in the database. */
const CODE_PAGE_COOKIE = "code_page";

/** The key to the answers of a sign-up. See sign-ups.ts. */
const SIGN_UP_COOKIE = "sign_up";

/** Shows that the last person to log in here did so before. See LIMITS in email-codes.ts. */
const BROWSER_COOKIE = "known_browser";

const readCookie = (req: Request, name: string) =>
  req.headers.cookie
    ?.split("; ")
    .find((pair) => pair.startsWith(`${name}=`))
    ?.slice(name.length + 1);

function readCodePage(req: Request) {
  const cookie = readCookie(req, CODE_PAGE_COOKIE);
  if (!cookie) return undefined;
  const saved = new URLSearchParams(cookie);
  const email = saved.get("email");
  return email ? { purpose: asPurpose(saved.get("purpose")), email } : undefined;
}

/** Seconds until the page offers a new code. Only a courtesy: `LIMITS` is what stops misuse. */
function waitForNewCode(req: Request): number {
  const saved = new URLSearchParams(readCookie(req, CODE_PAGE_COOKIE));
  const left = Number(saved.get("sentAt")) + NEW_CODE_WAIT - now();
  return left > 0 && left <= NEW_CODE_WAIT ? left : 0;
}

const asPurpose = (value: unknown): Purpose =>
  value === "reset" || value === "sign_up" ? value : "login";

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
  const {
    provider,
    accounts,
    codes,
    signUps,
    mailer,
    newsletters,
    endLogins,
    digitsOnly,
    secureCookies,
  } = parts;
  const router = Router();
  const inTurn = createTurns();
  const form = express.urlencoded({ extended: false, limit: "10kb" });

  const stepCookie = (uid: string) => ({
    httpOnly: true,
    path: `/interaction/${uid}`,
    sameSite: "lax" as const,
    secure: secureCookies,
  });

  /** The email must not stay in the browser once the login is over, nor the answers of a sign-up. */
  async function forgetSteps(req: Request, res: Response, uid: string) {
    res.clearCookie(CODE_PAGE_COOKIE, stepCookie(uid));
    res.clearCookie(SIGN_UP_COOKIE, stepCookie(uid));
    await signUps.remove(uid, readCookie(req, SIGN_UP_COOKIE));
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
        ...loginPage(textsFor(res), appName),
        uid: details.uid,
        email: typeof hint === "string" ? hint : "",
        failed: false,
      });
      return;
    }

    const account = await accounts.findBySubject(details.session?.accountId ?? "");
    if (!account) throw new errors.SessionNotFound("no account for this login");
    const texts = textsFor(res);
    await send(res, 200, "consent", {
      title: fill(texts.connectTo, { app: appName }),
      lead: fill(texts.willBeAbleTo, { app: appName }),
      uid: details.uid,
      account,
      permissions: describePermissions(String(details.params.scope), texts),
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
      const page = {
        ...loginPage(textsFor(res), appName),
        uid: details.uid,
        email: credential,
        failed: true,
      };
      await send(res, 401, "login", page, `/interaction/${details.uid}`);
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
    await forgetSteps(req, res, String(req.params.uid));
    res.cookie(BROWSER_COOKIE, codes.recognise(subject), {
      httpOnly: true,
      path: "/interaction",
      sameSite: "lax",
      secure: secureCookies,
      maxAge: BROWSER_LIFE * 1000,
    });
    return returnTo;
  }

  async function finishLogin(req: Request, res: Response, subject: string, ts: number) {
    res.redirect(303, await acceptLogin(req, res, subject, ts));
  }

  function sendCode(purpose: "login" | "reset") {
    return async (req: Request, res: Response) => {
      const { details, app, appName } = await load(req, res, "login");
      const email = textOf(req.body?.email).trim().toLowerCase();
      const texts = textsFor(res);
      const title = purpose === "reset" ? texts.resetPassword : texts.logInWithCode;
      if (!email) {
        await send(res, 200, "email", { title, uid: details.uid, purpose });
        return;
      }

      const account = await accounts.findByEmail(email);
      const subject = account && subjectOf(account);
      const made = await codes.create({
        uid: details.uid,
        purpose,
        email,
        subject,
        network: networkOf(req.ip),
        browser: readCookie(req, BROWSER_COOKIE),
      });
      if ("limit" in made) {
        logEvent("code_limit_reached", { app: app.clientId, limit: made.limit });
        await send(res, 429, "message", {
          title: texts.tooManyCodes,
          message: texts.tooManyCodesText,
          back: details.uid,
        });
        return;
      }
      if (account) {
        // Don't wait for it: a slower reply, or an error, would show that the account exists.
        mailer.sendCode(email, purpose, made.code, appName, res.locals.language).then(
          () => logEvent("code_sent", { app: app.clientId }),
          (error: Error) => logEvent("email_failed", { app: app.clientId, error: error.message }),
        );
      }
      showCodePage(res, details.uid, purpose, email);
    };
  }

  /** Reloading the page that this leads to doesn't send another code. */
  function showCodePage(res: Response, uid: string, purpose: Purpose, email: string) {
    res.cookie(
      CODE_PAGE_COOKIE,
      new URLSearchParams({ purpose, email, sentAt: String(now()) }).toString(),
      {
        ...stepCookie(uid),
        encode: String,
        maxAge: CODE_LIFE * 1000,
      },
    );
    res.redirect(303, `/interaction/${uid}/code`);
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
      title: textsFor(res).checkEmail,
      uid: details.uid,
      digitsOnly,
      wait: waitForNewCode(req),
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
      const page = {
        title: textsFor(res).checkEmail,
        uid: details.uid,
        purpose: asPurpose(req.body?.purpose),
        email: textOf(req.body?.email),
        digitsOnly,
        wait: waitForNewCode(req),
        failed: true,
      };
      await send(res, 401, "code", page, `/interaction/${details.uid}/code`);
      return;
    }
    if (accepted.purpose === "reset") {
      await sendNewPassword(res, 200, details.uid);
      return;
    }
    if (accepted.purpose === "sign_up") {
      // If the form is sent twice, the second waits to see how the first ends.
      await inTurn(details.uid, () => finishSignUp(req, res, accepted, startedAt));
      return;
    }
    logEvent("login_succeeded", { app: app.clientId });
    await finishLogin(req, res, accepted.subject, startedAt);
  });

  // Sign-up, with 1.0's steps. Nothing reaches 1.0 until the email is confirmed.

  const readSignUp = (req: Request, uid: string) =>
    signUps.read(uid, readCookie(req, SIGN_UP_COOKIE));

  async function saveSignUp(req: Request, res: Response, uid: string, signUp: SignUp) {
    const key = await signUps.save(uid, readCookie(req, SIGN_UP_COOKIE), signUp);
    res.cookie(SIGN_UP_COOKIE, key, { ...stepCookie(uid), maxAge: SIGN_UP_LIFE * 1000 });
  }

  /** Once the account is made, its name, email and password can't be changed here any more. */
  async function beforeAccount(req: Request, res: Response, next: NextFunction) {
    const uid = String(req.params.uid);
    if (!(await readSignUp(req, uid))?.subject) return next();
    res.redirect(303, `/interaction/${uid}/sign-up/newsletters`);
  }

  function sendNamePage(
    res: Response,
    status: number,
    step: { uid: string; appName: string; name: string; failed: boolean },
  ) {
    const texts = textsFor(res);
    const page = {
      title: fill(texts.signUpFor, { app: step.appName }),
      heading: texts.createAccount,
      lead: fill(texts.signUpLead, { app: step.appName }),
      ...step,
    };
    return send(res, status, "sign-up-name", page, `/interaction/${step.uid}/sign-up`);
  }

  router.get("/:uid/sign-up", beforeAccount, async (req, res) => {
    const { details, appName } = await load(req, res, "login");
    const name = (await readSignUp(req, details.uid))?.name ?? "";
    await sendNamePage(res, 200, { uid: details.uid, appName, name, failed: false });
  });

  router.post("/:uid/sign-up", form, beforeAccount, async (req, res) => {
    const { details, appName } = await load(req, res, "login");
    const { uid } = details;
    const typed = textOf(req.body?.name);
    const name = readName(typed);
    if (!name) {
      await sendNamePage(res, 400, { uid, appName, name: typed, failed: true });
      return;
    }
    await saveSignUp(req, res, uid, { ...(await readSignUp(req, uid)), name });
    res.redirect(303, `/interaction/${uid}/sign-up/details`);
  });

  function sendDetailsPage(
    res: Response,
    status: number,
    step: { uid: string; appName: string; name: string; email: string; problems: string[] },
  ) {
    const texts = textsFor(res);
    const page = {
      title: fill(texts.signUpFor, { app: step.appName }),
      heading: texts.registerByEmail,
      lead: fill(texts.setYouUp, { name: splitName(step.name).firstName, app: step.appName }),
      ...step,
    };
    return send(res, status, "sign-up-details", page, `/interaction/${step.uid}/sign-up/details`);
  }

  router.get("/:uid/sign-up/details", beforeAccount, async (req, res) => {
    const { details, appName } = await load(req, res, "login");
    const { uid } = details;
    const signUp = await readSignUp(req, uid);
    if (!signUp) {
      res.redirect(303, `/interaction/${uid}/sign-up`);
      return;
    }
    const { name, email = "" } = signUp;
    await sendDetailsPage(res, 200, { uid, appName, name, email, problems: [] });
  });

  router.post("/:uid/sign-up/details", form, beforeAccount, async (req, res) => {
    const { details, appName } = await load(req, res, "login");
    const { uid } = details;
    const signUp = await readSignUp(req, uid);
    if (!signUp) {
      res.redirect(303, `/interaction/${uid}/sign-up`);
      return;
    }
    const { name } = signUp;
    const typed = textOf(req.body?.email);
    const email = readEmail(typed);
    const password = textOf(req.body?.password);
    const checks = {
      email: email !== undefined,
      password: isGoodPassword(password),
      confirm: password === textOf(req.body?.confirm),
      // People don't see the website field, but bots fill it in.
      human: isEcobrick(textOf(req.body?.human)) && !req.body?.website,
      terms: req.body?.terms === "yes",
    };
    const problems = Object.entries(checks).flatMap(([field, passed]) => (passed ? [] : [field]));
    if (!email || problems.length) {
      await sendDetailsPage(res, 400, { uid, appName, name, email: typed, problems });
      return;
    }
    // Whether the email already has an account is only said in an email to it.
    await saveSignUp(req, res, uid, { name, email, password });
    res.redirect(303, `/interaction/${uid}/sign-up/email`);
  });

  router.get("/:uid/sign-up/email", beforeAccount, async (req, res) => {
    const { details } = await load(req, res, "login");
    const { uid } = details;
    const signUp = await readSignUp(req, uid);
    if (!signUp?.email) {
      res.redirect(303, `/interaction/${uid}/sign-up/details`);
      return;
    }
    const texts = textsFor(res);
    await send(res, 200, "sign-up-email", {
      title: fill(texts.confirmYourEmail, { name: splitName(signUp.name).firstName }),
      lead: texts.confirmEmailLead,
      uid,
      email: signUp.email,
    });
  });

  router.post("/:uid/sign-up/email", form, beforeAccount, async (req, res) => {
    const { details, app, appName } = await load(req, res, "login");
    const { uid } = details;
    const email = (await readSignUp(req, uid))?.email;
    if (!email) {
      res.redirect(303, `/interaction/${uid}/sign-up/details`);
      return;
    }
    // Someone who has an account gets a code that logs them in to it instead.
    const account = await accounts.findByEmail(email);
    const made = await codes.create({
      uid,
      purpose: account ? "login" : "sign_up",
      email,
      subject: account && subjectOf(account),
      network: networkOf(req.ip),
      browser: readCookie(req, BROWSER_COOKIE),
    });
    if ("limit" in made) {
      logEvent("code_limit_reached", { app: app.clientId, limit: made.limit });
      const texts = textsFor(res);
      await send(res, 429, "message", {
        title: texts.tooManyCodes,
        message: texts.tooManySignUpCodes,
        back: uid,
      });
      return;
    }
    const kind = account ? "has_account" : "sign_up";
    mailer.sendCode(email, kind, made.code, appName, res.locals.language).then(
      () => logEvent("code_sent", { app: app.clientId }),
      (error: Error) => logEvent("email_failed", { app: app.clientId, error: error.message }),
    );
    showCodePage(res, uid, "sign_up", email);
  });

  async function finishSignUp(
    req: Request,
    res: Response,
    accepted: Extract<Accepted, { purpose: "sign_up" }>,
    startedAt: number,
  ) {
    const { details, app } = await load(req, res, "login");
    const { uid } = details;
    const signUp = await readSignUp(req, uid);
    // The form was sent twice, and the first made the account.
    if (signUp?.subject || details.result?.login) {
      res.redirect(303, `/interaction/${uid}/sign-up/newsletters`);
      return;
    }
    // The email may have been changed after its code was sent. Then the new one needs a code too.
    if (!signUp?.email || !signUp.password || !accepted.provesEmail(signUp.email)) {
      res.redirect(303, `/interaction/${uid}/sign-up/email`);
      return;
    }
    const { name, email, password } = signUp;
    const texts = textsFor(res);
    let account: Account | undefined;
    try {
      const { language } = res.locals;
      account = await accounts.signUp({ ...splitName(name), email, password, language });
      logEvent(account ? "signed_up" : "sign_up_email_in_use", { app: app.clientId });
      // The account was made in the meantime, perhaps by a try whose reply was lost. The code
      // proves that the email is theirs, just as it does for logging in.
      account ??= await accounts.findByEmail(email);
    } catch (error) {
      logEvent("sign_up_failed", { app: app.clientId, error: (error as Error).message });
      const wait = waitForNewCode(req);
      const page = { title: texts.checkEmail, uid, purpose: "sign_up", email, digitsOnly, wait };
      const here = `/interaction/${uid}/code`;
      await send(res, 503, "code", { ...page, failed: false, retry: true }, here);
      return;
    }
    if (!account) {
      await send(res, 409, "message", {
        title: texts.emailInUse,
        message: texts.emailInUseText,
        back: uid,
      });
      return;
    }
    await saveSignUp(req, res, uid, { name, email, subject: subjectOf(account), startedAt });
    res.redirect(303, `/interaction/${uid}/sign-up/newsletters`);
  }

  // The last steps. The account exists by now, so someone who stops here can still log in.

  /** Who is finishing their sign-up. Without anyone, it leads to the right step instead. */
  async function loadNewMember(req: Request, res: Response) {
    const loaded = await load(req, res, "login");
    const { uid, result } = loaded.details;
    const { name, email, subject, startedAt } = (await readSignUp(req, uid)) ?? {};
    if (name && email && subject && startedAt && !result?.login) {
      return { ...loaded, uid, name, email, subject, startedAt };
    }
    res.redirect(303, `/interaction/${uid}/sign-up${result?.login ? "/welcome" : ""}`);
    return undefined;
  }

  function sendNewslettersPage(
    res: Response,
    status: number,
    step: { uid: string; newsletters: Newsletter[]; chosen: string[]; failed: boolean },
  ) {
    const page = {
      ...step,
      title: textsFor(res).newslettersTitle,
      newsletters: step.newsletters.map(showNewsletter),
    };
    const here = `/interaction/${step.uid}/sign-up/newsletters`;
    return send(res, status, "sign-up-newsletters", page, here);
  }

  router.get("/:uid/sign-up/newsletters", async (req, res) => {
    const member = await loadNewMember(req, res);
    if (!member) return;
    const { uid, email, app } = member;
    try {
      const offer = await newsletters?.offer(email);
      if (offer?.newsletters.length) {
        await sendNewslettersPage(res, 200, { uid, ...offer, failed: false });
        return;
      }
    } catch (error) {
      // Newsletters aren't worth stopping a sign-up for.
      logEvent("newsletters_failed", { app: app.clientId, error: (error as Error).message });
    }
    res.redirect(303, `/interaction/${uid}/sign-up/emoji`);
  });

  router.post("/:uid/sign-up/newsletters", form, async (req, res) => {
    const member = await loadNewMember(req, res);
    if (!member) return;
    const { uid, email, name, app } = member;
    const chosen = [req.body?.newsletters].flat().map(textOf).filter(Boolean);
    try {
      await newsletters?.choose(email, splitName(name).firstName, chosen);
    } catch (error) {
      logEvent("newsletters_failed", { app: app.clientId, error: (error as Error).message });
      const offer = await newsletters?.offer(email).catch(() => undefined);
      const step = { uid, newsletters: offer?.newsletters ?? [], chosen, failed: true };
      await sendNewslettersPage(res, 503, step);
      return;
    }
    res.redirect(303, `/interaction/${uid}/sign-up/emoji`);
  });

  function sendEmojiPage(
    res: Response,
    status: number,
    step: {
      uid: string;
      name: string;
      emoji: string;
      country: string;
      spoken: string;
      problem?: string;
    },
  ) {
    const texts = textsFor(res);
    const page = {
      problem: undefined,
      ...step,
      title: texts.emojiTitle,
      lead: fill(texts.emojiLead, { name: splitName(step.name).firstName }),
      earthlings: EARTHLINGS,
      countries: listCountries(res.locals.language),
      spokenLanguages: listLanguages(),
    };
    return send(res, status, "sign-up-emoji", page, `/interaction/${step.uid}/sign-up/emoji`);
  }

  router.get("/:uid/sign-up/emoji", async (req, res) => {
    const member = await loadNewMember(req, res);
    if (!member) return;
    const { uid, name } = member;
    const spoken = res.locals.language;
    await sendEmojiPage(res, 200, { uid, name, emoji: "", country: "", spoken });
  });

  router.post("/:uid/sign-up/emoji", form, async (req, res) => {
    const { uid } = req.params;
    // If the form is sent twice, the second waits to see how the first ends.
    await inTurn(String(uid), () => saveProfile(req, res));
  });

  async function saveProfile(req: Request, res: Response) {
    const member = await loadNewMember(req, res);
    if (!member) return;
    const { uid, name, subject, startedAt, app } = member;
    const texts = textsFor(res);
    const emoji = textOf(req.body?.emoji);
    const country = textOf(req.body?.country);
    const spoken = textOf(req.body?.language);
    const step = { uid, name, emoji, country, spoken };
    if (!isEarthling(emoji) || !isCountry(country) || !isSpoken(spoken)) {
      await sendEmojiPage(res, 400, { ...step, problem: texts.profileIncomplete });
      return;
    }
    let account: Account | undefined;
    try {
      account = await accounts.saveProfile(subject, { emoji, country, language: spoken });
    } catch (error) {
      logEvent("profile_failed", { app: app.clientId, error: (error as Error).message });
      await sendEmojiPage(res, 503, { ...step, problem: texts.profileNotSaved });
      return;
    }
    if (!account) throw new errors.SessionNotFound("no account for this sign-up");
    await acceptLogin(req, res, subject, startedAt);
    res.redirect(303, `/interaction/${uid}/sign-up/welcome`);
  }

  router.get("/:uid/sign-up/welcome", async (req, res) => {
    const { details } = await load(req, res, "login");
    const subject = details.result?.login?.accountId;
    const account = subject ? await accounts.findBySubject(subject) : undefined;
    if (!account) {
      res.redirect(303, `/interaction/${details.uid}`);
      return;
    }
    await send(res, 200, "sign-up-welcome", {
      title: fill(textsFor(res).hurray, { name: account.firstName ?? "" }),
      emoji: account.emoji || "🌏",
      next: details.returnTo,
    });
  });

  function sendNewPassword(
    res: Response,
    status: number,
    uid: string,
    problem: { failed?: boolean; retry?: boolean } = {},
  ) {
    const page = { title: textsFor(res).chooseNewPassword, uid, failed: false, ...problem };
    return send(res, status, "new-password", page, `/interaction/${uid}/new-password`);
  }

  // For the language menu, and for reloading the page.
  router.get("/:uid/new-password", async (req, res) => {
    const { details } = await load(req, res, "login");
    if (await codes.findReset(details.uid)) await sendNewPassword(res, 200, details.uid);
    else res.redirect(303, `/interaction/${details.uid}`);
  });

  router.post("/:uid/new-password", form, async (req, res) => {
    const { details } = await load(req, res, "login");
    // If the form is sent twice, the second waits to see how the first ends.
    await inTurn(details.uid, () => setNewPassword(req, res));
  });

  async function setNewPassword(req: Request, res: Response) {
    const texts = textsFor(res);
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
        title: texts.alreadyChanged,
        message: texts.alreadyChangedText,
        back: details.uid,
      });
      return;
    }
    if (!isGoodPassword(password)) {
      await sendNewPassword(res, 400, details.uid, { failed: true });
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
      await sendNewPassword(res, 503, details.uid, { retry: true });
      return;
    }
    if (!account) throw new errors.SessionNotFound("no account for this reset");
    logEvent("password_reset", { app: app.clientId });
    if (returnTo === undefined) {
      await forgetSteps(req, res, details.uid);
      await send(res, 400, "message", {
        title: texts.loginEnded,
        message: texts.loginEndedSaved,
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
    await forgetSteps(req, res, details.uid);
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
      title: textsFor(res).loginEnded,
      message: textsFor(res).loginEndedText,
    });
  });

  return router;
}
