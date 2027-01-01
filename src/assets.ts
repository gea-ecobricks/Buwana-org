import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import express, { Router } from "express";

const PUBLIC = join(import.meta.dirname, "../public");

/** Changes whenever a file in `public/` does. */
function readVersion(): string {
  const hash = createHash("sha256");
  const files = readdirSync(PUBLIC, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  for (const file of files) hash.update(file.slice(PUBLIC.length)).update(readFileSync(file));
  return `v-${hash.digest("hex").slice(0, 12)}`;
}

/** In development, files change while the server runs, so they have no version. */
export const ASSETS_VERSION = process.env.NODE_ENV === "production" ? readVersion() : undefined;

/**
 * Puts the version in the address of each file on a page. Browsers can then keep files for good, and
 * still get the new ones right after a release. It also keeps the CO2 badge right: a browser that has
 * to ask whether a file changed reports its size as 0.
 */
export function addVersion(html: string, version = ASSETS_VERSION): string {
  return version ? html.replace(/(src|srcset|href)="\/assets\//g, `$&${version}/`) : html;
}

export function serveAssets(version = ASSETS_VERSION): Router {
  const router = Router();
  if (version) {
    router.use(`/${version}`, express.static(PUBLIC, { maxAge: "1y", immutable: true }));
  }
  const unversioned = express.static(PUBLIC, { maxAge: version ? "1h" : 0 });
  router.use(unversioned);
  // A page opened before a release may still ask for a picture under the old version.
  router.use(/^\/v-[0-9a-f]+/, unversioned);
  return router;
}
