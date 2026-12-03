# Vriddhi — Complete Project Audit (2026-12-02)

**Branch/commit:** `arena/8704975f-vriddhi-engineering` @ `bbd5362` (= `origin/main`, PR #20 merge)
**Method:** fresh dynamic verification on this tree — installs, type-checks, builds, unit
suites, render harness, dead-code scan, course validation, dependency audits, secret scan,
plus static review of routing, callable contracts, security rules and deploy scripts.
Prior reports (`docs/COMPLETE_PROJECT_AUDIT_2026-09-07.md`, `docs/PROJECT_HEALTH_AUDIT_2026-09-26.md`,
`docs/OPS_CLOSEOUT_2026-10-11.md`) were treated as claims to re-test, not as evidence.
**Workspace:** read-only audit. Dependencies installed with `npm ci` (root + functions);
`dist/` and `functions/lib/` are gitignored. No source files changed.

---

## 1. Executive summary — health grade: **B**

| Dimension | Grade | One-liner |
|---|---|---|
| Code correctness | **A** | Frontend tsc 0 · functions tsc 0 · **941/941** frontend tests · **1477/1477** functions tests · production build ✅ |
| End-to-end wiring | **A−** | 78 FE callable refs all resolve to backend exports · REST/Express routes present. But **4 dead routes** incl. the app-wide access-denied page |
| Security posture | **A−** | Claims-only Firestore + Storage identity, helmet, CORS allow-list, rate limiting, no secrets. Remaining exposure is dependency CVEs |
| Test/CI integrity | **C+** | CI now runs unit suites, lint, audits, course render checks + nightly full rules suite — but the **full render harness is not in CI and is red (25 failures, 15 crashes)** |
| Dependencies | **C** | Root: 11 prod vulns (9 high, 1 critical). Functions: 26 prod vulns (14 high, 1 critical). Several are directly exploitable (`zod`, `react-router`, `puppeteer`, `@fastify/busboy`) |
| Release/deploy | **B−** | `deploy:all` once again bundles `firestore:indexes` with rules/functions/hosting, contradicting the documented P2-10 fix and the repo's own rules of engagement |
| Performance / bundle | **B−** | Initial JS ~2.4 MB raw (~700 KB gzip); largest chunks: firebase 879 K, courseCatalog 842 K, pdf 594 K, xlsx 492 K, charts 463 K. PWA precache is now a reasonable 24 entries / 2.6 MB |
| Repo hygiene | **B+** | Root is clean (only README.md), dead-code scan clean (681 files, 591 reachable, 1 allowlisted). 21 MB of marketing/brand binaries still tracked in git |
| Documentation | **B** | Deep, dated docs archive. Some claims have drifted from the tree (README prerequisites, `deploy:all` fix claim, P2-10 close-out) |

**Bottom line:** the application compiles, type-checks, builds and passes every unit test that
runs in CI. The risk is concentrated in three places: **(1) two genuinely broken routes** —
the `/unauthorized` access-denied page has no route, and `/admin/fees` is a dead finance link;
**(2) dependency vulnerabilities that reached production code** (`react-router`, `zod`,
`puppeteer`, `@fastify/busboy`); **(3) a red render-check suite that CI never runs**, which is
how the drift went unnoticed.

---

## 2. Verified evidence (run on this commit)

| Check | Command | Result |
|---|---|---|
| Frontend type-check | `npx tsc --noEmit` | ✅ 0 errors |
| Frontend production build | `npm run build` | ✅ PWA, 24 precache entries (2.6 MB) |
| Frontend unit tests | `npm run test:unit` | ✅ **941/941**, 0 fail (86 test files registered via `check-tests-registered`) |
| Functions type-check / build | `npm --prefix functions run build` | ✅ 0 errors |
| Functions lint | `npm --prefix functions run lint` (`--max-warnings 0`) | ✅ 0 problems |
| Functions unit tests | `npm --prefix functions run test:unit` | ✅ **1477/1477**, 0 fail (90+ files incl. `calendar`, `dailySummary`) |
| Dead-code scan | `node scripts/check-dead-code.cjs` | ✅ 681 files, 591 reachable, 0 unlisted orphans |
| Course-pack validation | `npm run validate:courses` | ✅ 4 packs · 35 lessons · 1,240 quiz items |
| Course render checks (CI) | `npm run test:render:courses` | ✅ 126/126 |
| **Full render checks (not in CI)** | `npm run test:render` | ❌ **299/324, 25 failures, 15 mount crashes** |
| Callable contract | 78 FE `httpsCallable` names vs `functions/src/index.ts` exports | ✅ 0 missing |
| Backend exports | `functions/src/index.ts` | 139 deployables: 129 `onCall`, 3 `onRequest`, 5 `onSchedule`, 1 `onDocumentCreated`, 1 `onDocumentWritten` |
| Route graph | static paths + `matchRoutes` spot checks | ❌ **4 unresolved** (2 real, 2 checker artifacts) |
| Secret scan | tracked files | ✅ no secrets (only the intentional public `VITE_FIREBASE_API_KEY`) |
| Firestore rules | static review | ✅ claims-only identity, role canonicalisation, 0 `if true`, 140 match blocks |
| Storage rules | static review | ✅ claim-only + pointer `ownsStudentId`; one intentional public read (`prep-media`) |
| RTDB | repo-wide | ✅ fully removed: no `getDatabase`, no `databaseURL`, no rules file, no `firebase.json` section |
| `npm audit` root (prod only) | `npm audit --omit=dev` | ❌ 11: **9 high, 1 critical**, 1 low |
| `npm audit` functions (prod only) | `npm audit --omit=dev` | ❌ 26: **14 high, 1 critical**, 11 moderate |
| Prior-audit fixes | grep/route inspection | ✅ MustChangePassword gate, claim-only storage, CORS allow-list, helmet, read-budgeted counts, test-registration guard, nightly rules — **❌ `/unauthorized` route, `deploy:all` split** |

Scale: **~203 K lines** frontend TS/TSX (681 files, 86 test files), **~90 K lines** functions TS
(170 files, 90+ test files), 1,491 tracked files, 21.8 MB git pack.

---

## 3. Findings, ranked

### 🔴 P1 — Broken user-facing routes (2 real, 1 latent)

**1. `/unauthorized` has no route — the access-denied page is dead code.**
`src/routes/index.tsx` imports `Unauthorized` (line 7) but never adds it to `appRoutes`.
`RoleRoute` (`src/routes/components/RoleRoute.tsx:35`) and `AdminPathGate`
(`src/modules/admin/components/AdminPathGate.tsx:29`) both redirect denied users to
`/unauthorized`. Result: the URL hits the `*` catch-all → `NotFoundHandler` → redirects to `/`
→ role dashboard. **Every denied role silently bounces to its own dashboard with no
explanation.** The carefully written `Unauthorized.tsx` ("You don't have access to this page")
is unreachable and tree-shaken out of the build. Verified: `matchRoutes(appRoutes,
'/unauthorized')` returns only `*`; `grep "You don't have access" dist/assets/*` returns
nothing. This is a **regression** — the archived audit records it as fixed
(`docs/archive/AUDIT_REPORT.md` item #6) and the 2026-09-26 health audit lists it as
"present". It is not present in this tree.

**Fix:** add `{ path: '/unauthorized', element: <Unauthorized /> }` to `appRoutes`.

**2. `/admin/fees` is a dead finance link.**
`src/modules/office/pages/AccountsDesk.tsx:43` (the "Fee management" card) and line 89 (the
overdue-fees to-do) link to `/admin/fees`. The route is `fee-management`; there is no `fees`
route or redirect, and `permissions.ts` also maps only `/admin/fee-management`. Accounts users
tapping either link land on the 404 catch-all → `/` → `/admin/accounts`. Verified with
`matchRoutes`.

**Fix:** change both links to `/admin/fee-management` (or add a legacy redirect).

**3. Latent: the `/admin` index renders `AdminDashboard` for office roles.**
`adminRoutes` has `{ index: true, element: <AdminDashboard /> }` and `AdminPathGate` only
checks `canAccessAdminPath(user.role, pathname)`. For pathname `/admin`, no permission entry
matches, so `canAccessAdminPath` falls through to `ACADEMIC_ROLES.includes(role)` — for
`accounts`/`operations` this is false, so the gate redirects to their desk. Fine today. But
`admin`/`hod` hitting `/admin` directly get `AdminDashboard`, while `roleRoutes.ts` says their
home is `/admin/hod-dashboard` — two different landing pages for the same role depending on
the URL. Pre-existing design inconsistency, not a regression.

> Static-checker note: `/courses` and `/student/courses` are **not** broken. They are
> created by `studentCourseRoutes` (relative child `courses` under `/student`) and
> `publicCourseRoutes` (`path: PUBLIC_COURSES_PATH`). `matchRoutes` resolves both. They only
> appear unresolved to a naive leaf-path scan.

### 🔴 P1 — The full render-check suite is red and runs nowhere

`npm run test:render` fails **25 checks with 15 mount crashes** (299/324). CI only runs
`test:render:courses` (126/126 ✅), so the following drift accumulated unnoticed:

1. **15 prep-page mount crashes** (`prep hub`, `prep subject page`, `prep topic page`,
   `prep company page`, `prep repeated questions`, `prep paper …`).
   Root cause: `scripts/render-check/stubs/prepContentService.ts` no longer exports
   `PREP_PAPER_FILE_PROGRAMS` (used at module scope by `PrepPapersViews.tsx:45,65`) or
   `fetchLearnerProgress` (`StudentJourneyPage.tsx:16,123`). Vite fails the import and every
   prep mount throws `Cannot read properties of undefined (reading 'map')`.
2. **Date-dependent fixtures (7 failures).** Staff-attendance fixtures are 1–3 Sep 2026 and
   the components correctly default to the **current** month. The system date is now
   2026-12-02, so the panel opens on December and shows 0 records. Fail:
   `panel: overall 5.8%`, `panel: per-faculty 9.6%`, `panel (compact)`,
   `my attendance: own percentage`, `my attendance: recent entries`,
   `admin page: analysis panel`. **This is a test-harness bug, not a product bug** — but it
   makes the suite fail every month and proves it is not being run.
3. **Stale fixtures (2 failures).** `seeder: the bundled dataset is the full
   three-programme bank` expects `SEED_TOTAL === 759`; the shipped bank is now **951** rows
   (matches `questionBankSeed.test.ts` and `data/question-bank/README.md`). Also
   `seeder: every row carries a sub-topic` expects 144 sub-topics; the data has **192**.
4. **ICU wording (1 failure).** `challans: shows the amount and the due date` expects
   `/Due 30 Sep/`, but `toLocaleDateString('en-IN', { day:'2-digit', month:'short', ...})`
   renders `30 Sept 2026` in current Node/browser ICU. The app is right; the regex is brittle.
   **Product note:** the same `formatDate` is used for the challan sheet/receipts, so any
   downstream logic comparing formatted dates is ICU-version sensitive.
5. **Selector drift (1 failure).** `prefilled schedule: still asks for the room` looks for
   `input[placeholder="e.g. 301-A"]`, but `AdminClassSchedule.tsx:1281` now uses
   `"e.g. 301-A (use the largest hall for merged classes)"`.

**Fix:** add `npm run test:render` to CI, then repair the harness: (a) re-export the two
missing prep symbols from the stub, (b) make the staff-attendance fixtures relative to the
current month (or inject a clock), (c) update the seeder expectations to 951/192, (d) use
the app's own deterministic date formatter, (e) update the room selector.

### 🟠 P2 — Dependency vulnerabilities in production paths

`npm audit --omit=dev` on the installed tree:

| Package | Severity | Exposure | Notes |
|---|---|---|---|
| **zod** (functions, direct `^3.25.76`, resolves 3.25.76) | **High** | Server request validation for every AI/question route | GHSA-mrhx-c7xc-m3w5, memory DoS on oversized constrained collections. Fix requires `zod@4.6.7+` (major) — or upgrade within v3 if a patched 3.x exists |
| **openai** (functions, direct `^4.104.0`) | **High** | Server AI calls | Flagged via zod range `4.55.0–5.23.2`; fix is `openai@7.68.0` (major) |
| **react-router / react-router-dom** (root, direct `^7.18.0`, resolves 7.18.4) | **High** | Every page, client-side routing | GHSA-2rq8-3rm6-2w8f (unauth DoS via route-manifest expansion), GHSA-qhgm-jj2j-75wj (prototype pollution). Fix `>=7.18.5` — in-range patch/minor |
| **puppeteer / puppeteer-core** (functions, `^25.3.0`) | **High** | Server PDF/resume rendering | Flagged via `chromium-bidi`; fix is `puppeteer@25.13+` per audit (in-range) |
| **@fastify/busboy** (transitive) | **High** | Multipart parsing path | 2× DoS + CRLF injection; fix available |
| **firebase** (root, `^12.15.0` → 12.19.0) | **High** | Client Firestore | `@grpc/grpc-js` cert-auth advisory + `re2js` ReDoS. `re2js@2.8.6` is **bundled into the client** (`dist/assets/firebase-*.js`). Fix is a firebase **major** (13.x) per audit — needs evaluation |
| **@grpc/grpc-js** (root transitive, functions transitive) | **High** | Firestore transport | GHSA-m9gg-hp2v-232j (cert validation) |
| **websocket-driver** (root via `firebase`→`@firebase/database`; functions via `firebase-admin`/`@firebase/database`) | **Critical** | **Not reachable in this app** — no RTDB usage anywhere; root cause is the `firebase`/`firebase-admin` meta-packages pulling the RTDB client | 5 DoS advisories. Removing the unused RTDB client (or `firebase` meta-package → modular imports) would clear the only critical |
| **vite** (dev) `<=6.4.3` | High | Dev/build only | Fix is vite 8 (major); not a production runtime risk |
| **sharp** (dev) `0.33.5` | High | Build-time image tooling | Fix 0.35.6 (major) |
| **undici / follow-redirects** (root) | High / Low | `undici` is dev-only (jsdom/openai dev peer); `follow-redirects` is via **axios** (prod) | axios bump clears follow-redirects |
| functions: `firebase-admin`, `@google-cloud/*`, `google-gax`, `teeny-request`, `retry-request`, `uuid` | Moderate | Server Firestore/Storage | All fixable only via `firebase-admin@14.5.1` major |

**CI note:** both audit steps run with `continue-on-error: true`, so none of this blocks a
merge. Given the app has live `zod`, `react-router`, `puppeteer` and multipart paths, the
non-blocking posture is no longer proportionate.

**Fix order:** (1) `react-router` → `>=7.18.5` (in-range), (2) `axios` patch,
(3) `puppeteer`/`chromium-bidi` in-range, (4) `zod` major with schema regression tests,
(5) `openai` major, (6) evaluate `firebase` 13 + `firebase-admin` 14, (7) drop the RTDB
meta-package surface to clear the critical `websocket-driver` chain.

### 🟠 P2 — `deploy:all` re-bundles indexes (documented fix has regressed)

`package.json:23`:
`firebase deploy --only firestore:rules,firestore:indexes,storage,functions,hosting`.
This is exactly what the 2026-09-07 audit's P2-10 said was fixed, and what
`docs/COMPLETE_PROJECT_AUDIT_2026-09-07.md` §10 records as "`deploy:all` now deploys
`firestore:rules,storage,functions,hosting`". It is back. It also now includes `storage`
(which the old fix wanted) but the indexes bundling remains — and `docs/HANDOFF_OPTIMISATION_2026-09-25.md`
explicitly says indexes must deploy **separately, before** the code that uses them.
A single API-rejected index aborts the whole rules+functions+hosting batch.

**Fix:** restore `"deploy:all": "firebase deploy --only firestore:rules,storage,functions,hosting …"`
and keep `deploy:indexes` separate. Update the audit close-out to note the regression.

### 🟠 P2 — Stale dependency/security documentation in README

- `README.md:139`: "**Node.js 18+** (Node 20 is required for Cloud Functions…)" — the repo is
  Node 22 everywhere (`package.json` engines, `functions/package.json` engines, all 3 CI jobs).
- `README.md:223`: "**Unit tests:** `npm run test:unit` (frontend: base-URL normaliser + PDF
  response contract)" — the root suite now runs 86 files / 941 tests.
- `README.md:227`: "full Firestore rules suite (~95 tests) … needs **Java 17+**" — it is now
  94+ tests and CI/firebase-tools v15 requires **Java 21** (as the OPS close-out documents).
- `README.md:124`: tree lists `firebase.json # … RTDB …` and the env example still implies
  RTDB context; `.env.production` still ships a live `VITE_FIREBASE_DATABASE_URL` even though
  no code reads it. The OPS close-out already declared RTDB removed.
- `README.md:257`: "The backend is an Express app … plus a few callable functions" — there
  are 129 callables and 8 non-HTTP triggers.

**Fix:** refresh these lines; drop `VITE_FIREBASE_DATABASE_URL` from `.env.production`
(and the RTDB instance, if still present, per the close-out).

### 🟡 P3 — Performance / delivery

- Initial JS ≈ 2.4 MB raw (~700 KB gzip). Eager/large chunks: `firebase` 879 K,
  `courseCatalog` 842 K (gzip 238 K — by far the largest route chunk; confirm it is really
  lazy and not pulled into the shell), `pdf` 594 K, `xlsx` 492 K, `mui-core` 473 K,
  `charts` 463 K, `index` 486 K, `SuperAdminQuestionBank` 325 K, `PrepPublicViewer` 334 K.
- PWA precache is **fixed** vs the 2026-09-26 audit (was 9.7 MB / 376 entries → now
  24 entries / 2.6 MB). Good.
- **Fonts:** `index.html` still loads Inter + Noto Sans render-blocking; the Indic families
  are now loaded on demand via the i18n layer (improvement over the old 7-family finding).
  Consider self-hosting/preloading the two critical families.

### 🟡 P3 — Small code-hygiene items still open

- `useAIQuestionGenerator.ts:25` still reads `localStorage['collegeId']` — a key `AuthContext`
  never writes (only `vriddhi_college_id`). Harmless fallback, but dead. The P1-7 "first
  college" fallback itself is correctly removed (fails closed).
- `HODDashboard.tsx:27` hardcodes `HOD_DEPT = 'BA'` as the fallback when the profile has no
  department — a real HOD from another department sees BA data until their profile resolves.
  Prefer failing to the claimed department, not a demo default.
- `mustChangePassword` is now fully implemented (`MustChangePasswordGate` +
  `clearMyMustChangePassword` callable) — closing the old P2-11 item. ✅
- `provisionUser` still has no in-repo driver (documented as server-only). Confirm the ops
  path that calls it or gate it further. (Carried from 2026-09-26 P2-8.)
- `docs/OPS_CLOSEOUT_2026-10-11.md` says RTDB is verified removed, but `.env.production`
  still contains the RTDB URL — cosmetic, but it contradicts the close-out.

### 🟢 P4 — Repo hygiene / maintainability

- Root markdown sprawl is **fixed** (only `README.md`; the rest moved to `docs/archive/`).
- `src/Docs/firbase`, `Layout_PATCH.txt`, package-name typo, root `engines` — all **fixed**
  (`name: vriddhi-attendance`, `engines.node: 22`). Do not re-report the stale 2026-09-26
  naming findings.
- **Binaries externalised** (2026-12-02 follow-up pass): the marketing decks/PDFs/ZIP,
  `fonts/`, and the two oversized renders (`vriddhi-primary-lockup.png` 3.5 MB,
  `vriddhi-mark-hero-light.png` 0.6 MB) are no longer tracked. They live in the
  verified Google Drive folder documented in `marketing/ASSETS.md`, with a
  round-trip-verified SHA-256 manifest and restore steps. Builders, `brand/logo/svg|png`,
  `public/icons`, `public/brand/hero/*@600.png` and `VriddhiLogo.tsx` remain tracked.
- **Frontend has no linter** (no ESLint config, `noUnusedLocals: false`). Only the functions
  package is linted. 203 K lines of TSX with no lint gate. (Carried P1-4/P4-16.)
- **Test registration is guarded** (`scripts/check-tests-registered.cjs` runs first in both
  `test:unit` scripts) — the old "6 orphaned test files" finding is fixed. ✅
- `firebase.json` now names `firestore.rules` (not `current-firestore.rules`), has no RTDB
  section, and hosting headers are sane (immutable assets, no-cache sw.js/index). ✅

---

## 4. Rules-of-engagement / security compliance matrix

| Rule | Status |
|---|---|
| Never delete an Auth account | ✅ `resetCollegeData` defaults `deleteAuthUsers: false` (explicit opt-in). Only other delete is `studentAuth.ts:658` compensating rollback of a just-created account |
| Never write a password to Firestore | ✅ `noPasswordField()` / `secretFieldDeletes()` |
| Claims are the authz source | ✅ Firestore rules claim-only · ✅ Storage claim-only + `studentDocId` pointer · ✅ Express `verifyAuth` claim-only (profile used for name/email only) · ✅ `isSuperadmin()` doc fallback is superadmin-writable only |
| ≤10 get()/exists() per query; guard field reads | ✅ pointer short-circuits; `prep_paper_answers` `'rejected' in resource.data` guard fixed (2026-10-11) |
| Server-side `where`, never client filter after limit | ⚠️ unchanged from prior audits: `fetchTodaySchedule` (student schedule) still matches cohort client-side after `limit(500/1000)`; several admin/faculty pages cap students at 500–1000 with no paging (see §5) |
| Rules denial ≠ callable denial | ✅ error classification present |
| Indexes: never "delete console indexes not in file" | ⚠️ file has 81 composites; console may hold more. Keep discipline |
| Deploy rules+hosting separately from indexes | ❌ `deploy:all` re-bundles indexes (§3 P2) |
| Security headers / CORS | ✅ helmet on `api` + `pdf`; CORS allow-list (prod + preview-channel prefix + localhost + `CORS_EXTRA_ORIGINS`), tested in `cors.test.ts` |
| Rate limiting | ✅ global per-IP + per-user budgets for resume/PDF/import/intake |
| Secrets in tree | ✅ none; `.env.production` holds only public web config |

---

## 5. Data-access risk register (carried, re-confirmed)

These were found in the 2026-09-07 audit and are **still present** in this tree:

1. `src/modules/student/hooks/useStudentSchedule.ts:47` — `weeklySchedules` scoped by
   `collegeId`+`branch` server-side, then `batch/semester/division` matched **client-side
   after `limit(1000)`**. A college+branch with >1000 weekly rows silently loses cohorts.
2. `src/modules/admin/api/dashboardApi.ts` — `fetchStudents`/`fetchAttendanceRecords` cap at
   `limit(500)` then filter course/batch client-side; `trackRead` stops counting after 500 and
   returns empty for the rest of the session (the "read budget" is a fail-closed, but the
   dashboard silently shows partial data beyond 500 students).
3. `src/modules/admin/api/examManagementApi.ts:171,543`, `BCUComplianceDashboard.tsx:45,50`,
   `UUCMSIntegration.tsx:30`, `GradeRecords.tsx:237`, `TestScheduler.tsx:134`,
   `FacultyStudentAnalysis.tsx:130,168`, `FacultyAnnouncements.tsx:143`,
   `courseCloud.ts:133` — all `limit(500/1000)` with client-side filtering and no paging.
   Fine at current scale (~382 students); a hard ceiling as colleges grow.
4. `src/hooks/useAssessment.ts:404`, `src/modules/admin/api/scheduleApi.ts:799–861`,
   `src/modules/faculty/api/sessionTopicsApi.ts:215`,
   `src/modules/student/api/studentDataApi.ts:304,536` — same pattern.

**Recommendation:** introduce server-side cohort filters + pagination (or aggregation
counts, as `fetchDashboardCounts` already does) for any collection that can exceed ~500 rows
per tenant.

---

## 6. Prior-audit disposition (what was fixed vs. what came back)

| Item | Prior claim | 2026-12-02 verdict |
|---|---|---|
| `/unauthorized` page | Fixed (archive #6); "present" (09-26) | ❌ **Regressed — not routed** |
| `deploy:all` split from indexes | Fixed (P2-10) | ❌ **Regressed — indexes back in `deploy:all`** |
| `mustChangePassword` consumed | Deferred (P2-11) | ✅ Implemented (`MustChangePasswordGate`, `clearMyMustChangePassword`) |
| Storage claim-only identity | Fixed (P0-2) | ✅ Holds |
| Express claim-only authz + staff read gates | Fixed (P0-3) | ✅ Holds |
| `resetCollegeData` Auth-delete default | Fixed (P0-1) | ✅ Holds |
| HOD dashboard / faculty mock screens | Fixed (P1-4) | ✅ Holds (no `MOCK_*` arrays, no `NotConnectedBanner` left; HOD now reads `useDashboardData`) |
| `FacultyStudentAnalysis` NaN% | Fixed (P1-5) | ✅ Holds (null-guard renders `—`) |
| AI generator "first college" fallback | Fixed (P1-7) | ✅ Holds |
| Test registration / CI unit tests | Fixed (P1-1/2) | ✅ Holds; `|| true` is gone; 941 + 1477 tests run |
| Nightly full rules suite | Added (P1-3) | ✅ Holds (Java 21, annotations + artifact) |
| Functions lint in CI | Added (P1-4) | ✅ Holds (`--max-warnings 0`) |
| `helmet` used | Added (P2-6) | ✅ Holds on `api` and `pdf` |
| CORS allow-list | Added (P2-7) | ✅ Holds, unit-tested |
| RTDB removed | Verified (OPS close-out) | ✅ Code/config removed; only `.env.production` URL remains |
| Root markdown sprawl / typo dirs | Fixed (P4-13/15) | ✅ Holds |
| PWA precache 9.7 MB | Open (P3-10) | ✅ Fixed (2.6 MB / 24 entries) |
| Marketing binaries in git | Open (P4-14) | ❌ Still tracked (21 MB) |
| Frontend lint | Open (P1-4/P4-16) | ❌ Still none |
| `test:render` harness | 382/382 (09-26) | ❌ **Now 299/324 — red and unwatched** |
| `provisionUser` driver | Open (P2-8) | ❌ Still no in-repo driver |
| Dependency majors (vite/sharp/firebase) | Open (P4-16 / DEPENDENCY_SECURITY) | ❌ Open; exposure has grown (see §3) |

---

## 7. Recommended roadmap

**This week (small, high-value):**
1. Add the `/unauthorized` route; fix `/admin/fees` → `/admin/fee-management` (P1-1/2).
2. Restore the `deploy:all` split (P2). Update the 09-07 close-out to record the regression.
3. Add `npm run test:render` to CI, then fix the 5 harness causes in §3 P1.
4. In-range dependency bumps: `react-router@^7.18.5`, `axios`, `puppeteer`/`chromium-bidi`,
   `@fastify/busboy` transitive.
5. Refresh README (Node 22, test counts, Java 21, function count) and drop the RTDB URL.

**Next two weeks:**
6. `zod` v4 migration (server validation is a direct DoS surface) with the existing
   `validateRequest`/schema tests as the safety net; then `openai` v7.
7. Evaluate `firebase` 13 + `firebase-admin` 14 majors; plan removal of the `firebase`
   meta-package/RTDB surface to clear the critical `websocket-driver` chain.
8. Make `npm audit --audit-level=high` blocking for production deps (keep non-blocking for
   dev-only), now that the real exposure is enumerated.
9. Frontend lint standard (ESLint 9 flat config or Biome) with `react-hooks`, starting as a
   warning ratchet.

**This quarter:**
10. Server-side pagination/cohort filters for the collections in §5.
11. Externalise marketing/brand binaries (Releases or LFS).
12. Confirm or gate `provisionUser`; remove the dead `localStorage['collegeId']` fallback;
    replace the `HOD_DEPT = 'BA'` demo default with claim-derived department or an honest
    empty state.

---

## 8. Method notes

Static: full tree read of configs, CI, rules, middleware, route modules and prior audit docs;
TS compiler (frontend + functions); function-export and callable/route contract scripts;
secret scan; `npm audit --omit=dev` on both packages; bundle inspection of `dist/`.
Dynamic: `npm ci` both packages, production Vite build (63 s), functions tsc, functions eslint,
both unit suites, dead-code scan, course validation, both render harnesses.
Not executable in this sandbox: the Firestore/Storage rules emulator suite (no Java in the
sandbox) — reviewed statically against the 2026-10-11 fix notes and CI's nightly run history;
run `npm run test:rules` locally or rely on `rules-nightly.yml` before deploying rule changes.
Every test-harness experiment was reverted; the working tree is clean at the commit above.

---

## 9. Fix pass (2026-12-02, same branch)

All P1 items from §3/§7 are fixed and re-verified on this tree.

| # | Fix | Files |
|---|---|---|
| 1 | Registered the `/unauthorized` route (access-denied page was unreachable) | `src/routes/index.tsx` |
| 2 | `/admin/fees` → `/admin/fee-management` (both the desk card and the overdue to-do) | `src/modules/office/pages/AccountsDesk.tsx` |
| 3 | `deploy:all` no longer bundles `firestore:indexes` (separate `deploy:indexes`, as the 09-07 close-out intended) | `package.json` |
| 4 | Repaired the full render harness: frozen clock for month-scoped fixtures, shipped 951/192 seed expectations, ICU-derived challan date, `^=` room selector, prep stub re-exports `PREP_PAPER_FILE_PROGRAMS` + learner-progress API, prep fixtures updated to the engineering-only public program bar | `scripts/render-check/run.mjs`, `scripts/render-check/stubs/prepContentService.ts` |
| 5 | `npm run test:render` now runs on every PR (was course-slice only, which is why the harness rotted) | `.github/workflows/ci.yml` |
| 6 | Removed the unused `test:render:cost` duplicate script | `package.json` |

Verification after the pass: `test:render` **400/400, 0 crashes** (was 299/324, 15 crashes),
`test:render:courses` 126/126, `test:unit` 941/941, `tsc` clean, production build clean,
dead-code clean, test-registration guard clean, and the `/unauthorized` copy is now present in
the built bundle (`dist/assets/index-*.js`), proving the page is reachable and shipped.

## 10. Remediation pass (2026-12-02, later same branch)

| Area | Change | Evidence class |
|---|---|---|
| Silent read ceilings | Every tenant-growing list read now pages through `src/shared/utils/firestorePagination.ts` (`readAllPages`). Exact-tag / GRN / duplicate-invoice / `limit(1)` lookups and explicit `options.limit` one-page APIs stay bounded on purpose. | typechecked + unit + render |
| Library reservation queue | `returnLoan` picks the next borrower from the whole waiting queue (was the first 50 rows). `countWaitingReservations` uses `getCountFromServer`, not a capped row read. | typechecked |
| Question bank | `getAllQuestions` and both index-missing fallbacks read the full college bank instead of the first 100/500 rows. | typechecked |
| Notification fan-out | Recipients deduplicated and committed in mutable 450-recipient batches. | typechecked + build |
| Frontend lint | ESLint 8 + typescript-eslint 7 + react-hooks; `npm run lint` in CI. | lint 0 warnings |
| Dependencies | Non-forced `npm audit fix`; root production and functions production audits are **0**. Residual 12 advisories are development/build-tree only, whose fixes are majors (typescript-eslint 8, Vite 8, vite-plugin-pwa 1.1, sharp 0.35). No forced major upgrade. | audit JSON |
| Docs / env | README: Node 22, current test counts, 129 callables, RTDB removed from stack/tree; `.env.production` no longer carries the retired RTDB URL. | reviewed |
| Assets | Marketing/brand binaries in Google Drive (`marketing/ASSETS.md`), verified by download-and-hash. Runtime assets unchanged. | round-trip verified |

**Gate status after this pass:** `tsc` 0 · lint 0 · `test:unit` **948/948** (150 suites) ·
`test:render` **400/400** · production build clean.

**Not validated here — do not claim it:** the pager's tests prove client behaviour only.
Server indexes, Firestore security-rule permissions and backend cursor performance have
**not** been exercised against a live project. Run `npm run deploy:indexes` and walk the
paged screens on a real tenant before treating the ceilings as closed in production.

**Still open from §7 (next pass):** `zod` v4 / `openai` v7 / `firebase` 13 /
`firebase-admin` 14 majors (each needs a migration, not a bump), and the residual
build-tool major upgrades listed above.
