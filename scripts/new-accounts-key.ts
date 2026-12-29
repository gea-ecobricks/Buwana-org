// Makes the key that 2.0 uses to call 1.0's accounts API. The key itself is only ever in the file.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const path = process.argv[2] ?? "local/accounts-api-key-live";
const key = randomBytes(32).toString("base64url");
mkdirSync(dirname(path), { recursive: true });
// "wx" refuses to replace a key that exists.
writeFileSync(path, key, { mode: 0o600, flag: "wx" });

console.log(`Saved a new key in ${path}. Keep that file private.

Put this in accounts_api_env.php, in the web root of the 1.0 server. It holds only a
fingerprint, so it can't be used to call the API:

<?php
$accounts_api_key_hashes = ['${createHash("sha256").update(key).digest("hex")}'];
$accounts_api_ips = [];`);
