# Applications & Orders: MVP Requirements and Architecture

Status: **Proposed. Confirmed decisions are listed in Section 1. Everything else is a proposal or an open question.** Last updated 2026-12-15 to add the confirmed processing-status, derived-status, and ticket-queue decisions (Sections 1.7–1.9), and the Arrival Card entry, Visa rejection, and rejection-authority decisions (Section 1.10). No migration written for this scope. Migrations 001–005 are applied to the live Supabase database (see `database/recovery/RECOVERY_NOTES.md`, Migration status), but none of them creates order, payment, refund, or ticket tables. No SQL in this document.

Depends on:
- `docs/database/services-packages.md`: services, packages, package items, derived package pricing, and order pricing snapshots (Section 7 of that document). This document does not repeat those rules; it references them.
- `docs/database/reference-data-plan.md`: Stripe charges in EUR, catalog prices in USD, and the payments direction.
- `database/recovery/RECOVERY_NOTES.md`: `countries` and `nationalities` definitions (migrations 001–002 are reconstructed).
- `docs/database/documents-operations.md` and `docs/database/admin-roles-permissions.md`: document review, final results, and the admin roles that may set Visa status and refund-related operations.

---

## 0. Scope

In scope: how a purchase becomes an order, how travelers and their applications are created and processed, how payments, refunds, cancellations, corrections, and support tickets relate to those records, what must be stored to keep the history auditable, and which processing statuses the order system tracks and derives.

Out of scope for this document:
- Service and package catalog design (see `services-packages.md`).
- Exact payment provider integration, webhooks, and exchange-rate sourcing (see Section 9).
- Visa and Arrival Card government submission and approval rules. The processing statuses the order system tracks are in scope (Section 3.3).
- Pre-purchase support (handled by the AI support agent and WhatsApp, not by this domain).
- UI layout.

---

## 1. Confirmed decisions

These are the decisions provided by the product owner. They are not to be reinterpreted. Where a confirmed decision leaves a detail open, that detail is listed in Section 9 or 10 rather than filled in here.

### 1.1 Orders and travelers

1. Each purchase creates one order. An order contains either one standalone service or one package.
2. One order can contain multiple travelers. All travelers in an order receive the same selected service or package.
3. Pricing is per traveler. Total order price = per-traveler price × traveler count.
4. The buyer and the travelers are separate entities. A buyer can purchase services for other people.
5. Each traveler has an independent application/case. Each service application is processed independently.

### 1.2 Package processing and refunds

6. For a Visa + Arrival Card package, process Visa first. Process Arrival Card only after Visa approval.
7. If Visa is rejected, do not process Arrival Card for that traveler. Refund the full standalone Arrival Card price, including its government fee and Blu Visa service fee, even when purchased in a discounted package. The refund may exceed the amount allocated to the Arrival Card within the package; Blu Visa absorbs the difference from its own revenue and margin. The Visa amount is not refunded.
8. The entire package is paid upfront. Arrival Card requires no additional payment after Visa approval.
9. If Arrival Card encounters a problem, **Operations Admin** decides whether information correction or a refund is appropriate. If a refund is chosen, **Super Admin** determines and approves the refund amount and executes the refund. The decision, reason, responsible admin, actions taken, and customer notification are recorded.

### 1.3 Payment and information editing

10. Preserve order and traveler information after payment failure. Allow payment retry without re-entering information.
11. Traveler information is editable before successful payment. After payment, corrections require a request and admin approval, with a complete audit history. A correction request can be **customer-initiated** or **admin-initiated**. Admin-initiated correction requests may be started only by Operations Admin or Super Admin (`admin-roles-permissions.md`). Each correction record stores the initiator, reason, affected fields, admin decision, customer response, and timestamps (`documents-operations.md` Section 6.5).

### 1.4 Saved travelers

12. Customers can save travelers in their account, reuse them in future orders, and soft-delete them from the selectable list. Historical order snapshots must remain unchanged.

### 1.5 Order visibility and cancellation

13. Customers can view order history and individual traveler/service statuses.
14. Customers can request cancellation of an entire order or an individual traveler's application. The admin reviews the processing stage and decides whether to approve cancellation and the refundable amount.

### 1.6 Notifications

15. Notifications are delivered in the customer panel and by email.

### 1.7 Support tickets

16. Support tickets are available only to customers with orders. Pre-purchase support is handled through the AI support agent and WhatsApp.
17. An order can have multiple independent tickets. Tickets may relate to an order or an individual traveler/application.
18. Tickets support messages and file attachments. Sensitive files must use private storage and controlled access.
19. Only customers can manually close tickets. Tickets automatically close after 72 hours without a customer reply following an admin response. Customers can reopen closed tickets.
20. Ticket categories: payment/refund, traveler information/documents, Visa status, Arrival Card status, cancellation, other.
21. All tickets have equal priority and are handled through a shared FIFO queue. Admins can assign tickets to themselves and transfer them to other admins. Assignment history must be recorded.
22. Ticket statuses: Open, Assigned, Waiting for Customer, Closed.
23. Customers can rate closed tickets from 1 to 5 stars and optionally leave a comment. One rating per ticket; ratings cannot be edited after submission.
24. Reopening a closed ticket sets it to Open and places it at the end of the FIFO queue.
25. When a customer replies to a Waiting for Customer ticket, the ticket is set to Open and placed at the end of the FIFO queue.
26. Previous assignment and message history are preserved. The ticket is made available for reassignment.
27. A customer reply stops the previous 72-hour auto-close timer.

### 1.8 Service processing statuses

28. Visa processing statuses: Pending Review, Correction Required, Ready for Processing, Processing, Approved, Rejected, Cancelled.
29. Arrival Card processing statuses: Pending Visa Approval, Pending Review, Correction Required, Ready for Processing, Processing, Completed, Cancelled.
30. If Visa is Rejected, the related Arrival Card is automatically set to Cancelled, and the applicable refund is initiated as a separate financial operation. Refund status is not part of service processing status.

### 1.9 Derived statuses

31. Application Status is automatically derived from the traveler's service statuses. Values: Pending Review, Action Required, Processing, Completed, Rejected, Cancelled.
32. When a customer submits corrections, the service returns to Pending Review for admin review.
33. Order Status is automatically derived. Values: Pending Payment, In Progress, Action Required, Partially Completed, Completed, Cancelled.
34. The order summary shows one primary status based on the most urgent or delayed traveler/application state, and counts of traveler applications in each status. No separate status is created for each possible combination. Counts are derived, not independently stored.

### 1.10 Arrival Card entry, Visa rejection, and rejection authority

35. A standalone Arrival Card (not included in a package) starts at `Pending Review`.
36. An Arrival Card included in a Visa package starts at `Pending Visa Approval`.
37. If the Visa is rejected, the package Arrival Card is automatically set to `Cancelled`, and its refund enters the refund process. The refund amount is the full standalone Arrival Card price under decision 7. Blu Visa absorbs any difference between that amount and the amount allocated to the Arrival Card within the package. The "allocated refundable amount" wording of this decision is superseded by decision 7 for the amount (Section 10, A1).
38. Only Operations Admin and Super Admin may set a Visa status to `Rejected`.
39. A rejection reason is mandatory when a Visa is set to `Rejected`. The reason is communicated to the customer and retained in the application history.

---

## 2. Architectural requirements

These are required properties of the design. They follow from the decisions above and the requirements from the product owner.

### 2.1 Status axes

The following must be tracked as separate fields. Each axis has its own meaning and must not overwrite another. Stored axes are the source of truth. Derived values are computed from stored axes and are never edited directly.

| Axis | Scope | Purpose | Kind |
|---|---|---|---|
| Service-processing status | One per service application (one Visa, one Arrival Card) | Where the government/service process currently stands for that service (decisions 28–30) | Stored |
| Application status | One per traveler | Summary of that traveler's service statuses (decision 31) | Derived |
| Order status | One per order | Lifecycle of the purchase as a whole (decision 33) | Derived |
| Order summary | One per order, computed on read | One primary status plus counts per Application status (decision 34) | Derived, not stored |
| Payment status | One per order | Whether the order's charges are settled | Stored (proposed values, Section 3.4) |
| Payment-attempt status | One per payment attempt | Outcome of one attempt to charge the order | Stored (proposed values, Section 3.5) |
| Refund status | One per refund | Progress of a refund as a separate financial operation (decision 30) | Stored (values not yet defined, Section 3.7) |

Concrete value sets are in Section 3. Confirmed values are marked as such there; all other values are proposals.

Note: the Application status and Order status are derived from service-processing and payment data. When they are recalculated (on write or on read) is an open technical question (T15).

### 2.2 Multiple payment attempts

- One order can have many payment attempts (Section 1.3, decision 10).
- Each attempt is recorded separately, including failed and abandoned attempts.
- Only one attempt may result in a successful charge that settles the order. Whether a second successful charge can ever occur (for example, a late webhook on an earlier attempt) must be handled explicitly; see Section 9.
- Retrying payment reuses the same order and traveler data. It never creates a new order or re-collects traveler information.

### 2.3 Immutable historical snapshots

The following must be stored as snapshots at the time of purchase or of the relevant event, and never updated from the live catalog or live traveler records:

- Service and package names, route (nationality, destination country), and service type.
- For a Visa: the selected processing level, entry type, processing duration and unit, validity days, permitted stay days, and the resolved age-based government fee and Blu Visa service fee in USD cents. Migration 013 provides `visa_resolve_price(service_id, processing_level, entry_type, date_of_birth, order_date)` for this resolution; the order stores the resolved values, not a live reference.
- For a package: the Visa processing + entry combination selected by the customer and the included Digital Arrival Card; the package service fee applies once (see Section 5).
- Document metadata and requirement configuration effective at order creation: the applied requirement version snapshot plus the document type name, description, icon, and category at that moment. The Migration 013 document library keeps global display metadata live for catalogs, so the order snapshot must copy it at creation.
- Government fee and Blu Visa service fee per service, in USD cents, as they applied at purchase.
- Package service fee and any derived discount, as they applied at purchase.
- Per-traveler price and the order total.
- Traveler personal data as submitted for that order (name, passport data, and other fields collected for the order).
- The EUR charge amount and the exchange-rate data used for it (Section 5).

Editing a saved traveler (or soft-deleting one) must not change any snapshot.

Post-payment corrections (Section 1.3, decision 11) must not overwrite the original snapshot. They create a new versioned record, and the original stays visible in the audit history.

### 2.4 Package double-counting

- For a package order, the Blu Visa service fee is charged once, as the package service fee.
- Included service lines carry the government fee only for charge purposes, as already defined in `services-packages.md` Section 7.
- The package discount is computed as (sum of included services' service fees at purchase) − (package service fee at purchase). It is informational and is never added to charged totals.
- Any per-traveler totals, refund calculations, and order totals must be computed so that no service fee is counted both as an item fee and as part of the package fee.

Note on refunds: decision 7 refunds the standalone Arrival Card price, which includes its service fee. This is intentional and is an exception to the "charge once" pricing view. Blu Visa absorbs the difference between that refund and the amount allocated to the Arrival Card in the package (Section 10, A1, resolved).

### 2.5 Traceable refunds

Every refund must be traceable to all of the following:
- the order;
- the traveler;
- the specific application (service) being refunded, or the order as a whole;
- the payment attempt or charge it refunds;
- the admin decision that approved it (who, when, and what amount);
- the amount in EUR and in USD, and the conversion data used.

Partial refunds must be possible at the traveler/service level and must be summed without ambiguity to the order total.

Refunds are separate financial operations. They are not recorded in service-processing status (decision 30).

### 2.6 Currency handling

- Catalog and order prices are in USD cents.
- Stripe charges are in EUR.
- The USD-to-EUR conversion must be done **server-side only**. The client must never submit or choose a charge amount, currency, or exchange rate.
- Each charge stores: the USD amount, the EUR amount charged, the exchange rate used, and when it was fetched or locked.
- The rate source and locking rules are open (Section 9).

### 2.7 Audit trail

- Every change to traveler information after payment (request, approval or rejection, applied values) is recorded with actor, timestamp, previous value, and new value.
- Admin actions that change money or status (cancellation approval, refundable amount, refunds, Arrival Card correction vs refund decision, ticket assignment and transfer) are recorded.
- Ticket assignment history is recorded (decision 21). Assignments that are cleared by reopening or by a customer reply remain in that history (decision 26).

---

## 3. Status model

Confirmed values come from Section 1 and are marked "(confirmed)". Everything else is a **proposal** and needs product confirmation before a migration is written.

### 3.1 Order status (confirmed values; derivation rules not yet defined)

| Value | Source |
|---|---|
| `Pending Payment` | Decision 33 |
| `In Progress` | Decision 33 |
| `Action Required` | Decision 33 |
| `Partially Completed` | Decision 33 |
| `Completed` | Decision 33 |
| `Cancelled` | Decision 33 |

Order status is derived automatically (decision 33). The inputs and rules are not defined yet (T16). The earlier proposed values (`pending_payment`, `paid`, `in_progress`, `completed`, `cancelled`) are superseded by the confirmed set above.

Open: when an order with only some travelers cancelled becomes `Partially Completed` (or stays active) is not defined (Section 10, B1).

### 3.2 Application status (confirmed values; derived)

Application status is per traveler and is derived from that traveler's service-processing statuses (decision 31).

| Value | Source |
|---|---|
| `Pending Review` | Decision 31 |
| `Action Required` | Decision 31 |
| `Processing` | Decision 31 |
| `Completed` | Decision 31 |
| `Rejected` | Decision 31 |
| `Cancelled` | Decision 31 |

The mapping from service statuses to these values is not defined yet (T16, Section 10, E1). The earlier proposed traveler values (`awaiting_payment`, `submitted`, `problem`, `refunded`) are removed: payment waiting is covered by Order status `Pending Payment`, and refunds are a separate financial operation.

Terminology: in this document, "application" in the Application status means the traveler's overall status. The per-service record is a "service application" (Section 4). See Section 10, E7.

### 3.3 Service-processing statuses (confirmed values)

**Visa (decision 28):**

| Value |
|---|
| `Pending Review` |
| `Correction Required` |
| `Ready for Processing` |
| `Processing` |
| `Approved` |
| `Rejected` |
| `Cancelled` |

**Arrival Card (decision 29):**

| Value |
|---|
| `Pending Visa Approval` |
| `Pending Review` |
| `Correction Required` |
| `Ready for Processing` |
| `Processing` |
| `Completed` |
| `Cancelled` |

Rules confirmed by decisions 30 and 32:
- If Visa is `Rejected`, the related Arrival Card is automatically set to `Cancelled`, and the applicable refund is initiated as a separate financial operation (decision 30).
- Refund status is not part of service-processing status.
- When a customer submits corrections, the service returns to `Pending Review` for admin review (decision 32).
- Setting a Visa to `Rejected` is restricted to Operations Admin and Super Admin, with a mandatory reason (decisions 38–39).
- Initial statuses of the Arrival Card are confirmed (decisions 35–36).

These statuses are the processing stages that the admin uses for cancellation review (decision 14). Whether an admin-approved cancellation sets the service status to `Cancelled` is open (Section 10, E4). The trigger for the move from `Pending Visa Approval` to `Pending Review` is not stated and remains open (Section 10, E3).

### 3.4 Payment status, per order (proposed)

| Value | Meaning |
|---|---|
| `unpaid` | No successful attempt |
| `paid` | Settled |
| `partially_refunded` | Refunds recorded, amount below total |
| `refunded` | Refunds total equals charged amount |

### 3.5 Payment-attempt status (proposed)

| Value | Meaning |
|---|---|
| `initiated` | Attempt created, not yet confirmed by the provider |
| `succeeded` | Provider confirmed charge |
| `failed` | Provider declined or errored |
| `abandoned` | Customer left before completion |

### 3.6 Ticket status (confirmed)

`Open`, `Assigned`, `Waiting for Customer`, `Closed` (decision 22).

Transitions confirmed by decisions 24, 25, and 26: reopening a closed ticket and a customer reply to a `Waiting for Customer` ticket both set the ticket to `Open` and place it at the end of the FIFO queue. Preserved assignment history does not keep the ticket assigned; the ticket is available for reassignment.

Open: the meaning of `Open` vs `Assigned` is not stated in the decisions. Decision 26 is consistent with the working assumption that `Open` means unassigned and `Assigned` means an admin has claimed it, but the assumption still needs confirmation (Section 10, C1).

### 3.7 Refund status (values not yet defined)

Refunds are separate financial operations (decision 30). Their status values, lifecycle, and relation to payment status (3.4) are not defined. See T17.

### 3.8 Order summary (confirmed rules; derived)

The order summary is computed for each order and is not stored (decision 34):
- **One primary status:** based on the most urgent or delayed traveler/application state.
- **Counts:** the number of traveler applications in each Application status value (3.2).
- **No combination statuses:** no separate status is created for each combination of counts or states.

The priority order used to select the primary status is not defined. It is a technical rule that must be documented before implementation (T15). No priority matrix is confirmed.

---

## 4. Entities (conceptual, not SQL)

| Entity | Purpose | Key relationships |
|---|---|---|
| Customer account | Buyer identity; owns orders, saved travelers, and tickets | 1 → many orders, saved travelers, tickets |
| Saved traveler | Reusable traveler profile in the customer's account; soft-deletable | Belongs to one customer account |
| Order | One purchase: one standalone service or one package, with a traveler count | Belongs to one buyer; 1 → many order travelers, payment attempts, tickets, cancellation requests |
| Order traveler | One traveler on one order, with the traveler snapshot for that order | Belongs to one order; may reference a saved traveler (reference only, snapshot is authoritative) |
| Service application (case) | One traveler's processing of one service on the order (one Visa, or one Arrival Card). Carries the service-processing status (3.3) | Belongs to one order traveler; for a package, a traveler has two service applications |
| Price snapshot | Per-traveler and order-level prices in USD, as of purchase | Belongs to order (and order items as needed) |
| Payment attempt | One attempt to charge the order | Belongs to order; 1 → many charges/refunds |
| Charge | Successful money movement in EUR tied to attempt(s) | Belongs to payment attempt |
| Refund | Refund decision and money movement, traceable per Section 2.5; a separate financial operation (decision 30) | Belongs to order and optionally to a service application |
| Traveler correction request | Post-payment change request and admin decision | Belongs to order traveler; stores before/after versions |
| Cancellation request | Customer request for order or application cancellation; admin decision and refundable amount | Belongs to order and optionally service application |
| Ticket | Support case; category; status; priority is uniform (decision 21) | Belongs to customer and order; optionally to an order traveler or service application |
| Ticket message | Message in a ticket | Belongs to ticket; author is customer or admin |
| Ticket attachment | File in a ticket; private storage | Belongs to ticket message |
| Ticket assignment event | Record of each assignment, transfer, and clearing of assignment | Belongs to ticket |
| Ticket rating | One per closed ticket; immutable after submission | Belongs to ticket |
| Notification | In-panel and email notification record | Belongs to customer; references the triggering entity |
| Audit event | Generic change record for corrections and admin actions | References the affected entity |

Application status, Order status, and the Order summary are derived values, not entities.

All entities above are conceptual. Field-level design, keys, and constraints must follow the conventions of `services-packages.md` (uuid primary keys, `timestamptz` audit fields, integer USD cents for money) and must be written in a separate migration step.

---

## 5. Pricing and snapshot model

### 5.1 Per-traveler price

Per traveler, the price is computed as at purchase:

- **Standalone service:** government fee + service fee for that service.
- **Package:** sum of included services' government fees + package service fee (see `services-packages.md` Section 4 and 7).

Order total (USD) = per-traveler price × traveler count (decision 3).

### 5.2 Worked example (illustrative amounts from `services-packages.md`)

Package P1, Thailand arrival bundle, for two travelers:

| Line | Per traveler (USD) | × 2 travelers (USD) |
|---|---|---|
| Visa government fee | 80 | 160 |
| Arrival Card government fee | 10 | 20 |
| Package Blu Visa service fee | 45 | 90 |
| **Total** | **135** | **270** |

Informational discount (not added to total): sum of item service fees 50 − package fee 45 = 5 per traveler, 10 for the order.

### 5.3 Refund amount for Arrival Card after Visa rejection (decisions 7 and 30)

- Refund = full standalone Arrival Card price at purchase = government fee 10 + service fee 10 = **20 per traveler** (in the example above).
- The Arrival Card is set to `Cancelled` automatically, and the refund is initiated as a separate financial operation (decision 30).
- The refund is **not** limited to the amount allocated to the Arrival Card inside the package. Blu Visa absorbs the difference from its own revenue and margin (decision 7; Section 10, A1).
- Illustrative example (from the confirmed rule, using the standalone Arrival Card price of $20 = $10 government fee + $10 service fee, and an allocation of $10 to the Arrival Card within the package):
  - Standalone Arrival Card price: $20.
  - Amount allocated to the Arrival Card in the package: $10.
  - Customer refund: $20.
  - Blu Visa absorbs: $10.
- The Visa amount is not refunded (Section 6.2, step 3).

### 5.4 Snapshot fields that must exist per order

- Traveler count.
- Per-traveler price (USD cents) and order total (USD cents).
- For each included service: service ID, route, service type, government fee and service fee at purchase (standalone) or government fee at purchase (package line), per `services-packages.md` Section 7.
- For a package: package ID, name, package service fee at purchase, derived discount at purchase (informational).
- Charged EUR amount and exchange-rate data (Section 2.6).

---

## 6. Order, traveler, and application lifecycle

### 6.1 Creation and payment

1. The buyer selects a standalone service or a package and a traveler count.
2. The buyer enters or selects travelers (saved travelers may be reused, Section 1.4).
3. The order is created with Order status `Pending Payment` and a snapshot of prices and traveler data (as entered).
4. Traveler information is editable until a successful payment (decision 11).
5. Payment is attempted. Failed or abandoned attempts leave order and traveler data intact (decision 10).
6. On success, applications are created and traveler information becomes correction-controlled (decision 11). The resulting Order status is derived (decision 33; rules in T16).

### 6.2 Package processing order

For a Visa + Arrival Card package, per traveler:

1. Visa service application is processed through the Visa statuses (decision 28).
2. If Visa is **Approved**: the Arrival Card service application is processed. Its status moves from `Pending Visa Approval` to `Pending Review` (decisions 6 and 36; the exact trigger is open, Section 10, E3). No further payment is required (decision 8).
3. If Visa is **Rejected**: the Arrival Card is automatically set to `Cancelled`, and its refund is initiated as a separate financial operation (decisions 30 and 37). The refund is the full standalone Arrival Card price, including its government fee and Blu Visa service fee (decision 7; Section 5.3). Blu Visa absorbs any difference from the amount allocated to the Arrival Card in the package. The Visa amount is not refunded. A Visa is set to `Rejected` only by Operations Admin or Super Admin, with a mandatory reason (decisions 38–39).
4. If the Arrival Card encounters a problem, **Operations Admin** decides whether information correction or a refund is appropriate (decision 9). If a refund is chosen, **Super Admin** determines and approves the refund amount and executes the refund. Whether `Correction Required` is the trigger for that decision is open (Section 10, E5).

Each traveler progresses independently (decision 5).

### 6.3 Cancellation

- Customer requests cancellation for the whole order or for one traveler's application (decision 14).
- Admin reviews the service-processing status and decides approval and refundable amount. No formula is defined; the amount is an admin decision.
- Each approved cancellation produces traceable refund records (Section 2.5).
- Whether an approved cancellation sets the service-processing status to `Cancelled`, and whether cancelling a Visa cascades to its Arrival Card, are open (Section 10, E4).

### 6.4 Post-payment corrections

1. A correction request for a traveler's data is raised either by the **customer** or by an **admin** (Operations Admin or Super Admin only) (decision 11). When the customer submits corrections, the affected service returns to `Pending Review` (decision 32).
2. Admin approves or rejects. Approval applies the new values as a new version. Admin-initiated and customer-initiated requests follow the same approval step.
3. Both versions and the decision are in the audit history.
4. Application status and Order status are recalculated from the updated service statuses (decisions 31 and 33).

---

## 7. Customer panel requirements

- Order history: list of the customer's orders with Order status and payment status (decisions 13 and 33).
- Order detail: travelers, each traveler's Application status and service-processing status per service (decisions 13, 28–31).
- Order summary: one primary status and counts of traveler applications per Application status (decision 34).
- Saved travelers: list, add, edit, soft-delete. Soft-deleted travelers are hidden from selection only (decision 12).
- Cancellation request for the order or for a single traveler's application (decision 14).
- Payment retry for an order with unsuccessful attempts, without re-entering traveler data (decision 10).
- Support tickets linked to the order or to a traveler/application (decisions 16–17).
- Notifications in the panel (decision 15).

---

## 8. Support tickets

### 8.1 Access

- A customer can open tickets only for orders they own (decision 16).
- Pre-purchase questions are out of this domain and are never converted into tickets (decision 16).
- Ticket scope is an order, or a traveler/application within an order (decision 17). Multiple tickets per order are allowed (decision 17).

### 8.2 Messages and attachments

- Tickets support messages and file attachments (decision 18).
- Sensitive files (for example passports, visas, and other traveler documents) must be stored in **private** storage and only be accessible through **controlled access**, meaning short-lived, authorized access checked on the server (decision 18). The exact access mechanism is open (Section 9, T7).

### 8.3 Status and closing

- Statuses: Open, Assigned, Waiting for Customer, Closed (decision 22).
- Only the customer closes a ticket manually (decision 19).
- After an admin response, if the customer does not reply within 72 hours, the ticket closes automatically (decision 19).
- A customer reply stops the previous 72-hour auto-close timer (decision 27).
- A closed ticket can be reopened by the customer. Reopening sets it to `Open` and places it at the end of the FIFO queue (decision 24).
- A customer reply to a `Waiting for Customer` ticket sets it to `Open` and places it at the end of the FIFO queue (decision 25).
- Previous assignment and message history are preserved. The ticket is made available for reassignment (decision 26).

### 8.4 Queue and assignment

- One shared FIFO queue. All tickets have equal priority (decision 21).
- Tickets re-entering the queue through reopening (decision 24) or a customer reply (decision 25) are placed at the end of the queue.
- Admins can assign a ticket to themselves and transfer it to another admin (decision 21).
- Every assignment and transfer is recorded with actor, target, and time (decision 21). Clearing an assignment on re-queue is recorded in the same history (decision 26).

### 8.5 Categories

Payment/refund, traveler information/documents, Visa status, Arrival Card status, cancellation, other (decision 20).

### 8.6 Rating

- Only closed tickets can be rated (decision 23).
- 1–5 stars, optional comment, one rating per ticket (decision 23).
- Not editable after submission (decision 23).

---

## 9. Unresolved technical details

These do not change any confirmed decision. They must be decided before the migration and API design.

| # | Topic | Open question |
|---|---|---|
| T1 | Payment provider | Provider flow for EUR charges (Stripe Checkout or Payment Intents), webhook handling, and idempotency keys for retries. |
| T2 | Duplicate success | How to handle a late success on an earlier attempt after another attempt has already settled the order. |
| T3 | Exchange rate | Source of USD→EUR rate, when it is locked (at order creation, at payment initiation, or at charge), and how rounding works in cents. |
| T4 | Refund currency | Whether refunds are approved in USD and converted, or approved in EUR; which rate applies (original charge rate or current). |
| T5 | Email delivery | Email provider, templates, and retry behavior for failed sends. |
| T6 | Notification events | Full list of events that create notifications and which ones also send email. |
| T7 | Private file storage | Storage provider, access method (signed URLs or server proxy), URL lifetime, and allowed file types and sizes. |
| T8 | Auth model | How the buyer's account relates to travelers (whether travelers ever receive panel access; this document assumes they do not). |
| T9 | Saved-traveler sharing | Whether the same saved traveler can exist in multiple customer accounts (assumed: no). |
| T10 | Data retention | Retention period for soft-deleted travelers, abandoned payment attempts, and uploaded files. |
| T11 | Timezone and ticket timer | Time source for the 72-hour auto-close timer, and whether it runs in a background job or on read. Stopping the timer on a customer reply is confirmed (decision 27); the mechanism is not defined. |
| T12 | Concurrency | Locking for concurrent admin actions on the same ticket, application, or refund. |
| ~~T13~~ | ~~Audit storage~~ | **Resolved (N13):** one generic, append-only `activity_log` table. Per-entity history tables are not used for the Activity Log. See `admin-roles-permissions.md` Section 8.4 and Section 11. |
| T14 | Snapshot of travelers | Exact traveler field set in the order snapshot (aligns with the traveler profile schema, which is not yet defined). |
| T15 | Derived status computation and summary priority | When Application status, Order status, and the Order summary are recalculated (on each service change, or on read), and how they stay consistent under concurrent updates. Also: the documented priority rule that selects the Order summary's primary status from "most urgent or delayed" (decision 34). No priority matrix is confirmed; it must be written as a technical rule and confirmed before implementation. |
| T16 | Application and Order status derivation rules | The mapping from service-processing statuses to Application status (decision 31), and the inputs and rules for Order status (decision 33), including how payment state, cancellations, and partial completion feed into it. Shared or similar names (for example `Correction Required` and `Action Required`) must not be assumed equivalent. |
| T17 | Refund status model | Values, lifecycle, and relation to payment status (3.4) and to order and service statuses. Refund status is outside service-processing status (decision 30). |
| T18 | Ticket assignment representation | How "available for reassignment" (decision 26) is represented in data: whether the current assignee field is cleared, or a separate state is used. Depends on C1. |

---

## 10. Ambiguities requiring product clarification

### A. Refunds and pricing

- **A1. Arrival Card refund vs. package discount funding. RESOLVED.** If a Visa included in a Visa + Arrival Card package is rejected, the customer is refunded the full standalone Arrival Card price, including its government fee and Blu Visa service fee (decision 7). The refund may exceed the amount allocated to the Arrival Card within the package. Blu Visa absorbs the difference from its own revenue and margin (decision 37). No allocation calculation is required for the refund amount. Example: standalone Arrival Card $20 ($10 government + $10 service); allocated to the Arrival Card in the package $10; customer refund $20; Blu Visa absorbs $10.
- **A2. Visa rejection refund. RESOLVED.** The Visa amount (government and service fee) is not refunded on rejection. This is consistent with the existing decisions, which refund only the Arrival Card. Confirmed as part of the A1 rule.
- **A3. Standalone service refunds.** Refund rules for a rejected standalone Visa or Arrival Card are not stated.
- **A4. Admin-decided refundable amount.** Decision 14 leaves the refundable amount to the admin. Is there a guideline, a range, or a rule the admin must follow (for example, by processing status)? Without one, the system only records the admin's figure.
- **A5. Partial refunds.** Can a single traveler's application be refunded partially (for example, after processing has started)?
- **A6. Arrival Card "problem".** Decision 9 refers to a problem. The Arrival Card status set (decision 29) contains `Correction Required`, which may or may not be the state that triggers decision 9 (see E5). Who can raise a problem, and is there a time limit?

### B. Orders and travelers

- **B1. Order-level cancellation with partial travelers.** If one traveler is cancelled from a multi-traveler order, does the order stay active? Which Order status applies (see Section 3.1; `Partially Completed` exists, but its rule is part of T16)?
- **B2. Traveler count changes.** Can the traveler count change after payment? Decision 11 covers traveler information but not adding or removing travelers.
- **B3. Pre-payment edits.** Is there any limit on edits before payment, such as a time window before the price is re-quoted?
- **B4. Price changes.** If the catalog changes between order creation and payment, which price applies? (Snapshot at order creation or at payment?)
- **B5. Unpaid orders.** How long does an order stay in `Pending Payment` before it expires?
- **B6. Corrections on processed applications.** Can a correction be requested once an application has been submitted to the government, and what happens to a submitted application?

### C. Tickets and support

- **C1. Open vs Assigned.** Decision 26 makes a re-queued ticket available for reassignment and sets it to `Open`, which supports the working assumption that `Open` means unassigned and `Assigned` means claimed by an admin (Section 3.6). Confirm that `Open` always means unassigned, and that the current assignee is cleared on re-queue (T18).
- **C2. FIFO timestamp.** Decisions 24 and 25 place re-queued tickets at the end of the FIFO queue. Confirm the basis for ordering: time of creation for new tickets, and time of re-queue for reopened tickets and customer replies.
- **C3. Reopened tickets.** Resolved by decisions 24 and 25: a reopened ticket or a ticket receiving a customer reply is set to `Open` and placed at the end of the FIFO queue.
- **C4. 72-hour timer.** Decision 27 resolves that a customer reply stops the timer. Still open: whether the timer starts from the admin response (decision 19 implies so), and what happens if the customer reopens a ticket and then goes silent again (assumed: a new 72-hour timer starts after the next admin response; confirm).
- **C5. Ticket for a traveler's application.** Can a ticket be moved from one order scope to another (for example, from "other" to "cancellation")?
- **C6. Rating on auto-closed tickets.** The decisions allow rating of closed tickets. Confirm that auto-closed tickets are rateable.

### D. Notifications

- **D1.** Which events send email in addition to in-panel notifications (decision 15 says both, without a list)?
- **D2.** Language of notifications and emails (English, Arabic, or both).

### E. Status model (from the latest design discussion)

- **E1. Application status mapping.** Which combinations of service-processing statuses produce each Application status value (decision 31)? In particular, does a Visa or Arrival Card in `Correction Required` make the traveler's Application status `Action Required`? (T16)
- **E2. Order status rules.** Which conditions produce `Pending Payment`, `Partially Completed`, and `Cancelled` (decision 33)? Does a partial traveler cancellation produce `Partially Completed`? (T16)
- **E3. Arrival Card entry states.** Decision 6 says Arrival Card is processed only after Visa approval, but the transition from `Pending Visa Approval` to `Pending Review` is not stated as an explicit trigger. Confirm that the transition happens when Visa becomes `Approved`. The initial statuses are resolved by decisions 35–36 (standalone: `Pending Review`; package: `Pending Visa Approval`). The trigger for the transition remains open.
- **E4. Cancellation and service statuses.** When admin approves a cancellation, is the service-processing status set to `Cancelled`? Does cancelling a Visa cascade to its Arrival Card, and does cancelling an Arrival Card affect the Visa?
- **E5. Arrival Card `Correction Required` and decision 9.** Is `Correction Required` the state in which Operations Admin chooses correction or refund under decision 9, or is decision 9 a separate case (see A6)?
- **E6. Refund status and order status.** Do refunds (their status, Section 3.7) affect Order status or payment status? Are refund approvals subject to the same admin rules as cancellation (A4)?
- **E7. Terminology.** Confirm the names: "Application status" is per traveler (decision 31), and "service application" is the per-service record. Confirm that the names should stay as written in the decisions.

### Resolved in this update

The following items were open in the previous version and are now answered by confirmed decisions:
- The Visa and Arrival Card processing stage names (former Section 3.3 placeholder): now confirmed as decisions 28 and 29.
- Reopened ticket placement and status (former C3): decisions 24 and 25.
- Customer reply stops the 72-hour timer (part of former C4): decision 27.
- Arrival Card initial statuses (part of former E3): decisions 35–36.
- Visa rejection restricted to Operations Admin and Super Admin, with a mandatory reason and history retention: decisions 38–39.
- Refund amount after Visa rejection and its funding (former A1): decision 7 sets the amount, and Blu Visa absorbs any difference from the package allocation (decision 37).
- Visa amount on rejection (former A2): not refunded.

---

## 11. Known gaps

- No product requirements or sitemap in the repo (`docs/product/` contains only `.gitkeep`). This document rests on the decisions in Section 1.
- The government submission and approval workflow for Visa and Arrival Card is not defined in the repo. The processing statuses are confirmed (Section 3.3), but what moves a service between them, outside the order system, is not.
- Migrations 001–002 are reconstructed recovery artifacts in `database/recovery/reconstructed/` (not original migrations), and are untracked files, not yet committed to Git. Any foreign keys to `countries` and `nationalities` depend on those reconstructed definitions.
- No traveler profile schema exists yet; the traveler field set is open (T14).
