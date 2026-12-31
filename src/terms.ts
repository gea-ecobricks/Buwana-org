import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeHtml } from "./language.ts";

const TAG = /<(\/?)(h[1-4]|p|ul|ol|li|strong|em|code|a)\b([^<>]*)>/gi;

/** 1.0's terms for people who run an app on Buwana. Only in English, as on 1.0. */
export const BUWANA_TERMS = cleanTerms(
  readFileSync(join(import.meta.dirname, "../texts/terms/buwana.html"), "utf8"),
);

/**
 * Makes an app's own terms safe to show. Apps write them as HTML, as on 1.0, but an app must not be
 * able to change Buwana's pages. So this keeps plain formatting and links, closes what was left
 * open, and shows anything else as text.
 */
export function cleanTerms(html: string): string {
  const open: string[] = [];
  let clean = "";
  let end = 0;
  // Keeps characters that are already written as HTML, such as &amp;.
  const text = (part: string) => escapeHtml(part).replace(/&#38;(#?\w+;)/g, "&$1");
  for (const tag of html.matchAll(TAG)) {
    const [whole, slash, name = "", attributes = ""] = tag;
    clean += text(html.slice(end, tag.index));
    end = tag.index + whole.length;
    // The page already has a main heading.
    const kind = name.toLowerCase() === "h1" ? "h2" : name.toLowerCase();
    if (!slash) {
      open.push(kind);
      clean += `<${kind}${attributesOf(name.toLowerCase(), attributes)}>`;
    } else if (open.includes(kind)) {
      let last: string | undefined;
      do {
        last = open.pop();
        clean += `</${last}>`;
      } while (last !== kind);
    }
  }
  clean += text(html.slice(end));
  return (
    clean +
    open
      .reverse()
      .map((kind) => `</${kind}>`)
      .join("")
  );
}

function attributesOf(name: string, attributes: string): string {
  if (name === "h1") return ' class="title"';
  if (name !== "a") return "";
  const address = /\bhref\s*=\s*["']((?:https:\/\/|mailto:)[^"']+)["']/i.exec(attributes)?.[1];
  return address ? ` href="${escapeHtml(address)}" target="_blank" rel="noopener nofollow"` : "";
}
