# ProHouse Rental Agreement Portal V2

A separate, replacement rental agreement workflow for `prohouse-website/prohouse`, built alongside the existing `/operations/livewithus/` and Vendor Portal without modifying either.

## Implemented

- Private owner sign-in via one-time emailed 15-minute magic link; 7-day owner session.
- Owner can prepare a lease with **all original uploaded clauses selected by default**, untick terms and review a clean guest-facing renumbered version. Source is the user-uploaded `Mutual rental agreement-v10 20261115(1).md`.
- Schedule A with full property address, rented room, restrictions, weekly rent, dates, rent frequency, bonds, utilities, bank details and guest email. Guest cannot change these terms.
- Owner can save a draft, review the PDF, send a unique invitation that expires in 24 hours, and regenerate a fresh link.
- Guest enters legal name, date of birth, phone and consent; Didit identity document, liveness and face-match session is started by one button; the server checks the result before guest signing and requires approval before ProHouse countersigns.
- Guest signs on a signature pad; owner receives an email with verified details and **identity-summary PDF** attachment; owner reviews Didit session privately and countersigns.
- Final PDF preserves the frozen Schedule A and selected terms, both drawn signatures, timestamps and integrity hash; email to both parties.
- Persistent Cloudflare D1 agreement states. No guest access to excluded clauses or an owner-authenticated endpoint.
- Portal is installed at `/operations/rental/`, API at `/api/rental-v2/`.

## Not yet production verified / limitations

1. **This code is an implementation candidate, not a tested production deployment.** It requires the D1 schema, live Resend configuration, Didit credentials/workflow and end-to-end tests with authorised testers.
2. The uploaded original agreement contains legally problematic eviction, lock-out, late-fee and bond clauses. **Live invitations and signatures require the environment switch and a review record for the saved agreement.** See the NSW workflow below.
3. The owner notification currently attaches a **Didit verification summary PDF**, not an actual photograph of a government identity document or Didit's full PDF session report. That full report is available through the authenticated Didit Business Console. Automated retrieval and secure export have not been validated against Didit's report APIs. Do not call the summary an ID scan.
4. This initial PDF renderer uses PDF standard fonts and replaces characters it cannot encode. Before signing with accented legal names or non-Latin scripts, replace it with an embedded Unicode-capable PDF font and regression-test Unicode names. Never send a final PDF with a mismatched legal name.
5. New agreements can use the application workflow below for one or two independently verified signers. Invitations issued before it is enabled use the existing single-guest flow.
6. Production-hardening before launch should include transactional email outbox handling, signed webhook reconciliation, abuse/identity attempt monitoring, full accessibility QA, retention policy and a privacy notice.

## Apply to existing ProHouse repository

Copy these files to the same relative paths in the existing repository:

- `src/rental-v2.js`
- `src/rental-v2-clauses.js`
- `public/operations/rental-v2/index.html`
- `schema/rental-v2.sql`

In `src/worker.js` add the import:

```js
import { rentalV2 } from './rental-v2.js';
```

Add routing **before** the catch-all `/api/` not-found handler:

```js
if (path.startsWith('/api/rental-v2/')) return rentalV2(request, env);
```

`package.json` already contains `pdf-lib@1.17.1` and `wrangler.jsonc` already binds `LONGSTAY_DB`, so do not add another database or package.

## Database setup

Apply `schema/rental-v2.sql` to the correct private D1 database on preview then production. Example for the configured D1 binding:

```sh
npx wrangler d1 execute prohouse-longstay-applications-preview --remote --file=schema/rental-v2.sql
npx wrangler d1 execute prohouse-longstay-applications --remote --file=schema/rental-v2.sql
```

Inspect and confirm the database names, environment and access before running commands. The schema adds tables; it does not alter legacy applications or leases.

## Secrets and variables

- `RESEND_API_KEY`: existing email service; required for one-time login and guest invitations.
- `DIDIT_API_KEY`: Cloudflare secret; required for guest ID verification.
- `DIDIT_WORKFLOW_ID`: published Didit ID, selfie/liveness and face-match workflow; the key and workflow must belong to the **same** Didit application/environment.
- `PROHOUSE_ADMIN_EMAILS`: existing authorised email list; defaults in the UI to `hi@prohouse.com.au`, but the API checks the environment allowlist.
- `RENTAL_V2_SENDING_ENABLED`: set `true` to permit sending and signing for individually approved agreements. Keep it `false` in review-only environments.

Never place Didit/Resend API keys in JavaScript, GitHub or the browser.

## Suggested prelaunch checks

1. Validate D1 migration on preview. Request owner sign-in and verify only allowlisted email receives the link.
2. Select all clauses, untick a few, save a draft and inspect preview/PDF; unticked terms must not be visible.
3. Check weekly rent is immutable for guest, and 24-hour expiry is enforced using the server clock.
4. Validate real Didit workflow with approved, declined, in-review and mismatching-name tests; confirm ID checks run as configured.
5. Verify guest signature, owner notification, owner authentication, countersignature and both final PDF email attachments.
6. Check audit hash, user names with Vietnamese accents, mobile browsers, email bounce/retry behaviour and shared tablet sign-in.
7. Obtain legal approval for NSW/VIC use and classify each property's tenancy/occupancy status correctly before enabling sending.

## NSW compliance workflow

1. Apply the current, additive `schema/rental-v2.sql` to the preview D1 database before testing. Apply it to production before rolling out the PR.
2. Sign in as an authorised ProHouse administrator. Save a draft, open it under **Track signatures**, and download the saved PDF. Have the reviewer confirm the property classification, selected clauses, Schedule A, payment acknowledgement, and every offered duration if the guest chooses the period.
3. After the external legal review approves the exact agreement for occupancy in a registrable NSW boarding house, record the review reference and confirmation on the agreement. Keep supporting evidence in the legal review record. If the reviewer requires different wording or a different form, use their approved document outside this workflow until the portal supports it.
4. With the environment switch enabled, send from the approved agreement. A change to the saved terms or recipient requires approval for the changed version. Saving edits to an unsigned invitation revokes its link and returns the agreement to draft.
5. For a legacy unsigned invitation with no recorded approval, save it as a draft and issue a new link after review. A legacy guest-signed agreement may proceed only if the administrator can document that the exact signed agreement was approved before the guest signed. Completed agreements remain available.

## Didit results and alerts

A guest can sign after Didit reports a result, including manual review, a decline, an expired or abandoned check, a request for more information, or an identity mismatch. An unopened or still-running session stays at the Didit step. ProHouse must resolve outstanding checks in Didit before countersigning.

The portal emails the configured administrator list when a Didit session needs attention. An isolated five-minute Worker check also covers recent invitations when the guest leaves the page. The alert uses agreement and Didit session references so reviewers can open the secure consoles. Apply the current schema before rollout to enable the alert delivery record.

## Employment evidence and sequential lease signatures

Apply the current additive `schema/rental-v2.sql` before deploying this version. Set the Worker secret `RENTAL_PROOF_KEY` to a strong, dedicated random value. Keep it stable while evidence remains in its review window. Set `RENTAL_APPLICATIONS_ENABLED=true` in the environment when ready to enable the new workflow for newly sent agreements. Existing invitations continue with their original flow. The existing sending switch and NSW legal approval also apply.

- The first applicant chooses one or two applicants. For two, they enter a distinct email address and enter their own employment details, attach one payslip or alternative evidence of ability to pay, and sign the lease.
- The second invitation is sent only after applicant 1 signs. Applicant 2 supplies their own evidence and Didit check, then signs the same clauses and Schedule A, including the term fixed by applicant 1. Both invitation pages show signature milestones. If the second invitation fails or expires, use **Resend applicant 2 invitation** in the owner dashboard.
- ProHouse receives updates at invitation, each signature and completion. The owner dashboard shows both applicants and lets an authenticated administrator download each private proof file. Review the documents and resolve both Didit checks before countersigning. Each recipient receives the completed PDF separately.
- Evidence accepts PDF, JPEG or PNG up to 5 MB. Documents are encrypted, available only to authorised admins for up to 30 days, and are excluded from email, guest views and the agreement PDF. Applicants can redact unrelated details. The scheduled cleanup removes archived document bytes after the review window.

Run the sequential workflow test with Node.js 24 using `node test/rental-applicants.test.mjs`. It uses SQLite and simulated Didit, email and PDF services. Verify the real PDF, email delivery and hosted Didit return with synthetic data in a dedicated test environment before enabling live intake.
