import type { Request, Response } from "express";
import type { ClientMetadata } from "oidc-provider";
import { BUWANA_TERMS, cleanTerms } from "./terms.ts";

export type Theme = "light" | "dark";

/** Page.js changes this cookie too, so it can't be hidden from scripts. It holds nothing private. */
const THEME_COOKIE = "color_mode";
const YEAR = 365 * 24 * 60 * 60 * 1000;

const asTheme = (value: unknown): Theme | undefined =>
  value === "light" || value === "dark" ? value : undefined;

/** The theme for this browser. Without one, the page follows the device. */
export function readTheme(cookies: string | undefined): Theme | undefined {
  return asTheme(
    cookies
      ?.split("; ")
      .find((pair) => pair.startsWith(`${THEME_COOKIE}=`))
      ?.slice(THEME_COOKIE.length + 1),
  );
}

/** Apps send the mode they are showing, so that Buwana's pages match. See 1.0's color-mode-policy.md. */
export function keepAppTheme(req: Request, res: Response, secure: boolean) {
  const theme = asTheme(req.query.mode);
  if (!theme) return;
  res.cookie(THEME_COOKIE, theme, {
    sameSite: "lax",
    secure,
    // A mode that only came from the device isn't the person's choice, so it isn't kept.
    ...(req.query.mode_source !== "system" && { maxAge: YEAR }),
  });
}

/** An app's own images on Buwana's pages. The app manager will fill these in. */
export type Look = {
  wordmark: string;
  wordmarkDark: string;
  banner: string;
  bannerDark: string;
  /** For the top of the menu. */
  logo: string;
  logoDark: string;
  slogan?: string;
};

const BUWANA: Look = {
  wordmark: "/assets/art/wordmark.svg",
  wordmarkDark: "/assets/art/wordmark.svg",
  banner: "/assets/art/banner-day.svg",
  bannerDark: "/assets/art/banner-night.svg",
  logo: "/assets/art/logo-day.webp",
  logoDark: "/assets/art/logo-night.webp",
};

/** Stops the server from starting with a look that its pages can't show. */
export function checkLook(look: unknown) {
  if (look === undefined) return;
  if (typeof look !== "object" || look === null) throw new Error("An app's look must be an object");
  for (const [name, value] of Object.entries(look)) {
    if (name !== "slogan" && !(name in BUWANA)) throw new Error(`Unknown part of a look: ${name}`);
    // The pages only load images from Buwana itself, so that nobody else sees who logs in.
    if (typeof value !== "string" || (name !== "slogan" && !value.startsWith("/assets/"))) {
      throw new Error(`An app's ${name} must be ${name === "slogan" ? "text" : "in /assets/"}`);
    }
  }
}

export type AppOnPage = {
  name: string;
  look: Look;
  /** Without one, the page is Buwana's own. */
  id?: string | undefined;
  /** Where a login to the app starts. */
  login?: string | undefined;
  about?: string | undefined;
  /** The terms themselves, as safe HTML, or else a link to them. */
  termsText?: string | undefined;
  terms?: string | undefined;
  privacy?: string | undefined;
};

/** What the pages show about an app, with Buwana's own images where it has none. */
export function appOnPage(app: ClientMetadata | undefined): AppOnPage {
  if (!app) return { name: "Buwana", look: BUWANA, termsText: BUWANA_TERMS };
  return {
    name: app.client_name ?? app.client_id,
    look: { ...BUWANA, ...(app.look as Partial<Look> | undefined) },
    id: app.client_id,
    login: app.initiate_login_uri,
    about: app.client_uri,
    ...(typeof app.terms === "string" && { termsText: cleanTerms(app.terms) }),
    terms: app.tos_uri,
    privacy: app.policy_uri,
  };
}
