# Reconstructed baseline SQL (recovery artifacts)

This folder holds two SQL files that were **reconstructed from a live schema snapshot**. They are **not** the original historical migrations.

| File | Contents | Provenance |
|---|---|---|
| `001_initial_schema.sql` | `currencies`, `countries` (without `name_ar`), `nationalities`: definitions, keys, indexes, RLS, policies, SELECT grants | Reconstructed from `database/recovery/live_schema_public.sql`. The original SQL was run manually in Supabase and was never saved to Git. |
| `002_destinations.sql` | `countries.name_ar`, `destinations`: definitions, keys, indexes, RLS, policy, SELECT grant | Same as 001. The 001/002 split is inferred, not confirmed. |

## Rules for these files

- **Do not describe these files as the original migrations.** The original SQL for 001 and 002 is not in Git.
- **Do not run these files against any database without review.** They are not a verified rebuild script.
- **Do not claim they are safe to run against the current live Supabase database.** The live database already contains the objects they create. Rerunning them would fail or duplicate state.
- A fresh rebuild from 001 to 005 has **not** been tested (see `database/recovery/RECOVERY_NOTES.md`, Rebuild vs. recovery).
- The SQL statements in these files are kept exactly as reconstructed. Any correction is a new, reviewed change, not an edit in place.

## Relationship to the manually applied migrations

| Set | Location | Status |
|---|---|---|
| Reconstructed baseline / recovery SQL: 001 and 002 | `database/recovery/reconstructed/` | Reconstructed from the live snapshot. Require review before any use. |
| Actual manually applied migrations: 003, 004 and 005 | `database/migrations/` | Applied manually in the Supabase SQL Editor as role `postgres` and live-verified read-only on 2026-12-17. Migration-history records not verified. |

Migrations 003, 004 and 005 keep their numbers and location. They are not renumbered.

See `database/recovery/RECOVERY_NOTES.md` for the full provenance, verification record, and open items.
