# Changes to the database

`db/schema.sql` always describes the newest structure, for a new database. A database that already exists is changed by the files here instead.

When you change `db/schema.sql`, also add a file here that makes the same change:

- Name it with the next number, such as `001-add-idauth.sql`. Files run once each, in order.
- Never edit a file after it has been merged. Add another one.
- Keep the previous version of the code working, because a release that fails goes back to it. For example, add a column in one release, and remove the old one in a later release.

`deploy/bin/buwana-database` runs them, and records each one in `schema_changes_tb`.
