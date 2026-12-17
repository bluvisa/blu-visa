# Admin Roles & Permissions

Status: **Confirmed roles, permission matrix, account rules, disabled-admin rules, order and ticket ownership, password recovery, and Activity Log rules for MVP.** The genuine remaining open questions are listed in Section 9. This document is design only: it contains no migration and no SQL, policy, or trigger design. The admin-table migration is `database/migrations/004_admin_users_and_activity_log.sql`. It was applied manually to the live Supabase database through the SQL Editor as role `postgres` and verified with read-only queries on 2026-12-17 (see `database/recovery/RECOVERY_NOTES.md`, Migration status). Its migration-history record is not verified.

Last updated 2026-12-17 to finalize the design-discussion decisions on R4, R6–R8, R16–R19, order assignment, and the Activity Log.

Depends on:
- `docs/database/applications-orders.md`: orders, payments, refunds, cancellations, tickets, processing statuses, and the audit trail (Section 2.7).
- `docs/database/documents-operations.md`: traveler information, documents, additional requests, and final results.
- `docs/database/services-packages.md`: service and package catalog, prices, and activation.

---

## 0. Rules

- **Exactly four admin roles** are defined for MVP: Super Admin, Sales Admin, Operations Admin, and Marketing Admin. No other role is defined or implied by this document.
- A permission is **Yes** only if a confirmed decision grants it. Anything not granted is **No**. A cell marked **Open (R#)** is not decided; the question is listed in Section 9.
- **Own only** means the admin can see records where they are the actor. It grants no other access.
- Customers are not admins. Customer permissions are defined in the source documents (for example, saved travelers and tickets in `applications-orders.md`).

---

## 1. Role definitions

### 1.1 Super Admin
- Full system access and control.
- Creates admin accounts, assigns each account exactly one role, changes another admin's role, disables and reactivates admin accounts (Section 6).
- Manages document and traveler-information requirements (Section 3).
- Manages the service and package catalog, including prices, and payments.
- Approves cancellations and decides refundable amounts, approves refunds, and executes refunds (Section 2).
- Manages all support tickets.
- Assigns and reassigns open orders to Operations Admins (Section 7).
- Views all Activity Log entries (Section 5).

### 1.2 Sales Admin
- Manage sales, customers, orders, payment information and payment status, and support tickets (all tickets).
- Access general customer, traveler, and order information needed for sales and support (R20 resolved).
- **Cannot access sensitive identity fields** (passport number, date of birth, national ID, or similar).
- **Cannot view or download sensitive identity documents** (R4 resolved).
- **Submit and track refund requests.** Cannot decide the refundable amount, approve, or execute refunds.
- **Cannot create or edit services or packages.**
- **Cannot change service-processing statuses.**
- **Cannot view sensitive traveler documents or their historical versions.**
- Can view its own Activity Log entries only.

### 1.3 Operations Admin
- Access traveler information and documents.
- Review documents, view document versions, and request corrections (additional requests, `documents-operations.md` Section 5).
- Manage document and traveler-information requirements (Section 3).
- Initiate admin-initiated post-payment corrections (`documents-operations.md` Section 6.5; `applications-orders.md` decision 11).
- Manage Visa and Arrival Card processing, including **manually starting processing**.
- Provide processing-stage information for refund and cancellation reviews. Decisions belong to Super Admin.
- Decides whether an Arrival Card issue is handled through **correction or refund**, and records the decision, reason, responsible admin, and actions taken. Notifies the customer (R21 resolved).
- Work on the orders assigned to them, and on support tickets referred to Operations (Section 4).
- Publish final issued files and enter and edit Visa Usage Instructions and Arrival Card Instructions when preparing final results (`documents-operations.md` Sections 7.1 and 8).
- May **replace final issued files**.
- May set a Visa to **Rejected**, with a mandatory reason (`applications-orders.md` decisions 38–39; Section 5 of this document).
- **Create, edit, activate, and deactivate services and packages, including Government Fees and Blu Visa Service Fees.** Subject to the catalog rules in `services-packages.md` Section 0.1.
- **Cannot manage payments, refunds, or refundable amounts.**
- Can view its own Activity Log entries only.

### 1.4 Marketing Admin
- Manage marketing content and SEO only.
- **No access** to customer or traveler information, documents, operational processing, support tickets, catalog prices, or payment controls.
- Can view its own Activity Log entries only.

---

## 2. Restricted operations

These rules are confirmed and apply across all documents.

| Operation | Allowed roles | Source |
|---|---|---|
| Set a Visa to `Rejected` | Operations Admin, Super Admin only | Confirmed decision (Section 4) |
| Replace a final issued file | Operations Admin, Super Admin only | Confirmed decision; `documents-operations.md` Section 7.3 |
| Publish a final issued file | Operations Admin, Super Admin only | `documents-operations.md` Section 7.1 |
| Enter and edit Visa Usage Instructions and Arrival Card Instructions | Operations Admin, Super Admin only | `documents-operations.md` Section 8 (Q14) |
| Initiate an admin-initiated post-payment correction | Operations Admin, Super Admin only | `applications-orders.md` decision 11; `documents-operations.md` Section 6.5 (Q21) |
| Set service-processing status (general) | Operations Admin, Super Admin | Sales Admin cannot change it; Marketing Admin has no operational processing access |
| Manually start processing (`Ready for Processing` → `Processing`) | Operations Admin, Super Admin | Product owner decision (R3) |
| View sensitive traveler documents and historical versions | Operations Admin, Super Admin | Sales Admin and Marketing Admin cannot |
| Manage document and traveler-information requirements | Super Admin, Operations Admin | Product owner decision (R6) |
| Create, edit, activate, and deactivate services and packages, including Government Fees and Blu Visa Service Fees | Super Admin, Operations Admin | Product owner decision (R1) |
| Manage payment information and payment status | Super Admin, Sales Admin | Section 1.2 |
| Submit and track refund requests | Sales Admin, Super Admin | Product owner decision (R7/R19) |
| Provide processing-stage information for refund and cancellation reviews | Operations Admin, Super Admin | Product owner decision (R7/R19) |
| Decide refundable amount, approve, and execute a refund or cancellation | Super Admin only | Product owner decision (R7/R19) |
| Decide Arrival Card issue: correction or refund, record the decision, and notify the customer | Operations Admin; Super Admin (full system access) | Product owner decision (R21) |
| Assign and reassign an open order to an active Operations Admin, including Unassigned orders in the Super Admin queue | Super Admin only | Product owner decision (order assignment; R23) |
| Manage all support tickets | Super Admin, Sales Admin | Product owner decision (R8) |
| Work on support tickets referred to Operations | Operations Admin (and Super Admin) | Product owner decision (R8) |
| Refer a ticket to Operations and transfer it back | Sales Admin, Super Admin | Product owner decision (R22) |
| Create admin accounts, assign or change a role, disable or reactivate an account | Super Admin only | Section 6 |
| Reassign open orders and tickets from a disabled admin | Super Admin only | Section 7 |

---

## 3. Role-permission matrix

Legend: **Yes** = granted by a confirmed decision. **No** = not granted, or explicitly prohibited. **Own only** = visible only for records where the admin is the actor. **Open (R#)** = not decided; see Section 9.

| Area | Permission | Super Admin | Sales Admin | Operations Admin | Marketing Admin |
|---|---|---|---|---|---|
| **System** | Full system access and control | Yes | No | No | No |
| **Admin accounts** | Create admin accounts and assign exactly one role | Yes | No | No | No |
| **Admin accounts** | Change another admin's role | Yes | No | No | No |
| **Admin accounts** | Disable an admin account | Yes | No | No | No |
| **Admin accounts** | Reactivate a disabled admin account | Yes | No | No | No |
| **Admin accounts** | Edit own account details (self-service) | No | No | No | No |
| **Admin accounts** | Physically delete an admin account through the panel | No | No | No | No |
| **Customers** | Manage customers | Yes | Yes | No | No |
| **Traveler information** | View general customer and traveler information needed for sales and support | Yes | Yes | Yes | No |
| **Traveler information** | View sensitive identity fields (passport number, date of birth, national ID, or similar) | Yes | No | Yes | No |
| **Documents** | View or download sensitive identity documents | Yes | No | Yes | No |
| **Documents** | View document versions and their history | Yes | No | Yes | No |
| **Documents** | Review traveler documents (Approve or Reject) | Yes | No | Yes | No |
| **Requirements** | Manage document and traveler-information requirements (types, structured fields, conditions, select options) | Yes | No | Yes | No |
| **Orders** | Manage orders | Yes | Yes | No | No |
| **Orders** | Assign and reassign an open order to an Operations Admin | Yes | No | No | No |
| **Orders** | Self-assign an open order | No | No | No | No |
| **Orders** | Manage Visa and Arrival Card processing | Yes | No | Yes | No |
| **Payments** | Manage payment information and status | Yes | Yes | No | No |
| **Refunds** | Submit and track refund requests | Yes | Yes | No | No |
| **Refunds** | Provide processing-stage information for refund and cancellation reviews | Yes | No | Yes | No |
| **Refunds** | Decide refundable amount, approve, and execute a refund | Yes | No | No | No |
| **Cancellations** | Approve a customer cancellation request and set its refundable amount (decision 14) | Yes | No | No | No |
| **Processing** | Change service-processing status (general) | Yes | No | Yes | No |
| **Processing** | Set Visa to `Rejected` (with mandatory reason) | Yes | No | Yes | No |
| **Processing** | Manually start processing (`Ready for Processing` → `Processing`) | Yes | No | Yes | No |
| **Processing** | Request additional documents or information | Yes | No | Yes | No |
| **Processing** | Decide Arrival Card issue: correction or refund (decision 9), record the decision, and notify the customer | Yes | No | Yes | No |
| **Corrections** | Initiate admin-initiated post-payment correction request | Yes | No | Yes | No |
| **Final files** | Publish final issued file | Yes | No | Yes | No |
| **Final files** | Replace final issued file | Yes | No | Yes | No |
| **Final files** | Delete final issued file (as part of replacement) | Yes | No | Yes | No |
| **Instructions** | Enter and edit Visa Usage Instructions and Arrival Card Instructions | Yes | No | Yes | No |
| **Prices and catalog** | Create, edit, activate, and deactivate services and packages, including Government Fees and Blu Visa Service Fees | Yes | No | Yes | No |
| **Prices and catalog** | Physically delete a service or package (services and packages are deactivated instead, N28) | No | No | No | No |
| **Support** | Manage all support tickets | Yes | Yes | No | No |
| **Support** | Work on support tickets referred to Operations | Yes | No | Yes | No |
| **Support** | Assign and transfer tickets | Yes | Yes | No | No |
| **Support** | Refer a ticket to Operations and transfer it back (logged) | Yes | Yes | No | No |
| **Support** | Reassign tickets and open orders from a disabled admin | Yes | No | No | No |
| **Content** | Manage marketing content and SEO | Yes | No | No | Yes |
| **Audit** | View all Activity Log entries | Yes | Own only | Own only | Own only |
| **Audit** | Edit or delete Activity Log entries (through the panel or by any admin role) | No | No | No | No |

Notes on the matrix:
- Sales Admin is "No" for processing rows because decisions say it cannot change service-processing statuses. Requesting additional documents is part of processing and is therefore not granted.
- Operations Admin is "No" for payments, refunds, and refundable amounts, as stated in its role definition. Operations Admin decides correction or refund for Arrival Card issues (R21), but cannot decide refund amounts or execute refunds.
- Marketing Admin is "No" for every operational, customer, traveler, ticket, catalog, and payment row.
- "Self-assign an open order: No" applies the rule in Section 0, since no confirmed decision grants it.
- Ticket assign and transfer for Operations Admin is "No" because no confirmed decision grants it. Operations works on referred tickets (Section 4).

---

## 4. Support tickets

- **Super Admin and Sales Admin** manage all support tickets (R8 resolved).
- **Operations Admin** handles tickets that are referred to Operations.
- **Marketing Admin** has no access to support tickets.
- Ticket assignment and transfer history is preserved, and assignment changes are logged (`applications-orders.md` decision 21).
- A disabled admin's open tickets become Unassigned, and only Super Admin reassigns them (Section 7).

- **Sales Admin and Super Admin** can refer a ticket to Operations and transfer it back when needed (R22 resolved).
- Every referral and transfer, in either direction, is **logged** (Section 8).

---

## 5. Visa rejection

- Only **Operations Admin** and **Super Admin** may set a Visa to `Rejected` (`applications-orders.md` decision 38).
- A **rejection reason is mandatory** (decision 39).
- The reason is **communicated to the customer** (decision 39).
- The reason is **retained in the application history** (decision 39).
- After Visa rejection in a package, the customer receives the full standalone Arrival Card price, including government and Blu Visa service fees. Blu Visa absorbs any difference between that refund and the amount allocated to the Arrival Card in the package. The Visa amount is not refunded. This rule is finalized in `applications-orders.md`, decisions 7 and 37.

---

## 6. Admin accounts

Confirmed by the product owner:
- Only **Super Admin** creates admin accounts and assigns each account **exactly one role**.
- Only **Super Admin** can change another admin's role, disable an account, or **reactivate** a disabled account.
- A reactivated admin keeps their **previous role**, **activity history**, and **assignment history**.
- Admins **cannot edit their own account details**. Self-service account management is out of MVP.
- **No physical deletion** of admin accounts through the panel.
- **At least one active Super Admin must always exist.** The last active Super Admin cannot disable their own account or have their role changed.
- **Password recovery** uses a single-use link sent to the registered email. The link **expires after 30 minutes**. **A new request invalidates the previous link.**
- **Super Admin cannot view or directly set another admin's password.**
- **2FA is out of MVP.**
- **Login lockout:** the account is locked for **15 minutes after 5 failed login attempts**.
- **Session timeout:** admin sessions expire after **30 minutes of inactivity**.

---

## 7. Disabled admins and assignments

### 7.1 Disabling
- Disabling an admin **takes effect immediately**. Access is removed at once.
- **Assigned orders and tickets are not deleted.**
- Open orders and tickets assigned to the disabled admin become **Unassigned**.
- **Super Admin** can reassign those open orders and tickets to another admin.
- **Completed orders are preserved**, as are their assignment history and audit records.
- Reactivating the admin does not automatically restore the orders or tickets that became Unassigned. Reassignment is a Super Admin action (Section 6).

### 7.2 Order assignment
- Each **open** order can have **one responsible Operations Admin**.
- **Super Admin** assigns and reassigns that responsibility. Assignment is only to an **active** Operations Admin.
- **Unassigned orders** (including orders returned to Unassigned when their assignee is disabled) go to the **Super Admin queue**. Only Super Admin can assign them to an active Operations Admin (R23 resolved). Assignment history is preserved.
- Each assignment and transfer is logged (Section 8).

Other ticket assignment rules that already apply: previous assignment and message history are preserved, and a ticket is made available for reassignment after reopening or a customer reply (`applications-orders.md` decisions 21 and 24–26).

---

## 8. Activity Log

### 8.1 Event categories

All of the following categories are logged. Each entry records **actor, action, timestamp, and before/after values** where applicable.

1. **Admin accounts:** creation, role assignment and change, disabling, reactivation.
2. **Catalog and reference data:** creation, edits, fee changes, activation, and deactivation of services and packages; changes to reference data.
3. **Orders and travelers:** order creation and status-relevant changes; order and ticket assignments and transfers; post-payment corrections; traveler information changes.
4. **Documents:** review decisions, rejection reasons, viewing of documents and historical versions, final file publishing, replacement, and deletion, and Visa Usage and Arrival Card Instructions changes.
5. **Payments and refunds:** payment information and status changes; refund requests, approvals, and execution; cancellation decisions and refundable amounts; Arrival Card correction-or-refund decisions.
6. **Tickets:** ticket creation, assignment, transfer, referral to Operations, transfer back, and closure.
7. **Marketing and content:** marketing content and SEO changes.
8. **Security events:** login lockouts, password recovery requests, and session timeouts.
9. **System settings:** changes to system-wide settings.

### 8.2 Recording and enforcement

- Logging is **enforced server-side**. The client cannot suppress or alter an entry.
- Actions already listed in this document are logged, including:
  - viewing of sensitive traveler information and any document or historical version;
  - additional requests (creation, cancellation, completion);
  - admin-initiated post-payment correction requests, with their initiator, reason, affected fields, decision, customer response, and timestamps;
  - manual start of processing, with the responsible admin;
  - final file publishing, replacement, and deletion (`documents-operations.md` Section 7.3);
  - ticket assignment and transfer (`applications-orders.md` decision 21);
  - order assignment and transfer (Section 7.2);
  - Arrival Card correction-or-refund decisions, with the decision, reason, responsible admin, actions taken, and customer notification (R21).
- This matches `documents-operations.md` Section 9.3 for the document-related entries.

### 8.3 Immutability and visibility

- The Activity Log is **append-only at the database and backend levels**.
- **No admin role can update or delete a record.** This applies to Super Admin too.
- **Infrastructure-level database administration is outside panel permissions.** This document does not grant or restrict it.
- **Super Admin** can view all Activity Log entries.
- **Each other admin** (Sales, Operations, Marketing) can view only the entries where they are the actor.

The term "Activity Log" refers to the record set above. `applications-orders.md` Section 2.7 uses "audit trail" for the same concept. Storage is resolved: one generic, append-only `activity_log` table (N13, which resolves `applications-orders.md` T13; see Section 8.4 and Section 11).

### 8.4 Storage and actor model

- **Storage (N13):** one generic `activity_log` table holds all categories in 8.1. Per-entity history tables are not part of this design.
- **Actors:** each row has `actor_type` of `admin` or `system`. An `admin` row must name the admin account. A `system` row must not name one. The schema permits both.
- **System events without an admin actor** are recorded as `actor_type = system`, with no admin account. Failed logins for an email that matches no admin account are an example. No non-existent admin actor is needed.
- **Append-only:** no role can UPDATE, DELETE or TRUNCATE a row (8.3; N31).
- **Customers:** customer actors are not in the schema yet. Section 2.7 of `applications-orders.md` requires customer changes to be logged, so a later migration must add them. This is an additive change.
- **Not yet decided (no approval recorded):**
  - (a) Whether a failed-login entry stores the attempted email. Recommended: no. The entry records the action and time only.
  - (b) Whether a failed login for a known admin is recorded as a `system` entry, with the admin as the entity, or as an `admin` entry. An `admin` entry needs an authenticated admin, so it is not possible before sign-in succeeds.
  - (c) Where login attempts are observed. If clients sign in directly with Supabase Auth, the backend never sees failed attempts and cannot log them or enforce the lockout in 6. Login must go through a path the backend controls, or a Supabase Auth hook must be used. Not decided.

---

## 9. Open questions

Only genuine open questions remain. Each is a real gap in the confirmed decisions, not a question that can be answered from this document.

No open questions remain in this revision. R21 was resolved in this revision; see Section 9.1.

### 9.1 Resolved in this revision

| Former question | Resolution | Source |
|---|---|---|
| R21: Arrival Card correction or refund | Operations Admin decides whether an Arrival Card issue is handled through correction or refund, and records the decision, reason, responsible admin, and actions. Super Admin determines and approves the refund amount and executes the refund. The customer is notified. | Product owner decision (Sections 1.3, 2, 3, 8) |
| R20: Sales access to identity fields | Sales Admin cannot access sensitive identity fields (passport number, date of birth, national ID, or similar). It can access general customer, traveler, and order information for sales and support. | Product owner decision |
| R22: Ticket referral to Operations | Sales Admin and Super Admin can refer tickets to Operations and transfer them back. Every transfer is logged. | Product owner decision (Section 4) |
| R23: Unassigned orders | Unassigned orders go to the Super Admin queue. Only Super Admin assigns them to an active Operations Admin. Assignment history is preserved. | Product owner decision (Section 7.2) |
| R24: Infrastructure database access | Deferred. Out of current admin-panel scope. Not defined in this document. | Product owner decision |
| R4: Sales access to traveler information | Sales Admin accesses general customer and traveler information needed for sales and support. Cannot view or download sensitive identity documents. Field-level scope is resolved in R20. | Product owner decision |
| R6: Requirement configuration | Super Admin and Operations Admin manage document and traveler-information requirements. | Product owner decision |
| R7 (refunds and cancellations) | Sales submits and tracks refund requests. Operations provides processing-stage information. Super Admin decides the refundable amount, approves, and executes. The Arrival Card correction-or-refund choice belongs to Operations Admin (R21). | Product owner decision (R7/R19) |
| R8: Ticket handling | Super Admin and Sales Admin manage all tickets. Operations handles tickets referred to Operations. Marketing has no access. The referral act is resolved in R22. | Product owner decision |
| R16: Reactivation | Only Super Admin reactivates disabled admins. Previous role, activity history, and assignment history are preserved. | Product owner decision (Section 6) |
| R17: Password recovery link lifetime | Single-use, expires after 30 minutes, and a new request invalidates the previous link. | Product owner decision (Section 6) |
| R18: Activity Log categories and immutability | Nine approved categories (Section 8.1). Append-only at database and backend levels. No admin role can update or delete records. Infrastructure administration is outside panel permissions. | Product owner decision (Section 8) |
| R19: Refund approval (duplicate of R7) | Merged into R7. Super Admin decides, approves, and executes. | Product owner decision |
| Order assignment | Each open order has one responsible Operations Admin. Super Admin assigns and reassigns. Unassigned on disabling of the assignee. Completed orders and history preserved. Logged. | Product owner decision (Section 7.2) |
| R1, R2, R3, R5, R9–R15 | As recorded in the previous revision. | Product owner decisions (previous revision) |
| Earlier matrix cells "Open (R2)", "Open (R5)", "Open (R7)" for Sales and Operations on refunds and cancellations | Set to No, or Yes where a decision grants it. | Section 3 |

---

## 10. Changes to the previous revision

- Section 1: role definitions now include the Super Admin reactivation right, Sales Admin's general traveler-information access, Operations Admin's requirement management and order work, and Marketing's removal from ticket access.
- Section 2: rows added for requirements, order assignment, ticket handling, and reactivation.
- Section 3: matrix rows updated for R4, R6–R8, R16, order assignment, and the Activity Log. The Sales cells for refund execution and cancellations are now No. The Open cells for refund approval are resolved.
- Section 4: new section for support tickets.
- Section 7: disabled-admin rules extended with completed orders, order assignment, and the reactivation note.
- Section 8: Activity Log categories and the append-only rule added.
- Section 9: R20, R22, R23, and R24 were resolved in the prior revision. R21 is resolved in this revision. R24 is deferred, out of admin-panel scope. No open questions remain.
- Section 8.4 added (storage and actor model). Section 11 added (technical decisions N11, N12, N13, N31). `applications-orders.md` T13 marked resolved.

---

## 11. Technical decisions for the database

Approved by the project owner on 2026-12-17. These are recorded here so migration headers have one place to point to.

| Code | Decision | Applies to |
|---|---|---|
| N11 | Backend-only access. `anon` and `authenticated` have no direct table access to admin or catalog data. Access goes through `service_role`. | `admin_users`, `activity_log`, `services`, `packages`, `package_items` |
| N12 | Supabase Auth is the identity provider. `admin_users.id` references `auth.users(id)`. | `admin_users` |
| N13 | Activity logging uses one generic, append-only `activity_log` table. Resolves `applications-orders.md` T13. | `activity_log` |
| N28 | Services and packages are never physically deleted; they are deactivated instead. Historical references and relationships are preserved. | `services`, `packages`, `package_items` |
| N31 | Explicit per-table REVOKE statements are the permission pattern for new tables. Default privileges are not relied on. | All new tables |

N29 (backend-only catalog access) and N28 (no physical deletion of services or packages) are recorded in `services-packages.md` Section 10.
