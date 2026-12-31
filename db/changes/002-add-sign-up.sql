-- For sign-up. The previous version of the code uses neither.
ALTER TABLE email_codes_tb
  MODIFY COLUMN purpose ENUM('login', 'reset', 'sign_up') NOT NULL;

CREATE TABLE IF NOT EXISTS sign_ups_tb (
  id_hash    CHAR(64)       CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  answers    VARBINARY(4096) NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id_hash),
  KEY idx_expires (expires_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
