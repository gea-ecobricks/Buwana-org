import type { Request, Response } from "express";
import ar from "../texts/ar.json" with { type: "json" };
import de from "../texts/de.json" with { type: "json" };
import en from "../texts/en.json" with { type: "json" };
import es from "../texts/es.json" with { type: "json" };
import fr from "../texts/fr.json" with { type: "json" };
import id from "../texts/id.json" with { type: "json" };
import zh from "../texts/zh.json" with { type: "json" };

/** Every language must have all the texts that English has. The type check fails if one is missing. */
export type Texts = typeof en;

const TEXTS = { id, es, fr, en, ar, zh, de } satisfies Record<string, Texts>;
export type Language = keyof typeof TEXTS;

/** In the order, and with the flags, of 1.0's language menu. */
export const LANGUAGES: { code: Language; name: string; flag: string }[] = [
  { code: "id", name: "Bahasa", flag: "🇮🇩" },
  { code: "es", name: "Español", flag: "🇪🇸" },
  { code: "fr", name: "Français", flag: "🇫🇷" },
  { code: "en", name: "English", flag: "🇬🇧" },
  { code: "ar", name: "العربية", flag: "🇸🇦" },
  { code: "zh", name: "中文", flag: "🇨🇳" },
  { code: "de", name: "Deutsch", flag: "🇩🇪" },
];
const CODES = LANGUAGES.map(({ code }) => code);

const LANGUAGE_COOKIE = "language";
const YEAR = 365 * 24 * 60 * 60 * 1000;

export const textsIn = (language: Language): Texts => TEXTS[language];

export const directionOf = (language: Language) => (language === "ar" ? "rtl" : "ltr");

/** Finds "id" in "id", "ID" or "id-ID". */
function asLanguage(value: unknown): Language | undefined {
  if (typeof value !== "string") return undefined;
  const code = value.toLowerCase().split(/[-_]/)[0];
  return CODES.find((known) => known === code);
}

/**
 * The language for this request. The menu's links and 1.0's apps send `lang`, and OpenID Connect
 * has `ui_locales`, a list with the best first. Both are kept for later pages.
 */
export function chooseLanguage(req: Request, res: Response, secure: boolean): Language {
  if (req.method === "GET") {
    const { lang, ui_locales: locales } = req.query;
    const listed = typeof locales === "string" ? locales.split(" ") : [];
    const asked = [lang, ...listed].map(asLanguage).find((language) => language !== undefined);
    if (asked) {
      res.cookie(LANGUAGE_COOKIE, asked, {
        httpOnly: true,
        sameSite: "lax",
        secure,
        maxAge: YEAR,
      });
      return asked;
    }
  }
  const saved = req.headers.cookie
    ?.split("; ")
    .find((pair) => pair.startsWith(`${LANGUAGE_COOKIE}=`))
    ?.slice(LANGUAGE_COOKIE.length + 1);
  // English comes first, for browsers that take any language.
  return asLanguage(saved) ?? asLanguage(req.acceptsLanguages(["en", ...CODES])) ?? "en";
}

/** Puts values in a text's {holes}. The result is plain text, which a view must still escape. */
export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (hole, name) => values[name] ?? hole);
}

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** Puts values in a text that is already HTML. */
export function fillHtml(html: string, values: Record<string, string>): string {
  const safe = Object.entries(values).map(([name, value]) => [name, escapeHtml(value)]);
  return fill(html, Object.fromEntries(safe));
}

/** Like `fill`, but gives safe HTML with the values in bold. */
export function fillBold(text: string, values: Record<string, string>): string {
  // dir="auto" keeps a name or email in one piece in a right-to-left sentence.
  const bold = Object.entries(values).map(([name, value]) => [
    name,
    `<strong dir="auto">${escapeHtml(value)}</strong>`,
  ]);
  return fill(escapeHtml(text), Object.fromEntries(bold));
}

/** Gives safe HTML with links in place of holes. Each link is an address and a label. */
export function fillLinks(text: string, links: Record<string, [string, string]>): string {
  const made = Object.entries(links).map(([hole, [address, label]]) => [
    hole,
    `<a href="${escapeHtml(address)}" target="_blank" rel="noopener">${escapeHtml(label)}</a>`,
  ]);
  return fill(escapeHtml(text), Object.fromEntries(made));
}

/** Gives safe HTML with a link in place of {link}. */
export function fillLink(text: string, address: string, label: string): string {
  return fillLinks(text, { link: [address, label] });
}

/** Gives safe HTML with a button in place of a hole, which opens a pop-up on the same page. */
export function fillPopup(text: string, hole: string, popup: string, label: string): string {
  const button = `<button type="button" class="link" popovertarget="${popup}">${escapeHtml(label)}</button>`;
  return fill(escapeHtml(text), { [hole]: button });
}

/** Links to the same page in every language. `here` is a path on this server, with its query. */
export function languageLinks(here: string) {
  const [path = "/", query = ""] = here.split(/\?(.*)/s);
  return LANGUAGES.map((language) => {
    const params = new URLSearchParams(query);
    params.set("lang", language.code);
    return { ...language, href: `${path}?${params}` };
  });
}
