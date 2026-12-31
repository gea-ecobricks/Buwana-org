import { join } from "node:path";
import ejs from "ejs";
import type { ClientMetadata } from "oidc-provider";
import { appOnPage, readTheme } from "./look.ts";

const VIEWS = join(import.meta.dirname, "../views");

export const PAGE_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  "Content-Type": "text/html; charset=utf-8",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

/** `title` is for the browser's tab. The page shows it too, unless it has a `heading`. */
export type PageData = { title: string; heading?: string; lead?: string; [key: string]: unknown };

/** Who is looking, and which app they came from. */
export type Visit = { cookies: string | undefined; app?: ClientMetadata | undefined };

export function renderPage(view: string, data: PageData, visit: Visit): Promise<string> {
  const page = { ...data, theme: readTheme(visit.cookies), app: appOnPage(visit.app) };
  return ejs.renderFile(join(VIEWS, `${view}.ejs`), page, {
    cache: process.env.NODE_ENV === "production",
  });
}

/** Plain words for each permission. Phase 5 replaces these with the redesigned connect screen. */
const PERMISSIONS: Record<string, string> = {
  openid:
    "Know it's you, with your Buwana ID, light or dark setting, IDauth level and account type",
  "buwana:basic": "See your first name, email and Earthling emoji",
  "buwana:profile":
    "See your wider profile: last name, birth date, language, country, time zone, picture, community number, roles, Brikcoin balance and connected apps",
  "buwana:community": "See your community",
  "buwana:bioregion": "See your watershed and general location",
  "buwana:profile.read": "Read your Buwana profile while you use the app",
  "buwana:profile.write": "Change your Buwana profile",
  offline_access: "Keep you logged in when you're away",
};

export function describePermissions(scope: string): string[] {
  return scope.split(" ").map((name) => {
    const description = PERMISSIONS[name];
    if (!description) throw new Error(`No description for the permission ${name}`);
    return description;
  });
}
