import type { AccountClaims } from "oidc-provider";
import { type Account, subjectOf } from "./accounts.ts";

/** Which details each scope gives an app. The names are 1.0's, so that apps change little. */
export const CLAIMS_BY_SCOPE = {
  // Every app receives these, whatever else it asks for.
  openid: ["sub", "color_mode", "idauth", "account_type"],
  "buwana:basic": ["buwana_id", "email", "given_name", "buwana:earthlingEmoji"],
  "buwana:profile": [
    "family_name",
    "last_name",
    "created_at",
    "role",
    "gea_status",
    "profile_pic",
    "language",
    "country",
    "birth_date",
    "zoneinfo",
    "connected_app_ids",
    "community_id",
    "brikcoin_balance",
  ],
  "buwana:community": ["buwana:community"],
  // 1.0 also sends exact coordinates here. In 2.0 those need a permission of their own.
  "buwana:bioregion": [
    "continent",
    "location_full",
    "location_watershed",
    "watershed_name",
    "watershed_id",
  ],
};

/** All of a person's claims. oidc-provider then keeps only those the app's scopes allow. */
export function claimsOf(account: Account): AccountClaims {
  const claims: Record<string, unknown> = {
    buwana_id: account.buwanaId,
    email: account.email,
    given_name: account.firstName?.trim(),
    "buwana:earthlingEmoji": account.emoji?.trim() || "🌏",
    family_name: account.lastName?.trim(),
    last_name: account.lastName?.trim(),
    created_at: account.createdAt,
    role: account.role,
    gea_status: account.geaStatus,
    profile_pic: account.profilePic,
    language: account.language,
    country: account.country,
    birth_date: account.birthDate,
    zoneinfo: account.timeZone?.trim(),
    connected_app_ids: account.connectedAppIds,
    community_id: account.communityId || null,
    brikcoin_balance: account.brikcoinBalance === null ? null : Number(account.brikcoinBalance),
    "buwana:community": account.community,
    continent: account.continent,
    location_full: account.locationFull,
    location_watershed: account.locationWatershed,
    watershed_name: account.watershed,
    watershed_id: account.watershedId || null,
  };
  // 1.0 stores some empty values as the word "null".
  const known = Object.entries(claims).filter(
    ([, value]) => value !== null && value !== undefined && value !== "" && value !== "null",
  );
  return {
    ...Object.fromEntries(known),
    sub: subjectOf(account),
    color_mode: account.colorMode === "dark" ? "dark" : "light",
    idauth: "none",
    account_type: "member",
  };
}
