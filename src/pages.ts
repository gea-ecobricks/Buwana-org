import { readFileSync } from "node:fs";
import { join } from "node:path";
import ejs from "ejs";
import type { ClientMetadata } from "oidc-provider";
import { listApps } from "./landing.ts";
import {
  directionOf,
  fill,
  fillBold,
  fillHtml,
  fillLink,
  type Language,
  languageLinks,
  type Texts,
  textsIn,
} from "./language.ts";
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
export type Visit = {
  cookies: string | undefined;
  language: Language;
  /** The address that shows this page again. Without one, the page has no language menu. */
  here?: string | undefined;
  app?: ClientMetadata | undefined;
};

export function renderPage(view: string, data: PageData, visit: Visit): Promise<string> {
  const page = {
    ...data,
    theme: readTheme(visit.cookies),
    app: appOnPage(visit.app),
    language: visit.language,
    direction: directionOf(visit.language),
    languages: visit.here === undefined ? [] : languageLinks(visit.here),
    texts: textsIn(visit.language),
    buwanaApps: listApps(visit.language, textsIn(visit.language)),
    fill,
    fillBold,
    fillLink,
  };
  return ejs.renderFile(join(VIEWS, `${view}.ejs`), page, {
    cache: process.env.NODE_ENV === "production",
  });
}

/** 1.0's privacy policy, which speaks of the app that the person came from. */
export function renderPrivacy(visit: Visit): Promise<string> {
  const { language, app } = visit;
  const file = join(import.meta.dirname, `../texts/privacy/${language}.html`);
  const policy = fillHtml(readFileSync(file, "utf8"), { app: appOnPage(app).name });
  return renderPage("privacy", { title: textsIn(language).privacyTitle, policy }, visit);
}

/** Phase 5 replaces these with the redesigned connect screen. */
export function describePermissions(scope: string, texts: Texts): string[] {
  const permissions: Record<string, string> = texts.permissions;
  return scope.split(" ").map((name) => {
    const description = permissions[name];
    if (!description) throw new Error(`No description for the permission ${name}`);
    return description;
  });
}
