import { generateKeyPairSync, type KeyObject, randomUUID } from "node:crypto";
import type { JWKS } from "oidc-provider";

function toJwk(key: KeyObject, alg: string) {
  return { ...key.export({ format: "jwk" }), alg, use: "sig", kid: randomUUID() };
}

/** One key for each signing method an app can be set to. */
export function generateKeys(): JWKS {
  return {
    keys: [
      toJwk(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey, "ES256"),
      toJwk(generateKeyPairSync("ml-dsa-65").privateKey, "ML-DSA-65"),
    ],
  } as JWKS;
}
