# Visa Price-Rule Multi-Row Overlap Test Scenarios

Status: **Specification only. NOT EXECUTED.** No SQL in this document has been run against any database. Migration 013 is applied to the live Supabase database (executed successfully 2026-12-21); these overlap test scenarios and `database/scripts/visa_price_rule_overlap_tests.sql` remain unexecuted and require a controlled test environment.

Scope: `public.visa_price_rules` (effective) and `public.visa_pending_price_rules` (pending), with their overlap guards in `database/migrations/013_routes_visa_configuration_document_library.sql`.

## 1. Implemented guard behavior

Migration 013 now uses statement-level `AFTER INSERT` and `AFTER UPDATE` triggers with transition tables:

- `visa_price_rules_prevent_overlap_trg` (`AFTER INSERT`) and `visa_price_rules_prevent_overlap_update_trg` (`AFTER UPDATE`) call `public.visa_price_rules_prevent_overlap()`.
- `visa_pending_price_rules_prevent_overlap_trg` (`AFTER INSERT`) and `visa_pending_price_rules_prevent_overlap_update_trg` (`AFTER UPDATE`) call `public.visa_pending_price_rules_prevent_overlap()`.
- Both insert triggers and both update triggers use `REFERENCING NEW TABLE AS new_rows` and `FOR EACH STATEMENT`.
- Each trigger function:
  1. Locks every affected combination row in deterministic order (`ORDER BY service_id, processing_level, entry_type FOR UPDATE`) in the matching combination table (`visa_combinations` or `visa_pending_combinations`).
  2. Rejects overlapping rows within `new_rows` itself (multi-row INSERT / multi-row UPDATE).
  3. Rejects overlaps between `new_rows` and pre-existing rows of the same table whose IDs are not in `new_rows`.
  4. Preserves inclusive age boundaries (`min_age <= other.max_age`, `other.max_age >= min_age`), treats `NULL max_age` as unbounded (`2147483647`), scopes checks to the same `(service_id, processing_level, entry_type)`, and raises SQLSTATE `23514` with message `Visa age price rules must not overlap for this combination.`
- Effective and pending guards use their own tables and combination tables, so they remain fully separate.

## 2. Fixtures

Run each scenario in a transaction that is rolled back at the end. Use a savepoint around a rejected statement so the fixture rows remain available while verifying the error and row counts.

Required fixture for both table pairs (effective and pending):

- One Visa service in `public.services` with `service_type = 'visa'`.
- One enabled processing option (`standard`) in `visa_processing_options` / `visa_pending_processing_options`.
- One enabled entry option (`single`) in `visa_entry_options` / `visa_pending_entry_options`.
- One enabled combination `(standard, single)` in `visa_combinations` / `visa_pending_combinations`.
- One additional enabled combination `(standard, double)` for the independent-combination scenario.
- Pending price-rule inserts must satisfy `visa_pending_price_rules_combination_fkey` against `visa_pending_combinations`; effective inserts must satisfy `visa_price_rules_combination_fkey` against `visa_combinations`.
- Effective and pending price-rule tables are separate; ranges in one table must not block the other table.

All test inserts omit `id` so `gen_random_uuid()` assigns distinct IDs. Set `government_fee_usd_cents = 1000` and `service_fee_usd_cents = 2000` unless stated otherwise.

## 3. Single-session regression scenarios

Run every scenario below once against `public.visa_price_rules` and once against `public.visa_pending_price_rules` with the matching fixture rows.

| ID | Scenario | Table(s) | Pre-existing rows for combination | Statement under test | Expected result |
| --- | --- | --- | --- | --- | --- |
| E1 | Single-row INSERT overlaps committed row | Effective + pending | `[0, 17]` | Insert one row `[10, 20]` | Rejected: SQLSTATE `23514`, overlap message, 0 rows added |
| E2 | Multi-row INSERT, mutually overlapping rows | Effective + pending | none | Single `INSERT` of `[0, 17]` and `[10, 20]` | Entire statement rejected with SQLSTATE `23514`; neither row persists |
| E3 | Multi-row INSERT, duplicate identical ranges | Effective + pending | none | Single `INSERT` of `[0, 17]` twice | Entire statement rejected with SQLSTATE `23514`; no rows persist |
| E4 | Multi-row INSERT, contiguous non-overlapping ranges | Effective + pending | none | Single `INSERT` of `[0, 17]` and `[18, NULL]` | Both rows inserted |
| E5 | Multi-row INSERT, inclusive boundary overlap | Effective + pending | none | Single `INSERT` of `[0, 18]` and `[18, NULL]` | Entire statement rejected with SQLSTATE `23514` (age 18 is in both ranges) |
| E6 | Multi-row INSERT, second row overlaps a previously committed row | Effective + pending | `[0, 17]` | Single `INSERT` of `[18, NULL]` and `[17, 25]` | Entire statement rejected with SQLSTATE `23514`; neither new row persists |
| E7 | Multi-row UPDATE makes two existing rows overlap | Effective + pending | `[0, 17]` and `[18, NULL]`, two distinct IDs | One `UPDATE` setting the first row to `[0, 20]` and the second row to `[18, NULL]` | Entire statement rejected with SQLSTATE `23514`; both rows keep their previous ranges |
| E8 | Multi-row INSERT, different combination same service | Effective + pending | none for `(standard, single)` | Single `INSERT` of `[0, 17]` into `(standard, single)` and `[10, 20]` into `(standard, double)` | Both rows inserted; overlap check is scoped per combination |
| E9 | Cross-table isolation | Effective + pending | Effective has `[0, 17]` for the combination | Single `INSERT` into pending of `[10, 20]` for the same combination | Insert succeeds in the separate pending table |
| E10 | Multi-row INSERT with one row overlapping an unbounded final rule | Effective + pending | `[0, NULL]` | Single `INSERT` of `[18, 30]` and `[31, 40]` | Entire statement rejected with SQLSTATE `23514` |
| E11 | Single-row UPDATE overlaps a different committed row | Effective + pending | `[0, 17]` and `[18, NULL]` | Update the second row to `[10, NULL]` | Rejected with SQLSTATE `23514`; both rows unchanged |

Notes:

- E7 exercises the `AFTER UPDATE` transition table. Both updated rows are in `new_rows`; the trigger compares them with each other and with unmodified rows.
- E8 verifies the combination predicates in the trigger are preserved. Effective and pending tables use their own processing/entry options, so add the `double` option and combination in both fixtures before running E8.
- E9 verifies no cross-table check exists between effective and pending rules.

## 4. Concurrent transaction scenarios

Concurrent transactions for the same combination must be tested with two independent database sessions (for example, two SQL Editor tabs/connections), both using the default `READ COMMITTED` isolation level. Replace session placeholders with real fixture IDs/rows.

| ID | Scenario | Session A | Session B | Expected result |
| --- | --- | --- | --- | --- |
| C1 | Concurrent conflicting INSERTs, same combination | `BEGIN; INSERT` `[0, 17]`; keep transaction open | `BEGIN; INSERT` `[10, 20]`; blocks on the combination row lock | Commit A. B resumes, sees A's committed row, and fails with SQLSTATE `23514`; B rolls back and inserts 0 rows |
| C2 | Concurrent conflicting INSERTs where A rolls back | `BEGIN; INSERT` `[0, 17]`; keep transaction open | `BEGIN; INSERT` `[10, 20]`; blocks on the combination row lock | Roll back A. B resumes, passes validation, and commits one row |
| C3 | Concurrent non-overlapping INSERTs | `BEGIN; INSERT` `[0, 17]` | `BEGIN; INSERT` `[18, NULL]`; blocks, then proceeds | Commit A, then B commits; both rows persist |
| C4 | Concurrent conflicting multi-row INSERTs | `BEGIN; INSERT` `[0, 17]` | `BEGIN; INSERT` `[10, 20], [21, NULL]`; blocks | Commit A. B fails with SQLSTATE `23514` atomically; none of B's rows persist |

Run C1–C4 against both `visa_price_rules` and `visa_pending_price_rules` using the matching combination tables. A deadlock involving writes to multiple combinations in different orders may surface as SQLSTATE `40P01`; that is a safe serialization failure, not a data-integrity violation.

## 5. Assertions for each scenario

After the statement (inside the savepoint/transaction):

1. **Rejected scenarios** (E1, E2, E3, E5, E6, E7, E10, E11, C1, C4): assert SQLSTATE `23514` and exception message `Visa age price rules must not overlap for this combination.`; assert the table row count and row contents equal the pre-statement fixture, proving atomic rollback of the whole multi-row operation.
2. **Accepted scenarios** (E4, E8, E9, C2, C3): assert no exception and assert the exact expected rows exist for each combination.
3. Verify triggers remain enabled and the transaction can roll back cleanly without leaving fixture rows.

Suggested assertion shape (not executed):

```sql
BEGIN;
-- create fixture rows; then
SAVEPOINT scenario;
-- execute the statement under test
-- record SQLSTATE and row count for the current combination
ROLLBACK TO SAVEPOINT scenario;
ROLLBACK;
```

## 6. Test artifacts and exit criteria

- The focused PostgreSQL test script to run later in the controlled test environment is `database/scripts/visa_price_rule_overlap_tests.sql`. It has **not** been executed.
- Static checks in `database/scripts/test_migration_013_verification.py` verify the trigger definitions, transition-table usage, deterministic locking, isolation, validation preservation, and scenario coverage.
- The suite passes only when E2, E3, E5, E7, E10, E11, and C1/C4 are rejected atomically with SQLSTATE `23514` on both `public.visa_price_rules` and `public.visa_pending_price_rules`, all accepted scenarios succeed, and no fixture rows remain after rollback.

## 7. Current status

- Migration 013 is applied to the live Supabase database (executed successfully 2026-12-21). The scenarios in this document and `database/scripts/visa_price_rule_overlap_tests.sql` have **not** been executed.
- No database connection was made and no SQL was executed for this test suite; postflight security audit and live RPC integration verification of Migration 013 are separate pending items.
