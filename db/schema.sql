-- Buwana 2.0's own database (MySQL 8.4).

-- oidc-provider's sessions, logins in progress, codes, tokens and grants.
CREATE TABLE IF NOT EXISTS oidc_records_tb (
  model       VARCHAR(40)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_hash     CHAR(64)     CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payload     JSON         NOT NULL,
  grant_id    VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NULL,
  uid         VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NULL,
  consumed_at BIGINT UNSIGNED NULL,
  expires_at  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (model, id_hash),
  KEY idx_grant (grant_id),
  KEY idx_uid (model, uid),
  KEY idx_expires (expires_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
