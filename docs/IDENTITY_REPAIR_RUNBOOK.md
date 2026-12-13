# Identity repair runbook

What to do when an account "signs in but every page is empty", "cannot sign in at all",
or was provisioned by an older generation of the code. This is an **operator** document:
it assumes you can open Superadmin → **Access** (`/superadmin/access`).

## The one contract everything depends on

Every request is authorised against three things that must agree:

| Source | Written by | What it decides |
| --- | --- | --- |
| ID-token custom claims (`role`, `collegeId`, `department`, `mustChangePassword`) | `grantUserRole`, `syncMyIdentity`, `identityRepair`, the provisioning callables | **authority** — the role that applies right now |
| `users/{uid}` (the *identity anchor*) | the same callables, never the client | **binding** — which account the token belongs to, and whether it is still active |
| the role profile (`faculty/…`, `hods/…`, `admins/…`, `mentors/…`, `students/…`, `colleges/{cid}/officeStaff/…`) | the same callables, plus imports | the human record (name, department, registration number) |

`firestore.rules` `currentIdentity` compares the token to `users/{uid}`:

* `role` must match;
* `collegeId` must match (except for a superadmin);
* for `admin` / `hod` only, `department` must match — **a string, or absent**, never JSON
  `null`;
* the anchor must not be `disabled`, `status: disabled|inactive|suspended`, or
  `employeeStatus: suspended`.

If the `users/{uid}` document does not exist at all, the token's claims stand on their own
(so legacy accounts that were never given an anchor are not locked out). A **missing
department claim on a department-tagged anchor** is not that case: the anchor exists, so the
comparison runs, and the account is denied.

## What changed on 2026-12-12, and why some accounts need repair

1. **Email is no longer an identity anchor.** The client resolver and `syncMyIdentity` used
   to fall back to a `where('email', '==', …)` query. A profile's email is a
   manager-editable field, and that fallback could mint a role onto whoever edited it first,
   so it is gone. Links are now document id, `uid`, or `userId` only.
   **Consequence:** an account whose only link to its profile is an email address can no
   longer resolve or self-heal. It needs an operator (below).
2. **The department claim became load-bearing** for `admin` / `hod` reads. It must be a
   string or absent. Older `grantUserRole` calls wrote `department: null` for every
   non-admin role, and `null` is not the `get()` default, so rules that call `.trim()` on it
   errored — and an erroring rule denies. The writers now omit the key, rules read the old
   shape safely, and `syncMyIdentity` / `identityRepair` now re-mint the department instead
   of leaving it stale.
3. **Re-granting an admin without a department now clears the anchor too.** `users/{uid}`
   used to keep the old tag (merge ignores an omitted key), which made the anchor disagree
   with the claim permanently.

## Diagnose one account

1. Superadmin → **Access Control** (`/superadmin/access`) → the diagnosis field: enter the
   address, **Diagnose** (`diagnoseIdentity`). It reports the token's claims, the
   `users/{uid}` document and where the role was resolved from. Nothing is written.
2. If the diagnosis says **no profile document**, the profile exists but is not linked by
   `uid` / `userId` / document id. Go to §"Re-link by email", below.
3. If it says the anchor disagrees, re-run **Grant identity** with the intended role and
   department — that rewrites the claim *and* the anchor together — then have the person
   sign out and back in.

## Repair a cohort: Identity repair (dry run first)

**Access Control → Identity repair — Firestore ↔ Firebase Authentication.** It reconciles Firestore profiles with Firebase
Authentication, honours the tenant boundary, and **defaults to `dryRun: true`**.

1. Set the college (or *All colleges*), the collections, the limit and the Auth-operation
   budget (`420` is the safe default; the Admin SDK throttles above that).
2. Run the **dry run**. Read the per-row `actions` list. Refused rows say why.
3. Fix what the dry run reports as data problems (a `uid` pointing at another account, two
   profiles for one email) before applying. The pass refuses a row whose `uid` resolves to a
   **different email** — that is deliberate; grant the role instead of forcing the link.
4. Apply. Users are signed out on their next request (tokens are revoked), so apply outside
   working hours or tell the affected people.
5. Verify with **Diagnose** on two or three of the repaired accounts, then have one person
   sign out and back in.

The pass never: deletes an Auth account, lowers an existing role claim, copies a plaintext
password (it deletes it and issues a reset link or temporary password), or writes outside the
selected college.

## Re-link by email (the legacy email-only shape)

The operator workflow is **Grant identity** on the address (`grantUserRole`):

* it finds or creates the Auth user,
* sets the claims (including the department for admin/HOD),
* writes `users/{uid}` with `uid`, `email`, `role`, `collegeId`, the department,
* and re-points the profile row (`faculty`/`hods`/`admins`/`mentors`, or the student rows it
  finds by email) at the real uid.

After that the account resolves by uid and needs no email fallback. Run **Sync claims**
(`syncIdentityClaims`, same page) afterwards: it is the college-wide sweep that re-stamps
missing role claims and the department tag, and reports how many it skipped.

## What a user can do alone

* `syncMyIdentity` fills a **missing** role claim from the caller's own documents, but it
  refuses to **change** an existing role — that stays an audited admin action.
* It re-mints `department` from the anchor, so a department-tagged admin whose claim lost
  its tag heals correctly.
* The client calls it once after sign-in when `identityClaims.ts` reports a mismatch. It does
  not loop.

## Why re-linking matters more than it looks: the last-email-wins race

Firebase Auth accepts one account per address, and `staffAuth`'s reclaim path
(`functions/src/staffAuth.ts`, "reclaim" branch) **re-points an existing account's
address** to a new one. That makes this sequence possible:

1. `alice@college.edu` is provisioned, with `users/{aliceUid}`.
2. Someone provisions `alice@evil`, then that account reclaims `alice@college.edu` —
   Auth now serves Alice's address from the second account, and the original uid keeps
   working with its old credentials.
3. `syncMyIdentity` runs on the attacker's token and reads **that uid's own**
   `users/{attackerUid}`. It cannot reach Alice's document, and it can never mint a claim
   onto a uid that is not the caller — which is exactly why the anchor is keyed by uid.

**Rule:** when two accounts disagree about an address, the one whose `users/{uid}` document
exists is the real account, and the other must be repaired or removed. Check
`users/` for the disputed address before granting a role to it, and treat "this address is
already in use" from provisioning as an incident to investigate, not a retry.

## Known limits

* The rules-emulator suite cannot run without a JVM, so the rule changes above are
  parser-verified and covered by the Node model tests, not executed against the emulator.
  Run `npm run test:rules` on a machine with Java before a rules deployment.
* Untagged legacy rows are invisible to department-tagged admins/HODs. Run
  `scripts/backfill-department.mjs` (dry run, then `--apply`) **before** relying on
  department narrowing for a college — see that script's header.
