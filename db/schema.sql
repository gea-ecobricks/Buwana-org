-- Buwana 2.0's own database (MySQL 8.4).

-- oidc-provider's sessions, logins in progress, codes, tokens and grants.
CREATE TABLE IF NOT EXISTS oidc_records_tb (
  model       VARCHAR(40)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_hash     CHAR(64)     CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payload     JSON         NOT NULL,
  grant_id    VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NULL,
  uid         VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NULL,
  account_id  VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
              GENERATED ALWAYS AS (payload->>'$.accountId') VIRTUAL,
  consumed_at BIGINT UNSIGNED NULL,
  expires_at  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (model, id_hash),
  KEY idx_grant (grant_id),
  KEY idx_uid (model, uid),
  KEY idx_account (account_id),
  KEY idx_expires (expires_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- When each person's logins were last ended. A request that was already running then can still save
-- an older session or token, so those are refused when they are read.
CREATE TABLE IF NOT EXISTS login_resets_tb (
  subject  VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  reset_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (subject)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- Codes sent by email, for logging in, choosing a new password and signing up. Rows are kept for a
-- day, to limit how many are sent. A login or reset without a subject is for an unknown email, so
-- nothing was sent. A sign-up has no subject yet.
-- browser_hash is only set for a browser where the person has logged in before.
CREATE TABLE IF NOT EXISTS email_codes_tb (
  code_id     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid_hash    CHAR(64)     CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  purpose     ENUM('login', 'reset', 'sign_up') NOT NULL,
  email_hash  CHAR(64)     CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  address_hash CHAR(64)   CHARACTER SET ascii COLLATE ascii_bin NULL,
  browser_hash CHAR(64)   CHARACTER SET ascii COLLATE ascii_bin NULL,
  subject     VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  code_hash   CHAR(64)     CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  tries       TINYINT UNSIGNED NOT NULL DEFAULT 0,
  accepted_at BIGINT UNSIGNED NULL,
  ended_at    BIGINT UNSIGNED NULL,
  created_at  BIGINT UNSIGNED NOT NULL,
  expires_at  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (code_id),
  KEY idx_uid (uid_hash),
  KEY idx_email (email_hash, created_at),
  KEY idx_subject (subject),
  KEY idx_created (created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- Unfinished sign-ups. The answers are encrypted with a key that only the person's browser holds.
CREATE TABLE IF NOT EXISTS sign_ups_tb (
  id_hash    CHAR(64)       CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  answers    VARBINARY(4096) NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id_hash),
  KEY idx_expires (expires_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
