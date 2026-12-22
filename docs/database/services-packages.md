# Services & Packages: Core Business Data Model (MVP)

Status: **Proposed, finalized for MVP.** Migration 005 (`database/migrations/005_catalog_services_packages.sql`) was applied manually to the live Supabase database through the SQL Editor as role `postgres`, and was verified with read-only queries on 2026-12-17. Its migration-history record is not verified. Migrations 003, 004, 011, 012, and 013 are applied (012 verified live; 011 appears applied; 013 executed successfully in the Supabase project on 2026-12-21). Migration 013 (`database/migrations/013_routes_visa_configuration_document_library.sql`) adds `routes`, normalized Visa configuration, and package validation; its postflight security audit and live RPC integration verification remain pending. Depends on `countries` and `nationalities` from migrations 001–002 (reconstructed; see `database/recovery/RECOVERY_NOTES.md`, Migration status).

## 0. Decisions carried in

- **Migration 013 update:** `public.routes` now exists (one row per nationality + destination country pair, with independent `is_active` and no physical deletion). `services.route_id` and `packages.route_id` reference it with composite foreign keys, so nationality + destination must match the route. Routes are created first; services are created inside a route. The earlier derived-route decision is superseded for the database model; the legacy `nationality_id` / `destination_country_id` columns remain and must match the route.
- No separate routes table. A route is the pair (nationality, destination country) and is derived, not stored. **(Superseded by Migration 013: see the bullet above.)**
- A service is defined by nationality + destination country + service_type.
- Supported service types: `visa`, `digital_arrival_card`.
- A route can have multiple services, at most one per service type.
- Packages combine services only from the same route.
- Visa and eligibility logic reference `country_id`, never the searchable `destinations` table (see `docs/database/reference-data-plan.md`, Section 1.6).
- Same-country services (a nationality's own country as destination) are allowed for MVP. No restriction or database constraint is applied.

## 0.1 Finalized MVP rules

1. A package contains exactly two services for MVP: one `visa` and one `digital_arrival_card` on its route.
2. A package's `service_fee_usd_cents` must not exceed the sum of its included services' `service_fee_usd_cents`.
3. A service fee cannot be reduced if the reduction would make any active package's service fee exceed the sum of its included services' service fees. The admin must lower the package fee first.
4. A service cannot be deactivated while it is included in an active package. The admin must deactivate the package first.
5. Package government fees are derived from the current government fees of the included services. They are never stored on the package.
6. Draft packages may have fewer than two items. A package cannot be activated until both required service types are present and active.
7. Package activation, package fee validation, and service deactivation are enforced by the backend. Each operation runs atomically and is validated against current database state (see Section 3.1).
8. A package discount (sum of its items' service fees minus the package service fee) is shown to the customer as a separate pricing line when it is greater than zero. Discounts never apply to government fees.
9. Services and packages are never physically deleted. They are deactivated instead. Historical references and relationships are preserved (N28).

### 0.2 Migration 013 pricing and package rules

- **Visa pricing** is normalized per Visa service: enabled processing options (`standard`, `express`, `priority`, each with its own duration + unit), enabled entry options (`single`, `double`, `multiple`, each with `validity_days` and `permitted_stay_days`), valid processing + entry combinations, and age-based `government_fee_usd_cents` / `service_fee_usd_cents` per valid combination. A combination is purchasable only when its processing option, entry option, and combination are all enabled.
- **Digital Arrival Card pricing** stays on `service_price_rules` (age-based, unchanged). Visa pricing uses `visa_price_rules` and is not stored in `service_price_rules`.
- **Package validation** (`package_validate`) requires exactly one Visa and one Digital Arrival Card service on the package route, both active, complete Visa configuration, complete Digital Arrival Card age pricing, and package service fee ≤ combined component service fees for every purchasable Visa combination and every supported age. Age boundaries are evaluated using both `min_age` and `max_age + 1` boundaries. No package totals, government fees, or discounts are stored.
- Packages keep their existing flat `service_fee_usd_cents` model; Migration 013 does not add package totals or change package pricing structure.

## 1. Tables and relationships

```
nationalities (existing) ──┬──< services >──┬── countries (existing, as destination)
                           │   (nat, dest, type unique)
                           │
                           ├──< packages >──< package_items >── services
                           │   (nat, dest)     (package, service)
                           │
countries (existing) ──────┘
```

- **services**: one row per (nationality, destination country, service_type). The sellable unit, with a government fee and a Blu Visa service fee.
- **packages**: a named bundle on one route. Stores its route and its own Blu Visa service fee only.
- **package_items**: links packages to services. Copies the route columns so the database enforces the same-route rule.

Only `countries.id` and `nationalities.id` are referenced. Nothing depends on `destinations`.

## 2. Fields and types

### services

| Field | Type | Rules |
|---|---|---|
| id | uuid | PK, default gen_random_uuid() |
| nationality_id | uuid | NOT NULL, FK → nationalities.id, ON DELETE RESTRICT |
| destination_country_id | uuid | NOT NULL, FK → countries.id, ON DELETE RESTRICT |
| service_type | varchar(30) | NOT NULL, CHECK in ('visa', 'digital_arrival_card') |
| government_fee_usd_cents | integer | NOT NULL, ≥ 0 |
| service_fee_usd_cents | integer | NOT NULL, ≥ 0 (Blu Visa fee) |
| is_active | boolean | NOT NULL, default **false** (explicit approval before sale) |
| created_at, updated_at | timestamptz | NOT NULL, default now(); existing 003 trigger pattern for updated_at |

The service total (government fee + service fee) is not stored.

### packages

| Field | Type | Rules |
|---|---|---|
| id | uuid | PK, default gen_random_uuid() |
| nationality_id | uuid | NOT NULL, FK → nationalities.id, ON DELETE RESTRICT |
| destination_country_id | uuid | NOT NULL, FK → countries.id, ON DELETE RESTRICT |
| slug | varchar(180) | NOT NULL |
| name_en | varchar(150) | NOT NULL |
| name_ar | varchar(150) | nullable, same convention as existing tables |
| service_fee_usd_cents | integer | NOT NULL, ≥ 0. Set independently by the admin. |
| is_active | boolean | NOT NULL, default false |
| created_at, updated_at | timestamptz | NOT NULL, default now() |

The package government fee, package total, and discount are not stored.

### package_items

| Field | Type | Rules |
|---|---|---|
| package_id | uuid | NOT NULL |
| service_id | uuid | NOT NULL |
| nationality_id | uuid | NOT NULL, copied from package and service |
| destination_country_id | uuid | NOT NULL, copied from package and service |
| created_at | timestamptz | NOT NULL, default now() |

Money is stored as integer USD cents, for exact arithmetic. There is no currency column because USD is the only product pricing currency.

## 3. Keys, constraints, indexes

### services
- PK: `id`.
- UNIQUE (nationality_id, destination_country_id, service_type). Core rule. Covers inactive rows, so a deactivated service is reactivated rather than duplicated. It also guarantees at most one visa and one arrival card per route.
- UNIQUE (id, nationality_id, destination_country_id). Exists only as a composite FK target for package_items.
- Route lookups use the leading columns of the unique index.
- INDEX (destination_country_id), for the FK on destination_country_id (added in migration 005, which the unique key cannot cover).

### packages
- PK: `id`. UNIQUE: `slug`.
- UNIQUE (id, nationality_id, destination_country_id). Composite FK target for package_items.
- INDEX (nationality_id, destination_country_id), for route pages.
- INDEX (destination_country_id), for the FK on destination_country_id.

### package_items
- PK (package_id, service_id). A service appears at most once per package.
- FK (package_id, nationality_id, destination_country_id) → packages (id, nationality_id, destination_country_id), ON DELETE CASCADE.
- FK (service_id, nationality_id, destination_country_id) → services (id, nationality_id, destination_country_id), ON DELETE RESTRICT.
- INDEX (service_id), for "which packages contain this service" checks and FK support.

**Why composite FKs.** An item's route must match both its package and its service. These two keys make a cross-route item impossible at the database level, with no trigger. Because a service's route triple is unique, a package also cannot hold two services of the same type for one route. With exactly two required types, the maximum is two items per package.

### 3.1 Backend-enforced rules

The following rules cannot be expressed with keys or column checks. For MVP, the backend enforces them.

- **Package activation** (rule 6): requires exactly one visa and one `digital_arrival_card` on the package's route, both active, and a valid package fee (rule 2).
- **Package fee validation** (rule 2): the package service fee must not exceed the sum of its items' current service fees. Checked on package save, on item changes, and on any service-fee change affecting an active package.
- **Service fee reduction** (rule 3): blocked if the new fee would leave any active package's fee above the sum of its items' fees. The admin must lower the package fee first.
- **Service deactivation** (rule 4): blocked while the service is in an active package.

Each of these operations must:
- Run in a single database transaction, so no partial change is saved.
- Validate against current database state inside the transaction, including locks on the affected package, item, and service rows, so concurrent edits cannot pass validation together and leave invalid state.
- Return a clear error naming the blocking package or service when validation fails.

## 4. How packages link to services

A package is a set of package_items rows, each pointing to a service on the package's own route. For an active package, the items are exactly one visa and one digital arrival card for that route.

Derived values, computed at read time and never stored:

- **Package government fee** = sum of the current `government_fee_usd_cents` of its items.
- **Package total** = package government fee + package `service_fee_usd_cents`.
- **Discount** = sum of the items' current `service_fee_usd_cents` − package `service_fee_usd_cents`. Always ≥ 0 by rule 2. Discounts apply only to Blu Visa service fees, never to government fees.
- **Standalone service total** = `government_fee_usd_cents` + `service_fee_usd_cents`.

## 5. Customer pricing display

- The **total price** is shown prominently, as the main figure.
- A **breakdown** appears beneath it with two lines: **Government Fee** and **Blu Visa Service Fee**.
- For a package, the lines are the derived package government fee and the package service fee. The total is their sum.
- When a package's discount is greater than zero, show it as a separate pricing line: **Package discount** = sum of the individual service fees minus the package service fee. It reduces the Blu Visa service fee only. Government fees are never discounted. When the discount is zero, omit the line.
- For a standalone service, the lines are the service's government fee and service fee.

## 6. Examples (six launch nationalities)

Amounts in USD. Illustrative placeholders, not real pricing.

| Service | Nationality | Destination | Type | Gov fee | Service fee | Total | Active |
|---|---|---|---|---|---|---|---|
| S1 | Saudi Arabian | Thailand | visa | 80 | 40 | 120 | yes |
| S2 | Saudi Arabian | Thailand | digital_arrival_card | 10 | 10 | 20 | yes |
| S3 | Egyptian | Thailand | visa | 85 | 45 | 130 | yes |
| S4 | Emirati | Malaysia | digital_arrival_card | 10 | 5 | 15 | yes |
| S5 | Iraqi | Malaysia | visa | 90 | 50 | 140 | no (not yet approved) |
| S6 | Kuwaiti | Thailand | digital_arrival_card | 10 | 10 | 20 | yes |

- **P1 "Thailand Arrival Bundle"**, route SA → Thailand, items S1 and S2, active.
  - Package government fee: 80 + 10 = 90 (derived).
  - Package service fee: 45, set by the admin. Sum of item service fees is 50, so the discount is 5 (derived).
  - Customer sees total 135, with breakdown Government Fee 90 and Blu Visa Service Fee 45, and a separate Package discount line of 5. The discount is already reflected in the 45 fee, so it is informational and not added to the total.
- **Rejected:** setting P1's service fee to 60. It exceeds the item sum of 50 (rule 2).
- **Rejected:** lowering S1's service fee from 40 to 30. The item sum would drop to 40, below P1's fee of 45 (rule 3). The admin must lower P1's fee to 40 or below first.
- **Rejected:** deactivating S2 while P1 is active (rule 4). Deactivate P1 first.
- **Draft allowed:** a package on route EG → Thailand with only S3. It cannot be activated until a digital arrival card for that route is present and active.
- **Rejected activation:** a package on route IQ → Malaysia. S5 is inactive, so the package cannot be activated (rule 6).
- **Route check:** adding S3 to P1 fails the composite FK. Route EG → Thailand is separate from route SA → Thailand.

## 7. Order and pricing snapshot

Catalog values are current. Orders are historical records and must store snapshots, because the government fee or service fee can change later.

**Standalone service order**
- One order line per service, storing the service ID, route, service type, government fee, and service fee at purchase. Both fees are charged on this line.

**Package order**
- One order line per included service, storing the service ID, route, service type, and the government fee at purchase. These lines are charged for the government fee only.
- One package line, storing the package ID and name, and the package service fee at purchase. This is the only Blu Visa service fee charged.
- The item-level service fees are not added to the charged total. Adding them would double-count the Blu Visa fee and hide the discount. If the order screen needs to show the discount, store it as a reference value that is not added to totals.

**Order header**
- Stores the charged government fee subtotal, service fee subtotal, and total as immutable values. These are the only stored totals, and they are historical records, not a calculated catalog value.

**Payment currency.** Charges are taken in EUR per the reference plan. The order should also store the USD amounts and the EUR amount with its exchange rate. Conversion rules belong to the payments design.

## 8. Open decisions

None for MVP.

**Finalized in this revision:**
- Same-country services are allowed. No restriction or database constraint.
- The package discount is shown as a separate pricing line when greater than zero (Section 5). It is computed as the sum of individual service fees minus the package service fee, and never applies to government fees.

**Previously resolved:** the service-fee reduction rule (rule 3), the all-in price presentation (Section 5), and the two-item ceiling (rule 1, kept for MVP).

## 9. Known gaps

- No product requirements or sitemap in the repo (`docs/product/` contains only `.gitkeep`). This design rests on the decisions above.
- Migrations 001 and 002 are reconstructed recovery artifacts in `database/recovery/reconstructed/`, not original migrations, and are not yet in Git. The FKs depend on the reconstructed `countries` and `nationalities` definitions.

## 10. Technical decisions for the catalog

| Code | Status | Decision |
|---|---|---|
| N29 | **Approved** (project owner, 2026-12-17) | Backend-only catalog access. `services`, `packages` and `package_items` are not readable or writable by `anon` or `authenticated`. Migration 005 grants nothing to those roles. Also covered by N11 in `admin-roles-permissions.md` Section 11. |
| N28 | **Approved** (project owner, 2026-12-17) | Services and packages are never physically deleted. They are deactivated instead. Historical references and relationships are preserved. Migration 005 grants no DELETE on `services` or `packages` to any role. `package_items` keeps DELETE for removing items from draft packages; that restriction is enforced by the backend, not the database. Also recorded in `admin-roles-permissions.md` Section 11. |
