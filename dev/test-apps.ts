import { readFileSync, writeFileSync } from "node:fs";

/** Where the test apps' pages run. nginx passes this path on, on the test copy. */
export const TEST_APP_PORT = 3303;
export const TEST_APP_PATH = "/test-app";

export type TestApp = { id: string; name: string; signedWith: "ES256" | "ML-DSA-65" };

/** Two, to show that one login opens both. */
export const TEST_APPS: TestApp[] = [
  { id: "test-app-one", name: "Test App One", signedWith: "ES256" },
  { id: "test-app-two", name: "Test App Two", signedWith: "ML-DSA-65" },
];

export const TEST_SCOPES = "openid buwana:basic buwana:profile buwana:community buwana:bioregion";

/** The address of the pages: on the test copy's own site, or on a port of this computer. */
export function testAppAddress(issuer: string): string {
  const { hostname } = new URL(issuer);
  // On the real server these apps could ask real people for their details.
  if (hostname === "buwana.org") throw new Error("Test apps don't belong on the live copy");
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
  return `${isLocal ? `http://localhost:${TEST_APP_PORT}` : issuer}${TEST_APP_PATH}`;
}

/** The test apps, as Buwana needs to know them. */
export function describeTestApps(address: string) {
  return TEST_APPS.map(({ id, name, signedWith }) => ({
    client_id: id,
    client_name: name,
    token_endpoint_auth_method: "none" as const,
    redirect_uris: [`${address}/callback`],
    post_logout_redirect_uris: [`${address}/`],
    grant_types: ["authorization_code"],
    id_token_signed_response_alg: signedWith,
    scope: TEST_SCOPES,
    client_uri: `${address}/`,
    // Only allowed with https, so the menu has no login link on a local copy.
    ...(address.startsWith("https:") && { initiate_login_uri: `${address}/login?app=${id}` }),
    terms: `<h1>${name} Terms</h1><p>This app is <strong>made up</strong>, for trying Buwana.</p><h2>What it does</h2><ul><li>It logs you in with a made-up account.</li><li>It shows the details that Buwana sent.</li></ul><p>Don't enter anything real.</p>`,
    look: { slogan: "Made up, for trying Buwana" },
  }));
}

/** Puts the test apps in a list of apps, and leaves all the others as they are. */
export function addTestApps(file: string, issuer: string): void {
  const ours = describeTestApps(testAppAddress(issuer));
  const apps = JSON.parse(readFileSync(file, "utf8")) as { client_id: string }[];
  const others = apps.filter((app) => !TEST_APPS.some(({ id }) => id === app.client_id));
  writeFileSync(file, `${JSON.stringify([...others, ...ours], null, 2)}\n`);
}
