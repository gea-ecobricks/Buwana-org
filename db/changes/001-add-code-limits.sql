-- For the limits on emailed codes. The previous version of the code leaves both columns empty.
ALTER TABLE email_codes_tb
  ADD COLUMN address_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER email_hash,
  ADD COLUMN browser_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER address_hash;
