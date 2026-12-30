import type { Purpose } from "./email-codes.ts";

/** Mailgun, which 1.0 uses too. */
export type EmailApi = { url: string; key: string; from: string };

export type Mailer = {
  sendCode(to: string, purpose: Purpose, code: string, appName: string): Promise<void>;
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
    sendCode(to, purpose, code, appName) {
      const reset = purpose === "reset";
      return send(
        to,
        reset ? "Reset your Buwana password" : "Your Buwana login code",
        `Hello,

Your code to ${reset ? "reset your Buwana password" : `log in to ${appName} with Buwana`} is:

${code}

It works once, for 10 minutes, on the page where you asked for it.

Never share this code with anyone. If you didn't ask for it, you can ignore this email.

The Buwana team
`,
      );
    },
  };
}
