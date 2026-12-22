# Documents & Operations: Requirements, Review, Final Results, and Access

Status: **Confirmed MVP requirements, documented for implementation.** Revised to incorporate the confirmed decisions on age and gender, shared and service-specific documents, version scope, temporary-file handling, Visa rejection, instruction entry, request cancellation, and the earlier decisions on field review, file restrictions, historical select options, drafts, metadata, post-payment corrections, download history, phone and address fields, and final-result replacement. Open questions are in Section 11. No migration for the document-operations workflow is written. Nothing for that workflow is applied to Supabase. No SQL, table, policy, or trigger design in this document.

Depends on:
- `docs/database/services-packages.md`: services (nationality + destination country + service type), package items, and the service and package terms used here.
- `docs/database/service-management.md`: Migration 012 requirement versioning (`service_requirement_versions`, `service_requirements`, `requirement_document_types`) and the Migration 013 central document library (`document_categories`, extended `requirement_document_types`).
- `docs/database/applications-orders.md`: orders, order travelers, service applications, processing statuses (decisions 28–30, 35–36), derived Application and Order statuses (decisions 31–34), Arrival Card entry and Visa rejection (decisions 35–39), the correction decision (decision 11), and the audit trail (Section 2.7).
- `docs/database/admin-roles-permissions.md`: admin roles and the permission matrix that govern every operation in this document.

## Migration 013 central document library (APPLIED 2026-12-21)

Migration 013 (executed successfully in the Supabase project on 2026-12-21) adds the central document library used by requirement configuration:

- `document_categories`: six seeded categories — Identity Documents, Travel Documents, Financial Documents, Accommodation Documents, Employment Documents, Other Documents — each with a stable key, English and Arabic names, active/inactive flag, and timestamps.
- `requirement_document_types` gains `category_key` (required, FK to `document_categories`), `description_en`, `description_ar`, and `icon`. Existing keys (`passport`, `personal_photograph`, `flight_ticket`, `hotel_reservation`) stay stable and are assigned to Identity, Travel, and Accommodation categories by meaning; any other existing type goes to Other Documents.
- Super Admin and Operations Admin manage categories and document types. Sales Admin and Marketing Admin cannot manage or access them.
- No physical deletion of categories or document types. A category containing active document types cannot be deactivated; inactive categories cannot be used for new document types. A document type cannot be deactivated while referenced by an active service's effective applied requirements. Inactive document types cannot be selected for new or applied service requirements.
- Global document type name/description/icon/category changes appear immediately in all service catalogs because applied requirement versions store the stable `document_type_key`, not frozen global display metadata.
- Order creation must still capture a snapshot of the document metadata (name, description, icon, category) and requirement configuration effective at that moment. No orders tables exist yet; this remains an order-time requirement when orders are implemented (see `applications-orders.md`).

Terms in this document follow those documents.

---

## 0. Scope and terminology

In scope: the requirements a customer must satisfy for a service, how they are collected and reviewed, how additional requests and post-payment corrections work, how final results are prepared, published, and replaced, and how access is controlled and logged.

Out of scope: the processing statuses themselves (defined in `applications-orders.md` Section 1.8), payment, refunds, cancellation, tickets, and the government submission process.

### 0.1 Separate axes

Each axis is stored separately and must not overwrite another.

| Axis | Scope | Values | Source |
|---|---|---|---|
| Service-processing status | One per service application | Visa and Arrival Card sets | Applications decisions 28–29 |
| Document review status | One per document, per service application | Pending Review, Approved, Rejected | Section 4.4 |
| Field review status | One per structured field, per service application | Pending Review, Approved, Rejected | Section 2.5 |
| Additional request status | One per admin request | Open, Submitted, Cancelled, Completed | Section 5.5 |
| Draft | One per customer response or per information set, before final submission | Draft, Submitted | Section 2.6 |
| Application status | One per traveler | Derived | Applications decision 31 |

Note on names: `Pending Review`, `Approved`, and `Rejected` appear both as review statuses and as service-processing statuses. They are different axes. A document can be `Approved` while the service it belongs to is still `Pending Review`.

---

## 1. Dynamic requirements

### 1.1 Configuration

- Requirements are configured per **nationality + destination country + service type**, matching the service key in `services-packages.md`.
- Each requirement is either a **structured field** (Section 2) or a **document** (Section 4).
- **Every applicable requirement is mandatory.** There are no optional fields and no optional documents for a requirement. A requirement that applies to a traveler must be completed before the service can advance (Section 6).

### 1.2 Conditional rules

- Conditional rules support only two attributes: **gender** and **age**.
- **Gender values for MVP: `Male` and `Female`.** Gender is stored in the traveler's base information (Section 3).
- **Age is in completed years, calculated from the traveler's Date of Birth at the Order Creation Date.**
- Age operators:
  - **Less Than** and **Greater Than** are **strict** comparisons.
  - **Between** **includes both boundaries**.
  - **Equal To** means **exact equality**.
- Multiple conditions on one requirement are combined with **AND**. OR is not supported.
- A requirement with no condition applies to every traveler on that service.
- Conditions are evaluated per traveler. Two travelers on the same order can receive different requirement sets.

### 1.3 Versioning and snapshots

- Requirements are **versioned**. Each order stores a **snapshot** of the requirement set that applied to it.
- The snapshot is taken at **order creation** (`applications-orders.md` Section 6.1, step 3). This is the existing snapshot timing and is consistent with the Order Creation Date used for age (Section 1.2).
- The **calculated age of each traveler is snapshotted per order**, so the age used for a condition does not change later.
- Changes made by the admin **affect new orders only**. Existing orders keep their snapshot, including conditions, field definitions, select options, and document rules.
- A snapshot is never updated from the live configuration.

---

## 2. Structured fields

### 2.1 Supported types

Text, Number, Date, Phone, Email, Country, Address, Single Select, Multi Select.

| Type | Requirement |
|---|---|
| Country | Value must reference an entry in the country catalog (`countries`). Stored as a reference, not as free text. |
| Single Select / Multi Select | Options are admin-managed (Section 2.4). The selected value is stored with the option definition in effect for the order (Section 2.4). |
| Phone | **Requires an international country code.** The number's structure is validated. **Stored in a standardized international format.** Local numbers without a country code are **rejected**. This follows the convention in `reference-data-plan.md` Section 1.5. |
| Address | **A single free-text field.** No structured address components are required. |
| Date | Used for date of birth, which drives age conditions (Section 1.2). |

### 2.2 Requirement rules

- **All applicable fields are required.** A field with a condition that applies to the traveler is required; a field whose condition does not apply is not shown.
- Any field may carry gender and age conditions (Section 1.2).

### 2.3 Shared versus service-specific fields

- **Shared traveler information** is collected once per traveler per order and reused across every service on that order (Section 3).
- **Service-specific fields** belong to one service and remain separate. A field defined for a Visa is not shown on the Arrival Card unless the Arrival Card's requirement set includes it.
- Whether a field is shared or service-specific is set in the requirement configuration (Section 3.2).

### 2.4 Admin management of select options and history

The admin can **add, edit, delete, and reorder** options for Single Select and Multi Select fields.

- **Changes to select-field options apply only to new orders.**
- **Existing orders retain their original option definitions and their submitted values**, even if an option is later changed or deleted. The snapshot rule in Section 1.3 applies.
- Who may manage requirement configuration is not assigned to a role in the confirmed decisions (`admin-roles-permissions.md`, R6).

### 2.5 Field-level review and correction

- **Each structured field is reviewed independently.** Review records are per field, per service application.
- **An admin can request correction of one field without reopening approved fields.** Other approved fields are not re-reviewed.
- A rejected field keeps the service at `Correction Required` (Section 6.4).
- **Previous values and the full correction history of each field are preserved.** No value is overwritten.

### 2.6 Drafts and final submission

- A customer can save **incomplete information as a Draft**. This applies to structured information and to documents.
- Drafts **remain available for later editing**.
- **Final submission is blocked until all applicable required information and documents are complete.**
- The same draft behavior applies to additional requests (Section 5.3).

---

## 3. Shared traveler information

- Shared traveler information (for example name, date of birth, gender, nationality-related fields, and contact fields) is **collected once** for each traveler on an order. Gender is part of the traveler's base information (Section 1.2).
- It is **reused across services**: a Visa and an Arrival Card on the same order for the same traveler read the same shared values.
- Shared values are part of the order traveler snapshot (`applications-orders.md` Section 2.3). Editing a saved traveler does not change them (`applications-orders.md` decision 12).
- Before payment, shared values can be edited (`applications-orders.md` decision 11). After payment, changes follow Section 6.5.

### 3.1 Scope of reuse

- Reuse is within one order and one traveler. Whether a customer's saved traveler pre-fills shared information for a new order is a saved-traveler behavior (`applications-orders.md` Section 1.4) and is not defined here.
- Documents are never reused across separate orders (Section 4.1).

### 3.2 Configuration

- Each requirement is marked as shared or service-specific in the requirement configuration (Section 4.1 for documents, Section 2.3 for fields).

---

## 4. Documents

### 4.1 Shared and service-specific documents, and version history

Two kinds of document are supported:

- **Shared Documents** (for example, a passport) are **uploaded once per traveler per order**. A shared document **may be used by multiple services** on that order. Its versions are shared across those services.
- **Service-specific Documents** belong to one service only. They are not shared with other services.

For both kinds:
- **Document review status remains independent for each service.** Approval on one service does not approve another.
- **The version history is scoped to an order traveler.** Documents are not reused across separate orders (`applications-orders.md` Section 2.3, order traveler snapshot).

### 4.2 File restrictions and admin configuration

- **File restrictions are configured per document, not globally across services.**
- Each file-restriction configuration belongs to one service's requirement set, as confirmed. The same document type can therefore carry different restrictions per service, and each upload is validated against the service being reviewed.
- **Default allowed formats:** PDF, JPG, JPEG, PNG.
- **Default maximum file size:** 10 MB per file.
- **Maximum file count** is **configurable per document**. The initial default count is deferred (Q8).
- The admin can **customize** formats, size, and count.
- Configuration follows the versioning rules in Section 1.3.

### 4.3 Upload, versions, and resubmission

- A customer upload creates a **new version** in the traveler's version history for that document type.
- A resubmission after rejection also creates a **new version**.
- **All uploaded versions are preserved.** No upload is overwritten.
- **Historical versions do not count toward the maximum active (current) file count.** The file-count limit applies to the active file set only.
- **Temporary files that fail validation are deleted immediately**, and only the error event is retained in logs (Section 9.3).

### 4.4 Review

- Document review status is **independent for each service**. Approval on one service does not approve another.
- A new version becomes available to every service that uses the document, and each service's review record is recorded separately.
- Review statuses for each document, per service application, per traveler: **Pending Review**, **Approved**, **Rejected**.
- **Rejection requires a reason**, and the reason is **visible to the customer**.
- A rejected document keeps the service at `Correction Required` (Section 6.4).

### 4.5 Admin visibility

- Admins with access can view **all versions** of a document and the history of each version: upload, review decisions, reasons, and actor and timestamp.
- Access is restricted by role (`admin-roles-permissions.md`) and logged (Section 9). Sales Admin cannot view traveler documents or their historical versions.

---

## 5. Additional requests during processing

### 5.1 Purpose and boundaries

- During processing, an admin can request **additional documents** and **additional structured information** for an **individual traveler and application**.
- An additional request **does not modify base service requirements**. It does not change the snapshot (Section 1.3) and does not affect any other order or any other traveler.
- Additional requests are not carried into future orders.

### 5.2 Request contents

- Multiple items can be requested together in one request.
- Each item is either a document request or a structured-information request.
- The admin can request **correction of a specific item only**. Other accepted items remain unchanged and are not re-reviewed (Section 2.5).

### 5.3 Customer response

- The customer can **save an incomplete response as a Draft** (Section 2.6).
- A Draft cannot be submitted until **every requested item is complete**.
- The customer submits the complete response **together**.
- **When the customer submits a complete correction, the service returns to `Pending Review`** (`applications-orders.md` decision 32; Section 6.4).

### 5.4 Cancelling a request

- The admin can cancel an additional request with a **mandatory reason**.
- **Cancelling an open request closes it.** If all required items are approved and no other open requests remain, the service moves automatically to `Ready for Processing` (Section 6.1).
- On cancellation, the **reason, actor, timestamp, and history** are preserved. The request is removed from the customer's open tasks, and the customer is notified (in-app and by email, per `applications-orders.md` decision 15).
- Whether a Draft for a cancelled request is retained is deferred (Q11).

### 5.5 Request status

Additional request status values are: **Open**, **Submitted**, **Cancelled**, and **Completed**.

- **Open:** the customer has not yet submitted a complete response. The request is **unanswered**.
- **Submitted:** the customer submitted the complete response; the admin has not yet accepted every item.
- **Completed:** every requested item has been accepted by the admin.
- **Cancelled:** the admin cancelled the request (Section 5.4).

A request is **open** while it is `Open` or `Submitted`. Open requests affect the rules in Section 6.

---

## 6. Review and processing

### 6.1 Automatic move to Ready for Processing

A service application moves **automatically** to `Ready for Processing` when **all three** are true:
1. Every required document for that service application is **Approved**.
2. Every required structured field for that service application is accepted (Section 2.5).
3. **No additional request is open** for that service application (Section 5.5). A cancelled request is not open (Section 5.4).

This rule applies to the Visa and to the Arrival Card. For a Visa + Arrival Card package, the Arrival Card can reach `Ready for Processing` only after its Visa is `Approved` (`applications-orders.md` decision 6).

### 6.2 Manual start of processing

- The admin **manually starts processing**. The service moves from `Ready for Processing` to `Processing`.
- The system records the **responsible admin** and the **timestamp** of the start.
- Automatic movement to `Ready for Processing` never starts processing.
- Permission to manage processing is set in `admin-roles-permissions.md`.

### 6.3 Statuses

Only the statuses already defined in `applications-orders.md` Section 1.8 are used:
- Visa: `Pending Review`, `Correction Required`, `Ready for Processing`, `Processing`, `Approved`, `Rejected`, `Cancelled`.
- Arrival Card: `Pending Visa Approval`, `Pending Review`, `Correction Required`, `Ready for Processing`, `Processing`, `Completed`, `Cancelled`.

No new service-processing status is introduced by this document.

### 6.4 Correction Required and return to Pending Review

- **Rejection of a document** keeps the service at `Correction Required`.
- **Rejection of a field** keeps the service at `Correction Required`.
- **An unanswered additional request** (status `Open`, Section 5.5) keeps the service at `Correction Required`.
- **When the customer submits a complete correction**, the service returns to `Pending Review`.
- **When all required items are approved and no additional request is open**, the service moves automatically to `Ready for Processing` (Section 6.1).

### 6.5 Post-payment corrections

Post-payment corrections to traveler information and documents support **two initiators**:
- **Customer-initiated** correction requests.
- **Admin-initiated** correction requests. Operations Admin and Super Admin may initiate them (Q21, resolved).

Each correction record stores:
- **initiator** (customer or admin);
- **reason**;
- **affected fields**;
- **admin decision**;
- **customer response**;
- **timestamps** for each step.

Previous values and the full correction history are preserved (Section 2.5). Corrections to a single field do not reopen approved fields.

Admin-initiated corrections amend `applications-orders.md` decision 11 (Q20, resolved).

---

## 7. Final results

### 7.1 Publishing

- **Operations Admin or Super Admin** prepares and publishes the final file, including its Visa or Arrival Card instructions (Section 8), and the admin enters the metadata (Section 7.4). Sales Admin and Marketing Admin cannot (`admin-roles-permissions.md`).
- On publishing:
  - a Visa becomes **Approved**;
  - an Arrival Card becomes **Completed**.
- The customer is notified **in-app and by email**. The email **directs the customer to their account**. **The file is not attached** to the email.

### 7.2 Storage and download

- Final files are stored **privately** with controlled access (Section 9).
- Final files remain **downloadable from order history** (`applications-orders.md` Section 7).
- Customers can download a final file **repeatedly**. Every download is logged (Section 9.3).

### 7.3 Replacement

A published Visa or Arrival Card file can be replaced. The steps are:

1. The admin uploads the replacement file to **private temporary storage** first. The admin may also update the file's metadata and instructions (Sections 7.4, 8.1, 8.2).
2. The replacement is **validated**.
3. **Only after successful validation** is the current final file replaced.
4. **If upload or validation fails, the existing final file is preserved.** A temporary file that fails validation is **deleted immediately**, and only the error event is retained in logs (Section 9.3).
5. **After successful replacement, the old file's bytes are deleted** from storage (`applications-orders.md` Section 2.7 and the replacement rule confirmed earlier).
6. **The customer sees only the current valid file.**
7. **Previous metadata and the replacement history are retained internally**, together with the event, timestamp, and responsible admin (Section 9.3).
8. **The customer is notified** in-app and by email, following decision 15. The email directs the customer to their account, and the file is not attached.
9. **Replacing a final file does not change the service status.** A Visa stays `Approved`; an Arrival Card stays `Completed`.
10. Only **Operations Admin or Super Admin** may replace a final file (`admin-roles-permissions.md`).

### 7.4 Metadata

The following metadata is recorded for a final file. **All three are optional.**
- **Issue Date**
- **Expiry Date**
- **Document Number**

The admin enters the information that is available. Missing metadata does not block publication. No expiry reminders are required.

---

## 8. Usage instructions

### 8.1 Visa Usage Instructions

- Configured **separately for each traveler and each issued visa**.
- **Optional structured fields:**
  - Visa Validity
  - Number of Entries
  - Maximum Stay
  - Last Entry Date
- **Optional free-text instructions.**
- Displayed **alongside the visa** in the customer panel (`applications-orders.md` Section 7).
- **Operations Admin and Super Admin** may enter and edit Visa Usage Instructions when preparing final results for publication. Sales Admin and Marketing Admin cannot (Q14, resolved).
- **Updates and previous versions are retained.**
- Whether a re-issued visa has its own instructions or updates the existing record is deferred (Q13).

### 8.2 Arrival Card Instructions

- **Optional free-text instructions.**
- Displayed **alongside the final Arrival Card**.
- **Operations Admin and Super Admin** may enter and edit them when preparing final results for publication. Sales Admin and Marketing Admin cannot (Q14, resolved).
- Can be updated when a final file is replaced (Section 7.3). **Instruction history is preserved**, as for Visa instructions (Section 8.1).

---

## 9. Security and audit

### 9.1 Access control

- Sensitive traveler information and documents require **role-based access**. Roles and the permission matrix are defined in `admin-roles-permissions.md`.
- Access to sensitive information and document operations is **logged**. This covers review, version viewing, replacement, deletion, and downloads (`applications-orders.md` Section 2.7).

### 9.2 Storage

- Customer uploads and final issued files use **private storage with controlled access**. Replacement uploads use private temporary storage first (Section 7.3).
- The access mechanism, URL lifetime, and retention are open (`applications-orders.md` T7 and T10). This document does not decide them.

### 9.3 Logged events

The following events are recorded with actor, timestamp, and the affected record:
- document upload, resubmission (new version), review decision, and rejection reason;
- viewing of document versions by an admin;
- structured-field review decisions, field corrections, and preserved previous field values;
- structured-field edits after payment;
- additional request created, item corrected, cancelled (with its reason), submitted, and completed;
- post-payment correction record: initiator, reason, affected fields, admin decision, customer response, and timestamps (Section 6.5);
- processing start (responsible admin and timestamp, Section 6.2);
- final file published, replaced (with the responsible admin and timestamp), and deleted;
- final-file download, with the file and version, traveler, order, timestamp, and downloading user;
- failed temporary upload during replacement: **the error event only**. The file itself is deleted (Section 7.3);
- Visa set to `Rejected`, with its mandatory reason, the customer notification, and the audit history of the change: actor, timestamp, previous value, and new value (`applications-orders.md` decision 39 and Section 2.7);
- Visa Usage Instructions and Arrival Card Instructions entered or changed, with their previous versions retained.

---

## 10. Consistency notes with existing documents

These points are checked against the other documents.

| Point | Existing document | This document |
|---|---|---|
| Service statuses and their values | `applications-orders.md` decisions 28–29 | Used unchanged (Section 6.3) |
| Rejection and correction keep Correction Required; complete correction returns to Pending Review | `applications-orders.md` decision 32; confirmed decisions in this revision | Sections 4.4, 5.3, 6.4 |
| Order Creation snapshot timing | `applications-orders.md` Section 6.1, step 3 | Requirement snapshot at order creation (Section 1.3); age uses the Order Creation Date (Section 1.2); calculated age snapshotted per order (Section 1.3) |
| Requirement changes affect new orders only | `applications-orders.md` Section 2.3 | Requirement snapshot (Section 1.3); select options (Section 2.4) |
| Post-payment changes are versioned or logged | `applications-orders.md` Section 6.4 | Document versions (Section 4.3); field history (Section 2.5); correction records (Section 6.5); final-file replacement (Section 7.3) |
| Post-payment corrections: customer-initiated and admin-initiated | `applications-orders.md` decision 11 (amended) | Section 6.5. Initiators: customer; Operations Admin and Super Admin (Q21). `admin-roles-permissions.md` Sections 2, 3 and 5 match |
| Visa rejection: reason, customer notification, audit history | `applications-orders.md` decision 39 and Section 2.7 | Section 9.3. Visa rejection roles: `admin-roles-permissions.md` Section 4 |
| Notifications in-app and by email | `applications-orders.md` decision 15 | Final results, replacement, and cancelled requests (Sections 5.4, 7.1, 7.3) |
| Refund and processing separation | `applications-orders.md` decision 30 | Final-file replacement does not change processing status (Section 7.3) |
| Arrival Card entry and Visa rejection | `applications-orders.md` decisions 35–39 | Section 6.1 and Section 7 refer to the Visa approval dependency and the Visa rejection roles |
| Admin roles and restricted operations | `admin-roles-permissions.md` | Publishing, replacement, and instruction entry restricted to Operations Admin and Super Admin (Sections 7.1, 7.3, 8.1, 8.2) |

---

## 11. Open questions

Only the questions below are open. Resolved questions are listed in Sections 11.1, 11.2, and 11.3.

| # | Question | Why it is deferred |
|---|---|---|
| Q8 | Which document types are required for each service and route, and what is the initial default maximum file count per document? (Default formats and size are confirmed in Section 4.2.) | Admin-managed configuration data. Not invented here. Needed before seeding, not before the ERD. |
| Q11 | Are Drafts for a cancelled additional request retained or discarded? | Drafts cannot be submitted (Section 2.6). The choice affects only retention. |
| Q13 | When a Visa is re-issued, is it a new issued visa with its own usage instructions, or an update to the existing record? | Retention of instruction versions is confirmed (Section 8.1). The re-issue flow is not confirmed as an MVP requirement. |

Items from `applications-orders.md` still open and affecting this area: T1 (payment), T7 (private storage mechanism), T10 (retention), T14 (traveler field set), T15 and T16 (status derivation), E1 (Application status mapping), E3 (Arrival Card transition trigger).

Roles and permission questions are listed in `admin-roles-permissions.md` Section 6 (R1–R8).

### 11.1 Resolved in the previous revision

| Former question | Resolution | Source |
|---|---|---|
| Q4: service status during rejection and open requests | Rejection of a document or field, or an unanswered request, keeps `Correction Required`. A complete customer correction returns the service to `Pending Review`. | Sections 4.4, 5.3, 6.4 |
| Q3 (part): which file rules apply to a shared document | Restrictions follow each service's requirements. No global strictest-rule policy. | Section 4.2 |
| Q3 (part): does a resubmission for one service apply to others | A new version is available to every service using the document. Review status stays separate per service. | Sections 4.1, 4.4 |
| Q6 (part): initial status of a standalone Arrival Card; who records Visa rejection | Standalone Arrival Card starts at `Pending Review`. Only Operations Admin or Super Admin set `Rejected`, with a mandatory reason. | `applications-orders.md` decisions 35, 38, 39 |
| Q9: delete-before-upload gap | Replacement is staged. Failure preserves the existing file. Replacement is logged. | Section 7.3 |
| Q15: admin roles | Four roles and the permission matrix are defined. | `admin-roles-permissions.md` |

### 11.2 Resolved in an earlier revision

| Former question | Resolution | Source |
|---|---|---|
| Q1: snapshot timing | Snapshot is taken at order creation. | Section 1.3 |
| Q2 (part): age date, boundaries, gender values | Age uses the Order Creation Date. Less Than and Greater Than are strict. Between includes both boundaries. Equal To is exact. | Section 1.2 |
| Q5: field review granularity and single-field rejection | Each structured field is reviewed independently. Admin can correct one field without reopening approved fields. | Section 2.5 |
| Q8 (part): default formats and size | PDF, JPG, JPEG, PNG; 10 MB per file; count configurable per document; admin can customize. | Section 4.2 |
| Q10: historical select options | Changes apply to new orders only. Existing orders keep the original definitions and submitted values. | Section 2.4 |
| Q11 (part): download logging | Every final-file download is logged. | Sections 7.2, 9.3 |
| Q12: metadata and correction paths | Issue Date, Expiry Date, and Document Number are optional. Customer-initiated and admin-initiated correction paths both exist. | Sections 6.5, 7.4 |
| Q13 (part): Visa instructions fields; Address and Phone | Four optional structured fields and optional free text. Phone requires a country code and is stored in international format. Address is a single free-text field. | Sections 2.1, 8.1 |
| Q14 (part): Arrival Card instructions | Optional free text, displayed alongside the final card. | Section 8.2 |
| Q17 (part): previous metadata and replacement history | Previous metadata and history are retained internally. Customer is notified. Service status does not change. | Section 7.3 |
| Q19: restriction scope per document or per service | Each file-restriction configuration belongs to one service's requirement set. The same document type can carry different restrictions per service. | Section 4.2 |
| Q20: admin-initiated corrections and decision 11 | Admin-initiated corrections are confirmed and amend decision 11. | Sections 6.5, 10 |
| Q21: initiator role for admin-initiated corrections | Operations Admin and Super Admin. | Sections 6.5, 10 |

### 11.3 Resolved in the latest revision

| Former question | Resolution | Source |
|---|---|---|
| Q2: age unit, source field, and gender capture | Age is in completed years, calculated from Date of Birth at the Order Creation Date. The calculated age is snapshotted per order. Gender is stored in traveler base information. MVP values are Male and Female. | Sections 1.2, 1.3 |
| Q3: historical versions and the file-count limit | Historical versions do not count toward the maximum active (current) file count. | Section 4.3 |
| Q6: Visa rejection record | Requires a reason, customer notification, and audit history with actor, timestamp, previous value, and new value. | Section 9.3; `applications-orders.md` decision 39 and Section 2.7 |
| Q7: shared versus service-specific documents | Both are supported. Shared Documents are uploaded once per traveler per order and may be used by multiple services. Review is independent per service. | Section 4.1 |
| Q14: who enters Visa and Arrival Card instructions | Operations Admin and Super Admin may enter and edit them when preparing final results for publication. Sales Admin and Marketing Admin cannot. Instruction history is preserved. | Sections 7.1, 8.1, 8.2 |
| Q16: scope of the version history | Scoped to an order traveler. Documents cannot be reused across separate orders. | Sections 3.1, 4.1 |
| Q17: temporary upload that fails validation | Deleted immediately. Only the error event is retained in logs. | Sections 4.3, 7.3, 9.3 |
| Q18: cancelling an open additional request | Cancelling closes the request. If all required items are approved and no other request is open, the service moves to `Ready for Processing`. The reason, actor, timestamp, and history are preserved. | Sections 5.4, 6.1 |
