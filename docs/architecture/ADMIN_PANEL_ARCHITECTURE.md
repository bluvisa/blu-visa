# Blu Visa Admin Panel Architecture

Status: **Proposed for owner review.** This is the implementation reference for the admin panel. It records approved decisions, proposed technical choices, and deferred items. It contains no code, SQL, or migration numbers.

## How to read this document

Every statement carries one label:

- **Approved**: confirmed by the product owner. Either recorded in a source document (cited) or stated by the owner for this document (marked "owner decision, Task 0.8").
- **Owner-approved during architecture planning**: decisions from Tasks 0.1 to 0.6, approved in planning conversations. They have no written repository source. See the coverage note below.
- **Proposed**: a technical recommendation. It is not a requirement until the owner approves it.
- **Deferred**: intentionally unresolved. Do not implement a choice for these items. Listed in Section 14.
- **Open**: a gap with no decision recorded in any source. Not an approval of any option.

### Coverage note for Tasks 0.1 to 0.7

Three different things apply to Tasks 0.1 to 0.7. This document keeps them separate:

1. **No written repository deliverables.** The repository has no written output for Tasks 0.1 to 0.7. No statement in this document cites a repository file for those tasks.
2. **Owner-approved decisions from Tasks 0.1 to 0.6.** These were stated and approved in planning conversations. They are labelled **Owner-approved during architecture planning**. They are recorded as the owner stated them and are not verified against repository files.
3. **Task 0.7 read-only technical review.** Its recommendations are **Proposed** unless the owner approves them separately. None is labelled Approved in this document.

The document also records the decisions already stated in the four source database documents and the recovery notes (cited), and the owner decisions from Task 0.8.

## Source documents

These documents are preserved unchanged. They remain the detailed source of record. This document summarises them and does not replace them.

- [docs/database/admin-roles-permissions.md](../database/admin-roles-permissions.md): roles, permission matrix (Section 3), account rules, Activity Log, N11, N12, N13, N31.
- [docs/database/applications-orders.md](../database/applications-orders.md): orders, tickets, processing statuses, decisions 1 to 39, open items T1 to T18.
- [docs/database/documents-operations.md](../database/documents-operations.md): documents, final results, instructions, logging, open items Q8, Q11, Q13.
- [docs/database/services-packages.md](../database/services-packages.md): catalog, packages, N28, N29, backend-enforced rules.

Supporting documents:

- [docs/database/reference-data-plan.md](../database/reference-data-plan.md): reference-data migrations 006 to 010.
- [database/recovery/RECOVERY_NOTES.md](../../database/recovery/RECOVERY_NOTES.md): live database state, `postgres` execution policy, `supabase_admin` discrepancy (Discrepancy 6).
- Applied migrations: [003](../../database/migrations/003_permissions_and_updated_at.sql), [004](../../database/migrations/004_admin_users_and_activity_log.sql), [005](../../database/migrations/005_catalog_services_packages.sql).

## 1. Repository and project structure

- **Approved**: Top-level layout is `docs/`, `database/`, `frontend/`, `backend/`, `assets/`, `scripts/` ([README.md](../../README.md)).
- **Approved**: Migrations live in `database/migrations/` and are applied in numeric order. Each is reviewed before it runs.
- **Approved** (owner decision, Task 0.8): Migrations 001 to 005 are already used. Migrations 006 to 010 remain reserved for the reference-data plan. Admin authentication migrations come after 010. Visa route migrations move after the admin authentication migrations. **No migration numbers are assigned in this document.**
  - This supersedes the "011 onward" visa-route numbering in [reference-data-plan.md](../database/reference-data-plan.md) Section 4. That source text has not been edited (see Appendix B).
- **Approved**: Seeds live in `database/seeds/`. Reference data lives in `database/reference-data/`.
- **Approved** (project policy, [RECOVERY_NOTES.md](../../database/recovery/RECOVERY_NOTES.md)): Manual migrations run as role `postgres`. Do not use `supabase_admin` as the migration role. Do not rerun migrations 001 to 005 against the live database.
- **Proposed**: Admin panel code lives in `frontend/`. Server-only data-access modules sit in one folder that imports `server-only`.
- **Open**: Migration-history reconciliation for 003 to 005 (the Supabase history table has not been checked). See Section 14.

## 2. Frontend and backend architecture

- **Approved**: Planned stack is Next.js, TypeScript, Tailwind CSS, and shadcn/ui for the frontend and admin dashboard. Supabase provides PostgreSQL, Auth, Storage, RLS, and Edge Functions where appropriate ([README.md](../../README.md)).
- **Owner-approved during architecture planning**: The approved stack also includes Zod, used for input validation (Section 13).
- **Owner-approved during architecture planning**: Supabase Auth is the admin identity provider (Section 5).
- **Owner-approved during architecture planning**: Backend authorization uses `requireAdmin()`, which verifies identity, active admin status, and the current database role for sensitive requests.
- **Approved** (N11): Backend-only access. `anon` and `authenticated` have no direct table access to `admin_users`, `activity_log`, `services`, `packages`, or `package_items`. Access goes through `service_role`.
- **Approved** (N12): Supabase Auth is the identity provider. `admin_users.id` references `auth.users(id)`.
- **Owner-approved during architecture planning**: The `service_role` key is server-only. Browsers never receive it.
- **Proposed**: The Next.js server (Server Actions and Route Handlers) is the only component that uses the service-role key.
- **Proposed**: Authorization is enforced in server code and in the database. Middleware handles session refresh and redirects only. It is never the sole check.

## 3. Next.js application structure

- **Open**: App Router layout, route groups, and folder conventions. No decision recorded.
- **Proposed**: One admin area, reached only after login. Each page and Server Action checks authorization itself.
- **Owner-approved during architecture planning**: Sensitive admin requests are authorized through `requireAdmin()` (Section 2).
- **Proposed**: All Server Actions and Route Handlers are wrapped by one guard helper, so a handler cannot skip the check.
- **Open**: Whether the guard helper and `requireAdmin()` are the same helper.

## 4. Supabase connection and security strategy

- **Approved** (N31): Every new table gets explicit per-table REVOKE and GRANT statements. Default privileges are not relied on. RLS is enabled on every new table (pattern applied in migrations 004 and 005).
- **Approved** (N11, N29): Admin and operational tables (`admin_users`, `activity_log`, `services`, `packages`, `package_items`, and similar) use backend-only access. `anon` and `authenticated` have no table privileges and no policy on them.
- **Approved** (owner clarification): Public content tables may carry a narrowly scoped SELECT policy for published content only. The existing `countries`, `currencies`, `nationalities`, and `destinations` tables follow this pattern ([RECOVERY_NOTES.md](../../database/recovery/RECOVERY_NOTES.md), Current live state). Explicit per-table REVOKE and GRANT still applies to them.
- **Approved** (N29): `services`, `packages`, and `package_items` are not readable or writable by `anon` or `authenticated`.
- **Approved** (N28): Services and packages are never physically deleted. They are deactivated instead.
- **Approved** (owner decision, Task 0.8): Multi-step operations that need atomicity and row locks run as PostgreSQL RPC functions. They execute server-side only. Their execution permissions are explicitly restricted. They are never exposed to `public`, `anon`, or `authenticated`, and never executed directly from the browser. Implementation details and grants are defined with the relevant migrations.
- **Proposed**: The service-role key is stored in a server-only environment variable with no `NEXT_PUBLIC_` prefix. A rotation procedure is documented before launch.
- **Verified existence** ([RECOVERY_NOTES.md](../../database/recovery/RECOVERY_NOTES.md), Default privileges): `pg_default_acl` for `supabase_admin` in `public` lists all table privileges, sequence privileges, and `EXECUTE` on functions for `anon` and `authenticated`.
- **Effect not verified:** whether this affects any object depends on which role creates it. Migrations are run as `postgres` by policy, and the recorded `postgres` defaults give `anon` and `authenticated` no function grant. Whether `supabase_admin` creates any object in this project is not established (Section 14, item 7).
- **Proposed (not approved):** Every new function is revoked from `PUBLIC`, `anon`, and `authenticated`, then granted to `service_role`, and sets `search_path` explicitly. A possible reason is that public functions can be exposed as RPC endpoints. This has not been tested on this project.
- **Deferred**: Actual live Supabase JWT and Auth settings (Section 14, item 6).
- **Deferred**: `supabase_admin` default privileges (Discrepancy 6, Section 14, item 7).

## 5. Admin authentication

**Approved:**
- **Owner-approved during architecture planning**: Supabase Auth is the admin identity provider (consistent with N12).
- Account is locked for 15 minutes after 5 failed login attempts ([admin-roles-permissions.md](../database/admin-roles-permissions.md) Section 6).
- Admin session expires after 30 minutes of inactivity. The definition of "activity" is deferred (Section 14, item 2).
- Password recovery link is single-use, expires after 30 minutes, and is sent only to the registered email. A new request invalidates the previous link ([admin-roles-permissions.md](../database/admin-roles-permissions.md) Section 6, R17).
- Super Admin cannot view or directly set another admin's password.
- 2FA is out of MVP.

**Proposed:**
- Login goes through a server path that the backend controls. Otherwise failed attempts are invisible to the backend and the lock cannot be enforced ([admin-roles-permissions.md](../database/admin-roles-permissions.md) Section 8.4(c)). This needs owner approval.
- The failed-login counter and `locked_until` are stored on `admin_users`. `locked_until` is checked before any password verification. The counter resets on success and when a lock expires.
- Unknown and inactive emails return the same generic failure. Only known active admins are counted.
- Network errors are not counted as failed logins.
- Sessions are tracked server-side, so a disabled admin or a timed-out session is rejected at once. The session identifier comes from the JWT. Its presence on the live project is not verified.
- Redirect URLs for password reset are restricted to the admin domain.
- The first Super Admin is created by a one-off runbook step run as `postgres`, with a manual Activity Log entry. There is no public bootstrap route.
- Admin creation runs as one database function that creates the `admin_users` row and its Activity Log entry. If the database step fails after the auth user is created, the auth user is removed. This rolls back a failed creation. It is not deletion of an admin account and must be stated as an exception.

**Deferred:**
- Whether password reset clears an account lock (Section 14, item 5).
- JWT lifetime, recovery link settings, and `session_id` claim on the live project (Section 14, item 6).

**Open (no decision recorded):**
- Whether a login error for a locked account is generic. The Proposed position in Section 13 is generic, but it is not approved.
- Whether an admin can change their own password while logged in. Sources cover reset only.

## 6. Admin roles and authorization

**Approved:**
- Exactly four roles: Super Admin, Sales Admin, Operations Admin, Marketing Admin. Each account holds exactly one role ([admin-roles-permissions.md](../database/admin-roles-permissions.md) Sections 0 and 1).
- The permission matrix in [admin-roles-permissions.md](../database/admin-roles-permissions.md) Section 3 is the source of truth. A permission is granted only if a confirmed decision grants it. Anything else is No.
- Only Super Admin creates accounts, assigns or changes roles, disables, and reactivates (Section 6 of the source).
- Admins cannot edit their own account details. Admin accounts are never physically deleted through the panel.
- At least one active Super Admin must always exist. The last active Super Admin cannot disable their own account or have their role changed.
- Reactivation keeps the previous role, activity history, and assignment history.
- **Owner decision, Task 0.8:** Only Sales Admin and Super Admin can assign or transfer tickets, including assigning a ticket to themselves. The matrix takes precedence over the conflicting ticket rule in [applications-orders.md](../database/applications-orders.md) decision 21 (Appendix B).

Summary of the role boundaries (full detail in the matrix):

| Role | Summary |
|---|---|
| Super Admin | Full control. Creates and manages admins. Approves and executes refunds. Assigns open orders. Views all Activity Log entries. |
| Sales Admin | Customers, orders, payment information, all support tickets, refund requests (submit and track). No sensitive identity fields or documents. Cannot change processing status, catalog, or refund amounts. |
| Operations Admin | Traveler information and documents, visa and Arrival Card processing, final files and instructions, catalog (services and packages), referred tickets. No payments or refunds. Own Activity Log entries only. |
| Marketing Admin | Marketing content and SEO only. No access to customers, travelers, documents, tickets, catalog, or payments. Own Activity Log entries only. |

Operational rules that apply across roles:
- Only Operations Admin and Super Admin can set a Visa to `Rejected`, with a mandatory reason. The reason is sent to the customer and kept in the application history ([applications-orders.md](../database/applications-orders.md) decisions 38 and 39).
- Only Super Admin decides a refundable amount, approves a refund, or executes one. Sales Admin submits and tracks refund requests. Operations Admin provides processing-stage information (R7/R19).
- Operations Admin decides whether an Arrival Card issue is handled by correction or refund, and records the decision. Super Admin approves and executes any refund (R21).
- Each open order has one responsible Operations Admin. Only Super Admin assigns or reassigns it, and only to an active Operations Admin. Unassigned orders go to the Super Admin queue.
- Sales Admin and Super Admin can refer a ticket to Operations and transfer it back. Every referral and transfer is logged (R22).
- Disabling an admin takes effect immediately. Their open orders and tickets become Unassigned and go to the Super Admin queue. Completed orders are kept, with their history.

**Proposed:**
- The matrix is encoded once in code as a typed map from permission to allowed roles. A test compares it with the matrix. No external permissions framework.
- The role is read from `admin_users` on every request. It is never taken from the request body or token claims.
- Object-level checks apply on top of role checks. Operations sees only its assigned orders and referred tickets. Sales and Operations see only their own Activity Log entries.
- Critical writes repeat the role check inside the database function, using a row lock on the actor's row.
- The last-active-Super-Admin rule is enforced in the disable and role-change function by locking the set of active Super Admins.

**Deferred:**
- Whether a Super Admin can disable themselves or change their own role when other Super Admins exist (Section 14, item 3). The last-Super-Admin rule above remains approved.
- Whether Operations can view documents for unassigned orders (Section 14, item 4).

## 7. Language and internationalization

- **Approved**: Catalog stores `name_en` and `name_ar` for packages (migration 005). Countries store `name_ar` (migration 002, reconstructed; see [RECOVERY_NOTES.md](../../database/recovery/RECOVERY_NOTES.md)).
- **Owner-approved during architecture planning**: Admin panel UI is English only and LTR.
- **Owner-approved during architecture planning**: The customer-facing website is English and Arabic, served under `/en` and `/ar` with `next-intl`. English is the default.
- **Owner-approved during architecture planning**: Arabic customer-facing pages use RTL (Section 8).
- **Deferred** (Tasks 0.1 to 0.6, Section 14.1b): email and notification language; customer preferred-language storage; calendar and numeral conventions; marketing content and PDF localization.
- **Open**: Translation workflow and message catalog approach.

## 8. English and Arabic RTL/LTR support

- **Owner-approved during architecture planning**: The admin panel is LTR only.
- **Owner-approved during architecture planning**: Arabic customer-facing pages use RTL.
- **Proposed**: Set `dir` on the root element from the active locale, use logical CSS properties (start and end, not left and right), and test mixed-direction data such as Arabic names inside English layouts.
- **Open**: RTL behaviour of any component shared by English and Arabic pages. Not yet specified.

## 9. Font strategy

- **Owner-approved during architecture planning**: Lato for English text.
- **Owner-approved during architecture planning**: IBM Plex Sans Arabic for Arabic text.
- **Open**: Font loading method, fallback fonts, and licence verification.
- **Proposed**: Verify the licence of each font before it ships.

## 10. Database interaction and RPC strategy

**Approved:**
- Atomic checks against current database state, with row locks. Package fee validation, package activation, and service deactivation are validated inside the transaction ([services-packages.md](../database/services-packages.md) Section 3.1).
- Backend-only access (N11).
- Multi-step operations use PostgreSQL RPC, server-side only, with restricted execution (Section 4; owner decision, Task 0.8).
- The earlier question of direct database connection versus RPC for multi-step writes is answered by the RPC decision above for multi-step operations. Connection and pooling details for the server remain undocumented (Section 14).

**Proposed:**
- Multi-statement admin writes run as PL/pgSQL functions, called through RPC. The state change and its Activity Log entry commit or roll back together. The Supabase JS client cannot run multi-statement transactions.
- Functions set `search_path` explicitly and take only the values they need.
- Functions follow the grant pattern in Section 4.
- Rules that cannot be expressed as keys or checks are enforced in these functions, not in the browser ([services-packages.md](../database/services-packages.md) Section 3.1).

## 11. Activity logging and audit requirements

**Terminology:** "Activity Log" is the canonical term in this document. [applications-orders.md](../database/applications-orders.md) Section 2.7 and open item T13 use "audit trail" for the same concept. That is an older equivalent term.

**Approved** ([admin-roles-permissions.md](../database/admin-roles-permissions.md) Section 8, N13, migration 004):
- One generic, append-only `activity_log` table.
- Nine categories: admin accounts; catalog and reference data; orders and travelers; documents; payments and refunds; tickets; marketing and content; security events; system settings.
- Each entry records actor, action, timestamp, and before and after values where applicable.
- Logging is enforced server-side. Clients cannot suppress or change an entry.
- No admin role, including Super Admin, can update or delete an entry. The rule applies at database and backend levels.
- Super Admin views all entries. Sales, Operations, and Marketing admins view only entries where they are the actor.
- `actor_type` is `admin` or `system`. An `admin` row names the admin account. A `system` row does not.
- Viewing sensitive traveler information, documents, and historical versions is logged.
- Final file publishing, replacement, and deletion are logged. Ticket and order assignment and transfer are logged.

**Proposed:**
- Action names come from one typed list in code.
- A failed Activity Log write fails the action (fail closed).
- `before_data` and `after_data` pass through an allowlisted helper, so passport numbers and dates of birth are not stored there. Migration 004 asks for this; nothing in the database enforces it.
- Failed logins are recorded as `system` entries. The attempted email is not stored (the source recommends this, not yet approved).
- IP address and user agent for security events would need a future schema change.

**Open (no decision recorded):**
- Whether failed-login entries store the attempted email ([admin-roles-permissions.md](../database/admin-roles-permissions.md) Section 8.4(a); the source recommends no).
- Whether a failed login for a known admin is a `system` entry with the admin as entity, or another form (Section 8.4(b)).
- Trigger behaviour for append-only enforcement has not been tested ([RECOVERY_NOTES.md](../../database/recovery/RECOVERY_NOTES.md)).

## 12. Sensitive customer and traveler data protection

**Approved:**
- Sensitive identity fields (passport number, date of birth, national ID, or similar) are visible to Super Admin and Operations Admin only.
- Sensitive identity documents are viewable and downloadable by Super Admin and Operations Admin only. Document versions and their history are restricted the same way.
- Sales Admin can access general customer, traveler, and order information needed for sales and support.
- Sensitive files (passports, visas, traveler documents) are stored in private storage with controlled access: short-lived, authorized, and checked on the server ([applications-orders.md](../database/applications-orders.md) decision 18).
- Replacement uploads go to private temporary storage first. The existing final file is kept if the upload or validation fails. Once the replacement succeeds, the old file's bytes are deleted ([documents-operations.md](../database/documents-operations.md) Section 7.3).
- Temporary files that fail validation are deleted immediately. Only the error event is logged (documents-operations Section 4.3).
- Viewing and downloading sensitive documents is logged.

**Proposed:**
- One projection module on the server decides which fields each role receives. The service role bypasses column grants, so this module is the single place for field-level rules.
- Props and serialized data passed to the browser never include fields the current role may not see.
- Exports and search use the same projection module.
- Sensitive responses are sent with `Cache-Control: no-store` and are not stored in server caches.

**Deferred:**
- Access mechanism for private documents (server-streamed or signed URLs) and signed URL lifetime (Section 14, item 1; [applications-orders.md](../database/applications-orders.md) T7).
- Retention period (T10).
- Traveler field set (T14) and the full list of sensitive identity fields.

## 13. Error handling and validation principles

**Approved:**
- Phone numbers require an international country code. The structure is validated and numbers are stored in standard international format. Local numbers without a country code are rejected ([documents-operations.md](../database/documents-operations.md) Section 2.1).
- Address is a single free-text field ([documents-operations.md](../database/documents-operations.md) Section 2.1).
- Package and service validation returns a clear error that names the blocking package or service ([services-packages.md](../database/services-packages.md) Section 3.1).
- Failed temporary uploads are deleted and only the error event is logged (Section 12).
- **Owner-approved during architecture planning**: Zod is the input-schema validation library.

**Proposed:**
- All input is validated on the server. Client-side validation is for user experience only.
- Authorization failures return a generic response. The response does not reveal whether a record exists or which role applies.
- Authentication failures return the same generic message for unknown email, wrong password, disabled account, and locked account. This depends on the Open item in Section 5.
- Server errors are logged with an identifier. The client sees a generic message and that identifier.
**Open:**
- Whether customer-facing error messages are localized. The admin UI is English only.

## 14. Deferred decisions and open items

### 14.1 Deferred (owner list for this task; keep unresolved)

| # | Item | Where it applies |
|---|---|---|
| 1 | Private document access mechanism and signed URL lifetime | Sections 4, 12 |
| 2 | Exact definition of activity for the 30-minute inactivity timeout | Section 5 |
| 3 | Whether Super Admin can change their own role or disable their own account (when other Super Admins exist) | Section 6 |
| 4 | Operations access to documents belonging to unassigned orders | Section 6 |
| 5 | Whether password reset clears an account lock | Section 5 |
| 6 | Actual live Supabase JWT and Auth settings | Sections 4, 5 |
| 7 | `supabase_admin` default privileges discrepancy (RECOVERY_NOTES Discrepancy 6) | Section 4 |
| 8 | Customer authentication architecture | Whole document (admin check must never accept any authenticated user) |

### 14.1b Deferred from Tasks 0.1 to 0.6 (owner, planning)

These are deferred. Do not implement a choice for them.

- Email and notification language.
- Customer preferred-language storage.
- Calendar and numeral conventions.
- Marketing content and PDF localization.

### 14.2 Open items from the source documents (no decision recorded)

These are not on the owner's deferred list. They are recorded so they are not lost. None is approved.

- Translation workflow and message catalog approach (Section 7).
- Font loading method, fallback fonts, and licence verification (Section 9).
- Which events send email in addition to the panel (D1, T6). The language of notifications is deferred (Section 14.1b).
- Customer-facing error message localization (Section 13).
- Admin self password change (Section 5).
- Login error for locked accounts: generic or not (Section 5).
- Failed-login email storage and attribution (Section 11).
- Application and Order status derivation, and summary priority (applications-orders T15, T16, E1, E2).
- Refund status model (T17) and refund rules for standalone services (A3).
- Ticket timer mechanism and FIFO basis (T11, C2, C4).
- Document types per service and default maximum file count (documents-operations Q8). Re-issue of a visa (Q13). Drafts for cancelled requests (Q11).
- Migration-history reconciliation for 003 to 005 ([RECOVERY_NOTES.md](../../database/recovery/RECOVERY_NOTES.md)).
- Server connection and pooling details for RPC calls.

### 14.3 Resolved by owner decision in Task 0.8

- Migration numbering (Section 1).
- Ticket self-assignment conflict (Section 6).
- RPC for multi-step atomic writes, server-side only (Sections 4, 10).
- Owner-approved during architecture planning (Tasks 0.1 to 0.6): Admin UI English and LTR; customer site in English and Arabic via `next-intl` with English default; Arabic pages RTL; Lato and IBM Plex Sans Arabic; Supabase Auth as admin identity provider; `requireAdmin()`; Zod; `service_role` key server-only (Sections 2, 5, 7 to 9, 13).

## 15. Items not verified

- Nothing in this document has been checked against a running system. The items below are the verified scope.
- Migrations 003 to 005 were checked, read-only, for existence, ownership, RLS, grants, and triggers ([RECOVERY_NOTES.md](../../database/recovery/RECOVERY_NOTES.md)).
- Trigger behaviour has not been tested. In particular, append-only enforcement on `activity_log` has not been exercised.
- Migration-history records for 003 to 005 (the Supabase migration-history table) have not been checked.
- Live Supabase JWT, Auth, and session settings have not been checked (Section 14, item 6).
- `supabase_admin` default privileges: existence is verified; effect is not established (Section 4; Section 14, item 7).
- A fresh database rebuilt from migrations 001 to 005 has not been tested.
- Owner-approved decisions from Tasks 0.1 to 0.6 are recorded as stated by the owner, without repository citations. Task 0.7 recommendations are Proposed.

## Appendix A. Approved decisions (summary)

| Ref | Decision | Source |
|---|---|---|
| N11 | Backend-only access through `service_role` for admin and catalog tables | admin-roles-permissions Section 11 |
| N12 | Supabase Auth is the identity provider; `admin_users.id` references `auth.users(id)` | admin-roles-permissions Section 11 |
| N13 | One generic, append-only `activity_log` table | admin-roles-permissions Section 11 |
| N28 | Services and packages are never physically deleted | services-packages Section 10 |
| N29 | Catalog tables not readable or writable by `anon` or `authenticated` | services-packages Section 10 |
| N31 | Explicit per-table REVOKE and GRANT for new tables | admin-roles-permissions Section 11 |
| Matrix | Permission matrix is the source of truth; default No | admin-roles-permissions Sections 0 and 3 |
| Task 0.8 (1) | Migration numbering: 006 to 010 reserved; admin auth after 010; visa routes move after | Owner decision |
| Task 0.8 (3) | Ticket assign and transfer: Sales Admin and Super Admin only | Owner decision (matrix precedence) |
| Task 0.8 (4) | RPC for multi-step atomic writes, server-side only, restricted grants | Owner decision |
| Tasks 0.1 to 0.6 | Owner-approved during architecture planning: Supabase Auth as admin identity provider; `requireAdmin()`; `service_role` key server-only; Zod; Admin UI English and LTR; customer site English and Arabic via `next-intl` (English default); Arabic pages RTL; Lato and IBM Plex Sans Arabic | Owner statement (no repository citation) |
| Tasks 0.1 to 0.6 (deferred) | Email and notification language; customer preferred-language storage; calendar and numeral conventions; marketing content and PDF localization | Deferred, Section 14.1b |
| Task 0.8 (2) | Tasks 0.1 to 0.6 recorded as Owner-approved during architecture planning, without repository citations | Owner instruction |

## Appendix B. Source inconsistencies (recorded, not resolved in source)

| # | Conflict | Status |
|---|---|---|
| 1 | [applications-orders.md](../database/applications-orders.md) decision 21 lets admins assign tickets to themselves. The matrix lets only Sales Admin and Super Admin assign or transfer tickets. | Owner decision: the matrix takes precedence. Source not yet edited. |
| 2 | [reference-data-plan.md](../database/reference-data-plan.md) Section 4 numbers visa routes "011 onward". The owner decision moves them after admin authentication migrations. | Owner decision. Source not yet edited. |
| 3 | [documents-operations.md](../database/documents-operations.md) Section 2.4 says the role for requirement configuration is "not assigned". [admin-roles-permissions.md](../database/admin-roles-permissions.md) R6 assigns it to Super Admin and Operations Admin. | Admin doc is more recent and explicit. Source not yet edited. |
| 4 | [documents-operations.md](../database/documents-operations.md) Section 10 points to admin-roles Section 4 for Visa rejection roles. The rule is in Section 5. Minor cross-reference error. | Source not yet edited. |
| 5 | [admin-roles-permissions.md](../database/admin-roles-permissions.md) Section 11 (N31) says default privileges are not relied on. [RECOVERY_NOTES.md](../../database/recovery/RECOVERY_NOTES.md) records broad `supabase_admin` default privileges on live. | Deferred (Section 14, item 7). |
| 6 | "Audit trail" (applications-orders Section 2.7, documents-operations Section 2.7 reference) versus "Activity Log" (admin-roles Section 8). | Terminology only. "Activity Log" is canonical here. |

## Appendix C. Prior draft

This document replaces an earlier untracked draft at the same path. That draft listed the ticket self-assignment conflict as Open. It is now settled by the owner decision in Section 6. The RPC execution restriction is now Approved (Section 4); the function grant pattern remains Proposed. Recommendations from the earlier draft for items the owner has since deferred are not carried forward.
