import { fill, type Language, type Texts, textsIn } from "./language.ts";

/** Mailgun, which 1.0 uses too. */
export type EmailApi = { url: string; key: string; from: string };

/** The last is for someone who signs up with an email that already has an account. */
export type CodeEmail = "login" | "reset" | "sign_up" | "has_account";

export type Mailer = {
  sendCode(
    to: string,
    kind: CodeEmail,
    code: string,
    appName: string,
    language: Language,
  ): Promise<void>;
};

const EMAILS: Record<CodeEmail, (texts: Texts) => [subject: string, text: string]> = {
  login: (texts) => [texts.loginEmailSubject, texts.loginEmail],
  reset: (texts) => [texts.resetEmailSubject, texts.resetEmail],
  sign_up: (texts) => [texts.signUpEmailSubject, texts.signUpEmail],
  has_account: (texts) => [texts.hasAccountEmailSubject, texts.hasAccountEmail],
};

const TIMEOUT = 10_000;

export function createMailer(api: EmailApi): Mailer {
  // Errors here end up in the log, so they must never quote the email or the reply.
  async function send(to: string, subject: string, text: string): Promise<void> {
    let status: number;
    try {
      const response = await fetch(api.url, {
        method: "POST",
        headers: { authorization: `Basic ${Buffer.from(`api:${api.key}`).toString("base64")}` },
        body: new URLSearchParams({ from: api.from, to, subject, text, "o:tracking": "no" }),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT),
      });
      status = response.status;
      await response.body?.cancel();
    } catch (error) {
      const { name, cause } = error as { name: string; cause?: { code?: string } };
      throw new Error(`Can't reach the email service: ${cause?.code ?? name}`);
    }
    if (status !== 200) throw new Error(`The email service replied with status ${status}`);
  }

  return {
    sendCode(to, kind, code, appName, language) {
      const [subject, text] = EMAILS[kind](textsIn(language));
      return send(to, subject, fill(text, { app: appName, code }));
    },
  };
}
