# Vriddhi Engineering — release audit

**12 December 2026 (UTC)** · Source: `46df621287f0a9ce601d37edf02a23001ada3d02` · Branch: `arena/857981ea-vriddhi-engineering`

**Decision: hold a broad production rollout until the six P0s are closed with repeatable evidence.** At the baseline (commit `46df6212`), both builds and all 2,443 unit tests passed. Independent checks found six release blockers affecting college isolation, identity integrity, test eligibility, event delivery and grades. This is a repository assessment, **not** evidence of a production incident. **Since the baseline, this branch carries a repair pass** — identity/claim hardening, rules, department scoping, indexes and the parent route — described in the *Repair applied* notes under each finding; nothing has been deployed, and the rules case suite has still not run against the emulator locally.

**27 findings:** [6 release blockers](#1-release-blockers) · [13 high-priority workflow risks](#2-high-priority-workflow-and-operational-findings) · [8 quality and scale findings](#3-quality-scale-and-release-hardening) · [Verification results](#4-what-was-verified) · [Release checklist](#5-release-checklist-and-order-of-work)

## Decision for the release owner

| Priority | Affected operation | Immediate decision |
| --- | --- | --- |
| P0-01 | Multi-college data access | Require verified college boundaries for both individual reads and lists before adding tenants. |
| P0-02 | Student account provisioning | Stop automatic account reclamation on an email collision. Route ambiguous rows to review. |
| P0-03 | Restricted tests | Do not rely on “Specific Sections” or “Specific Students” for a high-stakes test until targeting is exact. |
| P0-04 | Automatic coding grades and attendance totals | Verify the actual database bindings. Reconcile existing jobs and summaries before relying on them. |
| P0-05 | Timed coding attempts | Hold affected results for review. A disconnected browser must not change an answer's grade. |
| P0-06 | Built-in CSE 85-question template | Withdraw this revision from graded use. Check duplicates and frozen schedules, not just the library. |

**First operational step:** establish a separate test project. The Firebase project aliases `staging` and `default` currently select the same project (`.firebaserc:3–4`). Do not run a repair, seed, reset, backfill, index deletion or deployment against either alias to check this report. This is separate from the **database ID** mismatch in P0-04.

**Priorities:** P0 blocks the affected release. Fix P1 before relying on that workflow. Plan P2 for the next quality or maintenance cycle.

**Evidence:** **Reproduced** means observed locally with synthetic inputs, a built artifact or the browser. **Source** means traced in the checked-in contracts. **Deployment check** means actual impact depends on external state. Line references are for the audited commit, relative to the repository root.

## 1. Release blockers

### P0-01 · Staff read policy does not consistently enforce college scope

**Source · Identity and data platform.** `firestore.rules:141–148` defines staff by role and suspension state; `sameCollege` is a separate predicate (`:179–186`). The student, attendance and submission rules apply stronger ownership/college conditions to individual reads than to staff lists (`:409–433`, `:1237–1255`, `:1645–1654`). Assignment reads are also broadly allowed for staff (`:1640–1642`). Several nested academic collections also lack a comparison to the parent college for staff reads (`:668–701`). The same distinction matters for local question and paper content (`:1197–1209`). A filter in a React screen is not an authorization boundary. This is a policy discrepancy, **not** a claim that anyone accessed another college's data.

**Fix and verify:** document which data is deliberately shared (e.g. platform templates) versus college-private. Apply the same college and, where required, department policy to both get and list. Align legitimate query constraints in the same release, using scoped server projections where necessary. Require a two-college emulator matrix for each private collection, covering students, ordinary staff, office staff, employees, suspended identities and platform operators. Prove positive cases still work and foreign-tenant cases are denied. Include the browser-cache check in P1-01.

### P0-02 · Student import can repurpose an existing staff identity

**Reproduced with simulated Auth and Firestore · Identity.** The importer is superadmin-only (`functions/src/studentAuth.ts:245`). Its preflight distinguishes existing student emails from emails in `users`, but the reclaim branch does not establish that an existing account is an orphaned **student**. It checks a conflicting college claim, then changes the account, replaces claims and merges a student profile (`:284–334`, `:384–503`, `:568–614`). A same-college faculty collision in the fixture returned **success, reclaimed 1, role student**. A genuine Auth-only orphan without the `users` anchor instead takes the create path. Rollback only compensates a newly created UID (`:653–670`); a failed database write after reclaim can leave a changed account. No real accounts were contacted.

**Fix and verify:** separate create from deliberate recovery. Require matching, independently verified student ownership, active status, tenant and UID; reject staff, disabled, conflicting or indeterminate identities without changing them. Require explicit audited approval for recovery. Make retries resumable and registration uniqueness atomic per college; the pre-read and in-memory sets are not a concurrency guard. Test duplicate imports, two concurrent requests, staff collision, Auth-only orphan and a failed commit. The original identity must be unchanged on refusal or recoverable on failure.

### P0-03 · A restricted test can reach students outside the selected group

**Reproduced · Assessments.** `TestScheduler.tsx` offers “Specific Sections” and “Specific Students” and sends explicit targets alongside cohort labels (`src/modules/faculty/components/TestScheduler.tsx:313–325,730–759`). `functions/src/studentAssessments.ts:1938–1985,2048–2062` can derive branch/batch labels from the selected section. After a student fails the explicit match, `testTargetsStudent` can still return true from the broader cohort fallback (`:478–518`). The same predicate governs listing and resolving a test (`:520–544,925–929`).

In a synthetic college, a student in **section B** saw the scheduled **section A only** test. A separate individual-only test for another student also appeared when the labels matched; it did not appear without those labels. The code still checks college identity first. This reproduction concerned different groups within one college. The scheduler also slices selections to 100 sections / 500 students instead of rejecting overflow.

**Fix and verify:** give every new test an explicit audience mode. For restricted tests, only the explicit audience may match. Reserve a cohort fallback for tagged legacy documents without explicit targets. Reject or page oversized selections. Verify list, instructions, start, resume and submit agree for A/B, identically named sections across semesters, selected individuals, and a deliberate college-wide test.

### P0-04 · Both Firestore event triggers listen to the wrong database

**Built metadata + source · Platform.** The database named **`default`** and the provider's **`(default)`** are distinct. Firebase configuration, the client and server writers use the former (`firebase.json:96–100`, `src/Firebase/config.ts:22–30`, `functions/src/config/firebase.ts:9–10`). Both compiled Firestore event definitions have `eventFilters.database = '(default)'`:

| Consumer | Publisher / reader | Consequence with the checked-in bindings |
| --- | --- | --- |
| `judgeCodingSubmissions` — `functions/src/codingJudge.ts:238–264` | `functions/src/studentAssessments.ts:1505–1519` writes `codingJudgeJobs` in the named database | A normal coding submission can remain pending without the create event reaching the judge. |
| `onAttendanceRecordWrite` — `functions/src/attendanceSummary.ts:280–316` | `src/modules/faculty/api/facultyApi.ts:503–513` and `src/modules/admin/api/attendanceApi.ts:127–132` write attendance records | The incremental summary can stay absent or stale. A missing summary has a raw fallback; an existing stale one can be trusted (`src/modules/student/api/studentDataApi.ts:394–397`). |

**Fix and verify:** explicitly bind the triggers to the intended named database, confirm location and Eventarc compatibility, and assert the built filters in CI. **Do not rename the database or repoint the application to the provider default.** In an isolated project, confirm a new job reaches a final judge/manual state and create/edit/delete attendance events change the right summary exactly once. Inventory already queued jobs and stale summaries before a reviewed, idempotent replay. Creating a trigger does not replay old creates. See P1-03 and P1-06 for independent Storage and reconciliation issues.

### P0-05 · Server expiry awards a final zero before code has been judged

**Reproduced · Assessment grading.** The pure grader reserves answered coding marks as `pending_judge` (`functions/src/assessmentGrading.ts:381–405`). Normal submission includes `needsJudge` in the finalization decision and writes a job in the transaction (`functions/src/studentAssessments.ts:1421–1519`). `finalizeExpiredAttempt` checks manual grading only, sets final marks and increments counters without queuing code (`:2646–2773`). This is independent of P0-04.

| Same saved, nonempty coding answer, 100 marks available | Attempt | Breakdown | Judge jobs | Final result |
| --- | --- | --- | ---: | --- |
| Explicit submit | `submitted` | `pending_judge` | 1 | Not yet graded |
| Scheduled expiry | `graded` | `pending_judge` | 0 | **0 / 100, F** |

**Fix and verify:** share one transactional finalizer across explicit, browser-timer and server-expiry paths. Reserve judge marks, enqueue once, and do not finalize while any judge/manual work remains. Test unanswered code, coding-only, mixed manual/code, retries and expiry racing a submit. Review already finalized rows with pending breakdowns under academic oversight before issuing any corrected results.

### P0-06 · The ready CSE template has five invalid coding rubrics

**Reproduced from the repository CSV through the scheduling handler · Assessment content.** The built-in template uses `data/question-bank/CSE_PreAssessment_85Q_QuestionBank.csv` (`src/modules/superadmin/data/questionBankSeed.ts:30,92`). The coding definitions are keyed by short titles, but lookup uses full problem text (`src/modules/admin/data/builtInPlatformTemplates.ts:45–149,176–226`). All five miss. The fallback creates one blank-input example and an identical scored case whose expected output is a **prose algorithm**, not program output.

- The actual built-in and its duplicate passed client readiness. `checkPaperScheduling` accepted 85 questions, zero issues. The schedule froze five defective cases. All 85 prompts were distinct. The 80 MCQs each had one marked option, all matching the source answer key (`docs/assessments/CSE_PRE_ASSESSMENT_85Q.md:602–647`); this checks consistency, not independent academic correctness.
- The CSV sums to **230 marks**; the source guide suggests **150 minutes** and coding weights 20/20/30/30/50. The built-in specifies **580 marks / 205 minutes**, including 100 per coding task (`src/shared/utils/testTemplate.ts:109`; `docs/assessments/CSE_PRE_ASSESSMENT_85Q.md:6–15,386–551`). The fixed 100 may be intentional, but each prompt still includes its original, different weight. Approve one version rather than silently converting the marks. Even the unused Two Sum case at `builtInPlatformTemplates.ts:83` selects values adding to 10, not the target 9.
- The production build contains the bundled seed and reference answers. Treat client-shipped material as practice content, not confidential exam material. A remote template with the same code takes precedence (`src/modules/admin/api/testTemplateApi.ts:223–265`); none was inspected. This finding concerns the distributed built-in, not every remote copy.

**Fix and verify:** key definitions by stable problem ID, reject missing runnable cases, check each expected result against a reference solution and a deliberately wrong solution, and keep confidential cases/scoring data server-side. Agree on a versioned time and marks specification. Test **CSV → duplicate → persist → schedule → judge → result**, including the five problems. Fix or retire affected frozen copies separately: scheduling creates independent question documents (`functions/src/studentAssessments.ts:2104–2108`).

## 2. High-priority workflow and operational findings

### P1-01 · A previous session's data can survive sign-out

**Source + cache reproduction · Frontend/identity.** The module-level QueryClient lives above Auth and considers data fresh for two minutes (`src/main.tsx:25–43`). Sign-out clears the local college ID, not the query cache, and the shared layout navigates without reloading (`src/modules/auth/context/AuthContext.tsx:142–188`, `src/shared/components/Layout.tsx:943–948`). Some keys omit both tenant and user: `UUCMSIntegration.tsx:26–70`, `ExamManagement.tsx:24–43`, `ObeMappings.tsx:24` under `src/modules/admin/pages/`. With that client configuration and the UUCMS roster key, a second synthetic tenant received the first tenant's cached result. This was a cache-level test, not two live logins. The dedicated employee college switch does reload the page (`EmployeeDashboard.tsx:71–79`).

**Fix and verify:** namespace private queries by college, principal and relevant scope. Cancel outstanding requests, clear sensitive query/mutation data and reset providers on sign-out or identity change. Test A → logout → B without refresh, different roles within one college, a late response from A and an employee switch. No previous data should render, even briefly.

### P1-02 · Student creation, placement and credential delivery disagree

**Reproduced + source · Superadmin/identity.**

- The single-student modal marks only name and email required. A synthetic minimal row reached the handler and failed with `Missing department/branch`. Department, batch, division and semester 1–12 are required. `semester: s.semester || 1` masks an omitted or zero semester. Blank registration numbers are accepted, then added to the same-batch duplicate set (`studentAuth.ts:348–395,618–620`), so the next blank can fail. Branch/batch options now have real sources, but the create path persists `department`, not the canonical `branch` and `branchId` used by academic updates. The valid fixture created a record without `branchId`. See `src/modules/superadmin/pages/SuperAdminCollegeDetail.tsx:158–201,232–257,888–975`, `src/modules/superadmin/api/superAdminApi.ts:975–988`, `functions/src/studentAuth.ts:158–173,535–610` and `functions/src/studentManagement.ts:83–125`.
- `useImportUsers` invalidates dashboard/college queries, not the mounted students query (`src/modules/superadmin/hooks/useSuperAdmin.ts:323–328,372–380`). The explicit roster refetch at `SuperAdminCollegeDetail.tsx:275` belongs to **reset**, not add. A successful add can leave the visible list and derived options stale.
- The single-student flow requests a temporary password, but the claims written at `studentAuth.ts:481–489` do not set the prompt's `mustChangePassword` marker (`src/modules/auth/components/MustChangePasswordGate.tsx:30–45`). In reset-link mode, a simulated link-generation failure produced **success, no link, zero warnings** (`studentAuth.ts:509–524,624–636`). Merging the mirror without a delete sentinel also does not remove legacy secret fields as the comment implies (`:604–609`; compare `functions/src/identityShared.ts:609–618`). This does not establish that such fields currently exist.

**Fix and verify:** share the validated cohort schema across add/CSV/update, settle whether registration is mandatory, resolve the registry on the server, update all mirrors and invalidate affected lists after success. Separate identity creation from delivery status. Prefer individually issued reset links, surface a retryable delivery failure, enforce the agreed rotation policy and explicitly scrub legacy fields. Test a new college with no roster, an invalid semester, link failure, a valid add visible immediately and a schedule matching that new student.

### P1-03 · Storage authorization depends on records written elsewhere

**Source + deployment check · Storage/finance.** Assignment upload sessions are created in named `default` (`functions/src/studentPortal.ts:439–464`). Storage authorization reads users, assignment and session documents under `(default)` (`storage.rules:83,100–145,171–188`). The same problem affects fee-payment ownership (`:312–332`). A valid session in the application database alone cannot satisfy that lookup. Also, the finance matrix includes `accounts` (`src/modules/auth/permissions.ts:77–83`), and the fee UI uploads proof (`AdminFeeManagement.tsx:185`), but Storage's `isStaff()` excludes that role (`storage.rules:86–88`).

**Fix and verify:** verify supported cross-service database bindings in an isolated project. Do not blindly substitute a database name in Storage rules. If direct checks cannot consult the authoritative store, use a server-authorized upload session with narrow path, size, type, expiry and finalization checks. Align proof access to finance duties, not the broad academic staff list. Test valid owner and accounts uploads, expiration, replacement, wrong tenant, oversized content, finalization and cleanup. The current default-database rules fixtures are insufficient proof of parity.

### P1-04 · The scheduler drops authoring choices and follows a different role policy

**Reproduced + source · Assessment product.** The wizard persists instructions, cohort choices and delivery options, including shuffle, tab limit and candidate report/release settings (`src/modules/admin/pages/CreateTestWizard.tsx:209–225,428–434,530–619`; `src/modules/admin/api/testTemplateApi.ts:136–157`). Scheduling starts a separate state model. Deep linking transfers paper, labels, title and duration, not the full policy (`src/modules/faculty/components/TestScheduler.tsx:93–133,302–333,412–434,549–555`). Scheduling the duplicate without re-entering these options changed the tab cap from **3 to 0 (unlimited)** and the instruction length from **442 characters to 0**. Result access uses grading status and publication/end time rather than the wizard report controls (`functions/src/studentAssessments.ts:1597–1606,1635–1637,2016–2029,2063–2075`). The release date guard exists; it is not equivalent to disabling the report or choosing individual fields.

The documented D2 decision includes employees and makes principals read-only (`docs/ASSESSMENT_CREATE_TEST_FLOW.md:21–23`). The UI also offers employees assessment authoring (`src/modules/auth/permissions.ts:38–47`, `src/modules/employee/employeeNavGrants.ts:12–15`). The server manager check excludes employees and includes principals for scheduling (`studentAssessments.ts:138–156,1865–1872`). A synthetic employee schedule returned `permission-denied`. Preflight exceptions are warned and ignored (`TestScheduler.tsx:232–252`).

**Fix and verify:** agree on a single role/action matrix, enforce active college and grants server-side, and distinguish read-only oversight from mutation. Freeze the versioned delivery policy, show effective settings before publish and enforce them on result reads. Test wizard and list entry points, disabled/manual/immediate results, all author roles, a missing grant and a policy error during preflight. Do not offer settings that are not implemented.

### P1-05 · Limits silently change assessment contents, visibility and reporting

**Reproduced · Assessments/data.** References below are in `functions/src/studentAssessments.ts` unless noted.

| Synthetic input | Observed output | Cause |
| --- | --- | --- |
| 401 embedded questions | Validation OK for 400; only 400 scheduled | The embedded loader stops before the maximum-size check (`:35,394–412,1773,1919–1925`). |
| Only eligible test at position 201 | Zero cards | College limit 200 before targeting. Attempts also stop at 500, with at most 50 extra test lookups (`:898–929`). Management listing stops at 200 (`:1729–1732`). |
| 501 graded attempts, absent old counters | 500 report rows, 500 graded, requested counter increment of 500 | Projection is capped before aggregation and counter repair (`:2462–2523`). Concurrent report views could also apply a repair twice. |
| One stored review event per attempt | Report showed zero events | The report projection omits `proctorEvents` but later summarizes it (`:1307–1309,2462–2473,2630–2635`). Two identical conditional warning panels exist in `src/modules/faculty/components/AssessmentTestReports.tsx:548–584`. |

**Fix and verify:** reject excessive papers **before** slicing. Query a student-targeted index or page all eligible candidates. Return explicit cursors and completeness metadata, use authoritative aggregates for totals and move repair out of reads into an idempotent reconciliation job. Project a bounded review summary and render one neutral notice; absence of evidence is not a verdict. Cover boundary ±1, mixed statuses, nonmatching early pages, duplicate requests and complete exports.

### P1-06 · Attendance repair does not guarantee correct totals or coverage

**Reproduced + source · Attendance.** In `functions/src/attendanceSummary.ts:280–318`, the guard remembers only the last event ID. Two creates followed by redelivery of the first produced a total of **3 instead of 2**. A same-count present → absent correction left the stale present count untouched during reconciliation (`:259–267,369–391`). The nightly job visits at most the first 200 existing summaries; the backfill takes the first 400 students per college without a continuation (`:44–46,409–425`). Missing summaries are not in the nightly scan. Per-student reconstruction does page its raw rows (`:333–356`); the outer scan does not.

**Fix and verify:** track idempotency across interleaved events or rebuild changed student partitions from source. Handle ownership corrections, detect same-count changes, persist progress through the whole roster and add an explicit stale-data signal. Test repeated runs with 401+ students, a missing summary, delayed replay, an edit and a delete. Compare totals, subject, month, recent entries and policy percentage against raw data.

### P1-07 · Payment settlement and regional routing need independent fixes

**Source + compiled metadata · Finance/platform.** `functions/src/payments.ts:93–141,194–218,242–251` updates the fee and writes a randomly keyed transaction atomically **with each other**, but checks and marks the order separately in both verification and webhook paths. A crash after credit can leave a fee paid and an order open. The remaining-balance guard prevents ordinary overpayment; it does not provide idempotent success for replay. This is not a claim of an actual duplicate charge.

The two payment callables and `razorpayWebhook` have **no explicit region** (`payments.ts:144,183,224`; `functions/src/globalOptions.ts:8`). The client binds `asia-south1` (`src/Firebase/config.ts:30`, `src/shared/utils/paymentGateway.ts:10–11,47–63`). Installed Firebase CLI 15.31.0 retains a unique existing location, but its new HTTPS endpoint resolution returned `us-central1` (`firebase-tools/lib/deploy/functions/prepare.js:355–386`, `services/index.js:20–28`). Running regions, keys and webhook configuration were not queried. A callable not found is distinct from an intentionally unconfigured gateway.

**Fix and verify:** use one transactional settlement keyed by immutable provider order/payment identity. Check the order, fee, currency/amount and existing receipt together; replay must return the same result. Reconcile orphaned orders. Inventory live locations before pinning or migrating, including the provider webhook. Verify in test mode with both delivery orders, concurrent replay, interrupted settlement, a changed balance, missing keys and duplicate notifications. See index requirements in P1-12.

### P1-08 · University result import is disconnected from official transcripts

**Source · Registrar/grades.** `src/modules/admin/pages/ResultImporter.tsx:53–56` invokes a browser writer. `src/modules/admin/api/resultImportApi.ts:438–551` queries/writes nested `colleges/{id}/gradeRecords` and `universityResults`. Neither path is granted by the committed rules. Official grades use **root** `gradeRecords`; client writes are intentionally denied (`firestore.rules:1661–1674,2086–2088`, `functions/src/gradeRecords.ts:155–169,203–228,263–292`, `src/modules/student/api/studentDataApi.ts:683–698`). The importer would additionally set cumulative GPA to this semester's SGPA (`resultImportApi.ts:554–564`). The official management list itself stops at 500 subject rows, not 500 students.

**Fix and verify:** use a validated server import into the existing draft, audit and approval flow. Do not grant generic client writes to academic records. Key rows deterministically, page the management list, make retries idempotent and calculate CGPA from applicable credits and semesters. Verify two semesters, re-import, correction, partial failure, publication and the student's transcript against a registrar-approved example.

### P1-09 · Exam management and hall-ticket download are incomplete

**Source · Registrar.** There are routes for `/admin/exam-management` and `/student/hall-tickets`. The client targets college `examSessions`, their subjects, hall tickets and room allotments, plus `examRooms` and `universityNotifications`. The checked-in rules do not match those subcollections (`firestore.rules:529–540,2086–2088`). The student page catches fetch errors without distinguishing them from empty results. Its download button displays an alert, and the QR is an icon (`src/modules/student/pages/StudentHallTickets.tsx:69–114,308–317,351–357`). `ExamManagement.tsx:8–14,210–217` has inactive action buttons and no call to the generation helper.

Even if enabled, `src/modules/admin/api/examManagementApi.ts:179–251,282–346` does not constrain the roster by session semester, loads attendance separately per student, treats no records as 100%, excludes `late` unlike the summary, and uses new Firestore document IDs on every run. Eligibility policy must be explicit.

**Fix and verify:** label unavailable controls or remove them until the flow is complete. Use a scoped, retry-safe issuer, one eligibility policy and a real authenticated PDF/verification path. Test mixed semesters, missing attendance, blocked candidates, duplicate generation, failed reads and restricted student access. Do not solve this by opening an entire college subtree.

### P1-10 · Two HTTP routes fail before their business logic

**Local HTTP + source · API.** Both compiled health routes returned HTTP 200; a separate synthetic renderer test made a valid PDF. These do not establish that the feature routes work.

| Feature | Evidence | Required acceptance test |
| --- | --- | --- |
| New résumé PDF | `src/shared/services/resumeService.ts:136–143` uses the dedicated `pdf` function. Both paths in `functions/src/routes/pdf.ts:80–83` register `requireRole` without `verifyAuth`. No preceding middleware populates `req.user`; `middleware/authz.ts:40–45` rejects it. The older API router includes verification and the résumé-specific limiter (`routes/resume.ts:92,489`); the dedicated one has only the general limiter. Local anonymous requests returned 401; handler order, not that response alone, establishes the defect. | Share the verified, role-checked and rate-limited route stack. Confirm an authenticated student receives a PDF, exactly one credit is reserved, failures refund it, and unauthorized requests do not use credits. |
| Form admission intake | `functions/src/admissions.ts:935–939,1124–1125` generates a direct function URL ending in `/api/admissions/ingest`. With the function name stripped, Express sees `/admissions/ingest`. Only `/api/admissions` is mounted (`functions/src/index.ts:214–241`). Locally the stripped path returned **404** and the prefixed path reached token validation (**401** for the empty test body). | Match the direct function URL and any compatibility prefix using one router. Exercise the generated form script in isolation, covering authenticated intake, duplicates, disabled intake and rejected input. |

### P1-11 · Billing and dashboards can report empty or misleading data

**Source · Admin/analytics.** These are active route or component contracts, not an inference that all tenants currently see them.

- `/superadmin/billing` reads `subscriptions` and `subscriptionPlans`, which have no matching client grant. Read errors become empty lists. Renewal reminder code only logs while the UI reports “sent” (`src/modules/superadmin/api/superAdminApi.ts:1763–1778,1845–1854,2144–2166`; `src/modules/superadmin/pages/SubscriptionBilling.tsx:214–221,253–259`).
- `src/modules/admin/pages/View360.tsx:170–208` issues a serial subquery per student against `students/{id}/assessments`, not the actual `studentAssessments` collection. Failures become “No assessments”. `AIAgentPage.tsx:53–76` reads a nonexistent rules path `colleges/{id}/attendanceSummary` in a `Promise.all`; one denial prevents **all** stats from updating. It also fetches all questions just to count them.
- `HODDashboard.tsx:28,120,772–774` displays `BA` when a department is missing. `src/modules/admin/hooks/useDashboardData.ts:81–107` only filters if a department exists. The result may be labelled BA while the underlying dataset is unfiltered. `src/modules/admin/api/dashboardApi.ts:152–224` uses college mirrors for students, attendance, assessments and scores; verify equivalence to canonical writers, especially for identifiers and historical coverage.

**Fix and verify:** decide which features are supported, use scoped aggregates or existing authoritative APIs and separate unavailable, denied, incomplete and truly empty states. Provide real delivery confirmation or disable reminders. Require department assignment or show an explicit approved college view. Verify seeded nonzero totals, policy-denied states and a real test reminder; avoid one request per student.

### P1-12 · Staging, maintenance scripts, rules fixtures and indexes are not aligned

**Source + SDK inspection · Release engineering.**

- `.firebaserc:3–4` maps `staging` and `default` to the same project. `package.json:23–28` and `scripts/deploy-functions-batched.mjs:17` also target the primary project by default. `src/shared/api/apiBase.ts:13–19,59–92` falls back to production endpoints. A different hosting channel alone is not an isolated backend.
- The installed Admin SDK returned `(default)` for the implicit Firestore client, compared with `default` for the application. Implicit clients include `scripts/restore-superadmin.mjs:147`, `identity-doctor.mjs:222`, `backfill-department.mjs:143`, `backfill-branch-ids.mjs:93`, `seed-phase2-assessment.mjs:57`, `seed-linked-assignment.mjs:90`; also `functions/scripts/seed-question-bank.mjs:345`, `backfill-question-bank-preview.mjs:81` and `migrate-materials-base64.mjs:88`. `scripts/assessment-emulator-run.mjs:29` and `scripts/academic-emulator-fixture.mjs:14` do the same. The rule tests use `context.firestore()` (`functions/test/firestore.rules.test.ts:75,416`), not an explicit named-database integration.
- `firestore.indexes.json` declares **81** collection-scope composites and no field overrides. Missing from source: collection-group indexes for `paymentOrders.razorpayOrderId` (`payments.ts:246`) and `officeStaff.uid` / `officeStaff.email` (`selfIdentity.ts:276–299`), plus the `attendanceRecords` student ID + descending date rebuild query (`attendanceSummary.ts:339–343`); the declared composite with a leading college ID serves a different query. The student transcript and both expiry-query composites **are** declared. The console may contain additional indexes. `deploy:all` intentionally does not deploy indexes.

**Fix and verify:** use a distinct project, explicit project/database selection and a fail-closed target check for tools. Print a safe target summary before any write and require a dry run, backup and rollback plan. Compare the live index inventory read-only with source, reconcile differences and demonstrate the exact queries on managed staging before relying on them. Do not delete console-only indexes as part of this exercise.

### P1-13 · Verify provenance of the tracked student seed

**Source · Privacy/operations.** `src/scripts/seedStudents.ts:1–24,5026–5042` contains 500 structured name, registration, phone, email, division and mentor records and a helper that deletes and reimports a college’s student **index**. The file describes a CSV origin. Whether this is synthetic or real is **unknown**. No application import of the helper was found. This is a repository-handling risk, not a finding that it shipped to browsers. No records are reproduced here.

**Fix and verify:** confirm provenance and authorization with the data owner. Prefer generated, obviously fictional fixtures. If real, restrict access, assess history and copies under the institution's privacy process, and coordinate any removal with repository owners. Keep destructive data utilities outside client source and require a verified non-production target. Minimize identifiers in routine browser and import logs (`AuthContext.tsx:137,164`, `studentAuth.ts:636–665`).

## 3. Quality, scale and release hardening

### P2-01 · Cold offline launch can display a blank page

**Reproduced with the production build · Web platform.** The login page requested **7 JS files, 2,874,687 bytes** on disk (802,895 bytes with local gzip). `/courses` requested 12 JS files, 3,730,115 bytes (1,044,400 gzip). These are asset totals, not measured mobile transfer times. The build produced 496 JS assets. Firebase (~951 kB), the course catalog (~845 kB) and the PDF library (~595 kB) all exceed the Vite warning threshold. Vite also reported a static/dynamic import conflict for `src/Firebase/config.ts`.

`vite.config.ts:64–111,204–226` excludes the PDF chunk from module preload and precache. But the built entry statically imported a shared helper **from the PDF chunk**. Removing a preload link does not remove that dependency. Workbox listed 24 entries, 18 unique cached resources, none the PDF file. In a controlled Chromium session:

| Test on `/login` | Result |
| --- | --- |
| Fresh online install, wait for service-worker control | 537 characters, two inputs |
| Clear HTTP cache only, leave service-worker storage, make the local origin unreachable and reload | `pdf-BGulr5f0.js` failed; **no text or inputs** |
| Revisit online under worker control, repeat the offline test | Runtime cache now included the PDF chunk; 537 characters, two inputs |

**Fix and verify:** isolate shared helpers from the lazy PDF group, or include the full critical import graph in the shell until it is split. Do not precache every route. Test first-install offline boot with the origin actually unavailable to the worker, a warm revisit and an upgrade from a previous build. Require a useful offline state, not offline authentication. Promote to a feature blocker if first-visit offline use is promised.

### P2-02 · Accessibility defects on entry and learning pages

**Reproduced · Design system.** Automated axe checks on the built public UI flagged serious contrast failures at **3.61:1** on the alternate portal links and the unauthorized-page CTA (`src/modules/auth/pages/Login.tsx:234`, `StudentLogin.tsx:202`, `Unauthorized.tsx:40`). `/courses` had **4 unnamed progress indicators and 9 contrast failures** at each tested width. The GenAI course overview at 360 px had **8 unnamed indicators and 2 contrast failures**. The shared `src/modules/courses/courseUi.tsx:9–15` progress bar has a value but no accessible name.

**Fix and verify:** give each progress bar its own course/module name. Meet 4.5:1 for normal text, including secondary text and buttons. Rerun axe on both themes and widths; add manual keyboard, focus, zoom, regional-script and screen-reader checks. A clean automated pass would still not establish WCAG compliance.

### P2-03 · Some navigation and identity contracts disagree

**Browser + source · Auth/routing.** Signed-out requests for `/student/assessments`, `/student/attendance` and `/student/challans` reached staff `/login`. `src/routes/components/RoleRoute.tsx:21–24` stores only the path. `src/modules/auth/pages/StudentLogin.tsx:43–49` sends successful sign-ins to the dashboard and rejects any non-student, while `auth/roleRoutes.ts:24–27,48–50` and `student/routes.tsx:42–47` assign the student shell to parents. The parent portal is explicitly unfinished. The current admin and HOD destinations also differ from the README role table. `src/modules/faculty/routes.tsx:131–143,177,207` registers both an active and retired question-bank path; the active route won in `matchRoutes`. This is a duplicate, **not** a demonstrated broken link.

**Fix and verify:** choose one supported parent experience or an explicit unavailable page. Route to the appropriate portal and honor validated, same-role return destinations including intended query parameters. Remove the duplicate and generate a table-driven role/route test. Do not count the old path-to-tab strings at `AdminDashboard.tsx:679–731` or `/prep` API paths as confirmed navigation defects.

**Repair applied (2026-12-12).** A parent now lands on `/student/parent`, a held page
(`src/modules/student/pages/ParentPortalHold.tsx` + `WorkflowHold` `parentPortal`), not the
student shell: the student pages query records a parent is not admitted to, so mounting them
rendered an empty dashboard with permission errors. `RoleRoute` for `/student` is now
`['student']` only. A new `src/modules/auth/roleRoutes.test.ts` pins the landing map, the
parent route and the redirect-safety rules, and is registered in `test:unit`.

### P2-04 · Authorization uses different sources of truth

**Source · Identity/platform.** The comment on `functions/src/identityShared.ts:199–240` describes token-first caller resolution. The implementation reads `users/{uid}` and falls back to `superadmins` only if the user document is absent. The assessment resolver uses token fields with profile fallback (`studentAssessments.ts:144–156`); Express takes authorization inputs from verified claims (`middleware/auth.ts:121–162`). The Firestore owner update rule protects core role and college fields (`firestore.rules:392–406`), so the differences alone do **not** demonstrate a privilege escalation. They do make drift, transfers and suspensions hard to reason about.

**Fix and verify:** document the trusted source, transition and revocation behavior for each decision. Make privileged writes fail closed on inconsistent identity data and provide a separate, audited repair workflow. As part of P0-01/02, test a stale token, missing anchor, missing claim, conflicting tenant, role change and suspended user across rules, callables and HTTP.

**Repair applied (2026-12-12).** The trusted source is now written down in
`docs/IDENTITY_REPAIR_RUNBOOK.md` and in the `firestore.rules` header: **claims are
authority, `users/{uid}` is a binding that can only restrict them** (role, college, and —
for admin/HOD — department must agree; a missing anchor leaves the claim authoritative;
a disabled/suspended/rotated anchor stops the token). Three concrete defects found and
fixed while tracing that contract:

- **A JSON `null` department locked accounts out.** `grantUserRole` wrote
  `department: null` into claims for every non-admin role; `token.get('department', '')`
  returns that null, not `''`, so the rules' `.trim()` was a type error and the erroring
  rule denied. Writers now omit the key (`withoutDepartment`), the rules read it
  defensively (`rawDepartment`), and `employeeClaims` drops a leftover tag on conversion.
- **The repair paths did not re-mint the department.** `syncMyIdentity` and
  `identityRepair` re-issued role and college only, so a department-tagged admin
  "self-healed" into a token its own anchor rejects. Both now write the anchor's tag, and
  `grantUserRole` deletes it from `users/{uid}` when a grant clears it (a merge ignored the
  omitted key, leaving the anchor permanently disagreeing).
- **The client never flagged a stale tag.** `detectClaimStaleness` compared role and college
  only, so the self-heal never ran for that state; it now compares `department` for
  admin/HOD exactly as `anchorAgrees` does, and all four self-heal call sites pass it.
  `syncIdentityClaims` also merges instead of replacing claims, so a repair no longer drops
  `mustChangePassword`/`grants` from an account that merely lacked a role claim.

Unit coverage: `functions/test/identityProvisioning.test.ts` (helpers + `departmentAgrees`),
`functions/test/selfIdentity.test.ts`, `src/shared/utils/identityClaims.test.ts`
(department staleness incl. the null shape). Rules coverage is parser-level plus the
emulator suite, which still cannot run without a JVM.

### P2-05 · Bounded reads and import batches can hide incomplete results

**Source · Data services.** `src/shared/utils/firestorePagination.ts:147–182` has a cursor, look-ahead and `truncated` flag. Several consumers discard the flag. Examples:

- `src/modules/superadmin/api/superAdminApi.ts:763–827` reads up to **12,500** students, joins colleges, then filters locally. It always returns `hasMore: false`; errors look like zero students. Dashboard scans stop at 200 × 25, then some results are sliced again (`src/modules/admin/api/dashboardApi.ts:17–19,152–225`). A deliberately recent feed is fine; it must not masquerade as an all-time total.
- `functions/src/assignmentAnalytics.ts:402–416` reads at most 500 assignments, 2,000 submissions and 2,000 students. These are independent subsets, so inferred submission rates need not be representative.
- `src/modules/admin/pages/UUCMSIntegration.tsx:26–70,84–197` computes status over up to 12,500 students but displays at most 5,000. Its CSV parser splits on commas/newlines; quoted fields can shift columns. Matching uses one or two sequential reads per row, followed by one batch commit. A failed commit loses the detailed per-row outcome. The import updates matches, not new students (`imported` stays zero).

**Fix and verify:** distinguish a partial page from an exhaustive result in the API and UI. Use bounded, resumable exports and scoped counts. Parse CSV with the project's CSV library, validate headers and data, preview matches and use resumable, deduplicated chunks. Test quoted commas, multiline fields, an ambiguous identity, a failed batch and cap + 1 datasets. Measure actual document counts and latency, not just modeled limits.

### P2-06 · Dependency and runtime drift need a tracked update

**Fresh lockfile installs + npm registry audit · Build/release.** These are npm's counts of affected packages on 12 December, not counts of independent flaws. “All” includes production; do not add the rows. Only the root production scan returned zero. No package upgrades were applied.

| Lockfile and tree | Moderate | High | Critical | Total |
| --- | ---: | ---: | ---: | ---: |
| Root, production | 0 | 0 | 0 | **0** |
| Root, all | 14 | 2 | 0 | **16** |
| Functions, production | 1 | 0 | 0 | **1** |
| Functions, all | 26 | 11 | 1 | **38** |

- Refresh the transitive Functions runtime `protobufjs` 7.6.5 first. npm reported two advisories on this package, [GHSA-vr58-973w-rrxh](https://github.com/advisories/GHSA-vr58-973w-rrxh) and [GHSA-85hq-9rm8-3w8q](https://github.com/advisories/GHSA-85hq-9rm8-3w8q), and a fix available. Reachability from application input was not established.
- The critical item is `cross-spawn` 7.0.6 in the **development** tree, Windows-specific ([GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)), not a critical advisory in the Functions production scan. Prioritize affected Windows tooling. The two high root entries are `sharp` 0.33.5 and Vite 5.4.21 (build/dev). Review compatible fixes separately from major migrations. Both audit steps in `.github/workflows/ci.yml:58–60,107–109` are non-blocking.
- Both manifests and CI specify Node 22; the root install warned that `@firebase/app` 0.16.7 and `@firebase/app-compat` 0.5.23 declare Node ≥24.12.0. Successful builds on 22 do not establish supported compatibility. `README.md:233` says Java 17+, but the installed Firebase CLI requires **21+** for emulators. `functions/package.json:38` has a `file:..` dependency outside the Functions source directory. The isolated package still loaded all exports without a resolvable parent; this is packaging debt, not a reproduced boot failure.

**Fix and verify:** update lockfiles in reviewed increments, avoid forced major upgrades, remove the unused parent link if confirmed and align the frontend toolchain with supported SDK engines independently of the Functions runtime. Require clean installs, both builds, both unit suites, rules, browser boot, PWA, PDF and a fresh production audit. Block new high/critical runtime findings, track time-limited exceptions for build tools and keep Java prerequisites current.

### P2-07 · Provider lifecycle and course metadata are stale or ambiguous

**Source + validator · AI/content operations.** `functions/src/config/aiModels.ts:57–120,205–225` still puts two models first whose own `shutdownOn` is **2026-10-20**. The metadata does not affect selection. Environment overrides, a fallback for unavailable models and a scheduled primary-model canary exist (`functions/src/aiModelCanary.ts:78–114`). This is a discrepancy with internal dates, **not proof of provider retirement or outage**. Separately, the course validator reports 56 topic hours against 60 declared for `genai-certification` but accepts the pack (`scripts/validate-course-pack.mjs:336`).

**Fix and verify:** confirm availability for the actual account and region, reconcile model choices, alert on a failed or skipped canary and test fallback latency and cost with provider doubles. Have the curriculum owner account for any independent study or assessment time in the missing four hours; require a documented exception or exact match.

### P2-08 · Green tests miss cross-service behavior

**Source + reproduced gaps · Engineering productivity.** Test registration, lint, the render harness and the nightly rules suite are useful controls. The render harness substitutes Auth, Firebase and several services (`scripts/render-check/vite.config.mts:23–49`). Some cost tests check constants or fixture arithmetic instead of executing the handler (`functions/test/costControls.test.ts:100–165`). The TypeScript builds use strict mode but exclude test sources; running `tsx` is not a typecheck of the tests. PR CI runs a rules subset, not the full suite. The separate scheme job manually lists four test files instead of the five in `test:scheme`; the omitted visibility suite is still in the regular unit gate.

The tracked TS/TSX inventory includes **25 files over 1,000 lines in each of `src/` and `functions/src/`**, including generated data. Prioritize components with overlapping responsibilities: `studentAssessments.ts` (3,196 lines), `classSchedule.ts` (3,589), `superAdminApi.ts` (2,665) and `Layout.tsx` (2,028). Parallel implementations have diverged most visibly in the two grading paths.

**Fix and verify:** start with the P0 regression cases in this report. Add CI assertions for generated Function bindings and the actual route stacks. Run the complete rules matrix when identity, rules or data access changes. Use the shared test scripts, typecheck tests separately, instrument real handler reads/writes and extract shared policy and grading code under tests. Do not begin with a broad rewrite.

## 4. What was verified

**Baseline:** 1,493 tracked files before this report. Node 22.22.3, npm 10.9.8. Clean lockfile installs at root and in `functions/` with the Puppeteer browser download skipped; browser checks used a separate temporary Chromium. No live sign-in, external data import or deployment. These results apply to the commit in the header, not necessarily the deployed version.

### Existing gates

| Gate | Result | Meaning |
| --- | --- | --- |
| `npm ci` in both packages | Pass, 860 / 927 packages added | Root engine warnings and deprecated build packages remain. |
| `npm run build` in both packages | Pass | Frontend TypeScript + Vite 5.4.21 (~14 MB `dist/`); Functions TypeScript. Bundle warnings in P2-01. |
| `npm run lint` in both packages | Pass | No warnings reported by the configured gates. |
| `node scripts/check-tests-registered.cjs` / `npm run check:dead-code` | Pass | 693 frontend TS/TSX files scanned for reachability, 595 reachable from `src/main.tsx`, 3 deliberately allowlisted orphans. This is not unused-export analysis. |
| Root `npm run test:unit` | **965/965** | No failures, skips or cancellations (after this review's repair pass; was 948). |
| `npm --prefix functions run test:unit` | **1,545/1,545** | No failures, skips or cancellations (was 1,495). |
| `npm run test:scheme` / `npm run test:cost` | **74/74** and **16/16** | Focused repeats; included in the **2,510** unit total, not additional tests. |
| `npm run test:render` / `npm run test:render:courses` | **400/400** and **126/126** | Stubbed UI and content checks, not 526 authenticated journeys. |
| `npm run validate:courses` | 4/4 packs valid | Digital marketing, GenAI, HR analytics, project management. See P2-07. |
| `node scripts/validate-question-paper.mjs` | 3/3 valid | BA, BCom and BSc JSON examples only. It does not validate the CSE CSV or built-in template. |
| `npm audit --json` with and without `--omit=dev` in each package | 1 clear, 3 with findings | Details in P2-06. No automated fix run. |
| [Main CI run 48999413008](https://github.com/smanoj1813-collab/Vriddhi-engineering/actions/runs/48999413008) | Success, same SHA, 12 Dec | Verified workflow and job results, including the course/related rules slice. Audits are advisory. |
| [Full rules run 49001904848](https://github.com/smanoj1813-collab/Vriddhi-engineering/actions/runs/49001904848) | Success, same SHA, 12 Dec | **Remote** Firebase emulator suite, Node 22 + Java 21. Not rerun locally: JDK and emulator binaries absent. The positive result applies to the cases in `functions/test/firestore.rules.test.ts`, not every tenant or deployment contract. |

### Independent checks and how to repeat them

These were temporary audit probes, not new repository tests. The input conditions and observed results are given here and above so they can be converted to regression tests without copying real data.

1. **Handlers.** Build Functions, load compiled exports in a demo-project process with live clients disabled, and invoke `.run` with synthetic identities. Use `functions/test/helpers/costStore.ts` as the in-memory data store. The audit adapter treated batch creates as sets for new IDs, applied report field projections and stubbed Auth methods. It does not enforce Firestore rules, real transaction conflicts, quotas, external judge execution or cloud event delivery. For example, compare a saved one-question coding answer at explicit submit versus past `autoSubmitAt` (P0-05); compare a section B enrolment against a section A schedule in the same branch/batch/semester (P0-03). The expiry and event handlers were invoked separately from the binding inspection.
2. **Template.** Use the repository's raw asset hooks with `tsx` to load the CSV-backed `CSE_PREASSESSMENT_TEMPLATE` and `duplicateTemplate`. Supply the duplicate as a ready college paper to the compiled preflight and scheduler. Inspect the frozen questions, settings and labels before grading. Also repeat at 401 embedded questions. This checks conversion and server behavior; it does not test a browser Firestore write or the remote template library.
3. **Bindings and packaging.** Inspect compiled `__endpoint` metadata: **139** exports (129 callable, 3 HTTP, 2 events, 5 scheduled). A second isolated install of the Functions manifests and compiled code with `--omit=dev --ignore-scripts --offline` loaded the same 139 endpoints. This does not exercise provider buildpacks, postinstall Chrome provisioning or runtime IAM.
4. **Routes and paths.** Compared 132 callable construction sites (115 distinct literal names plus three dynamic sites resolved in source) against the exports. **125 distinct frontend callable names**, all present. Checked 214 URL candidates against 189 route leaves; API prefixes, redirects and inactive mapping data require manual triage. For Firestore, 443 static path references produced 100 normalized shapes, compared with 138 rule patterns. Of 14 unmatched shapes, two were generic; the 12 concrete shapes are covered by P1-08/09/11. Another 101 dynamic expressions were not resolved by this pass. A shape match alone does not grant access or prove query, role or index compatibility.
5. **HTTP and browser.** Mounted the compiled Express functions locally with empty requests, separately rendered an 8,003-byte synthetic PDF with Chromium and inspected the route stacks. Ran 13 route/viewport cases in headless Chromium 158 against built assets at 360 or 1440 px, with external requests blocked. No uncaught page exceptions, missing local assets or horizontal overflow in those online-shell cases. Both login forms toggled password visibility and prompted for email on empty “Forgot”. Protected pages exercised signed-out redirection only. `/prep` could not load live backend content. Axe was limited to public entry, denial and course screens. P2-01 used a separate service-worker origin test.
6. **Privacy and configuration.** A redacted pattern scan of 1,459 tracked text files did not find a matching private key block, service-account JSON credential or recognized provider secret token. Firebase web configuration in a browser build is not by itself an administrative secret. Check project restrictions and authorization independently. This was not a scan of full repository history, logs, cloud secret stores or student data.

### What has improved since the previous review

Use the closeout in [the 2 December audit, §§9–10](PROJECT_AUDIT_2026-12-02.md#9-fix-pass-2026-12-02-same-branch), not its earlier open list. `/unauthorized` renders, the accounts route points at fee management, both lint jobs and full render checks run in CI, and indexes remain a separate deployment. Browser boot succeeded online. Platform template **creation** is now restricted in `firestore.rules:1984–1995` despite a stale note at `testTemplateApi.ts:271–273`. The paging helper is useful, but it does not establish that every caller reports completeness. The previous clean Functions production dependency result also no longer holds.

### Limits of assurance

This review combined repository-wide automated inventories with targeted manual tracing and synthetic workflow tests. It was not a line-by-line certification of every route, a penetration test, an accessibility certification, a legal assessment or a production incident investigation. No deployed database inventory, live rules, Storage permissions, IAM, backups, logs, user accounts, vendor responses, payment reconciliation, real-world read costs, load capacity or device fleet were inspected. An authenticated end-to-end staging run is still required. A passing unit, rendering or emulator suite is evidence for its fixtures, not a substitute for that run.

## 5. Release checklist and order of work

| Sequence | Accountable team | Evidence required to proceed |
| --- | --- | --- |
| 1. Contain and isolate | Release owner + platform | Separate project ID, explicit database ID, non-production services and confirmed rollback target. Keep affected operations on hold. Obtain data-owner review of the seed. |
| 2. Prove privacy and identity | Identity + frontend | Two-college positive/negative tests including list/get, upload ownership and account switching. Import cannot change a non-student identity. Successful creation is visible and credential delivery is verified independently. |
| 3. Prove academic correctness | Assessment + registrar | Restricted audiences match exactly. All five coding tasks have approved executable cases. Explicit submission and server expiry produce equivalent grading states. One judge job per answered attempt requiring judging, no premature final grades, complete reports and accurate attendance after reconciliation. |
| 4. Verify integrations | Platform + finance + registrar | Test-project events and indexes demonstrated; gateway test-mode ledger and order agree after retries. PDF, admissions, transcripts, hall tickets, billing and dashboard checks pass or the affected features are explicitly unavailable. |
| 5. Review existing records before release | Authorized institution operators | Read-only impact counts for queued jobs, graded-but-pending attempts, suspicious account conversions, stale summaries and unsettled orders. Preserve evidence, review proposed corrections with owners, take a backup and rehearse rollback. **Do not bulk regrade, change accounts or post financial corrections automatically.** |
| 6. Roll out in stages | Release owner | Re-run gates on the candidate SHA. Start with a monitored pilot. Track queue age, final-but-pending grades, summary drift, access denials, import delivery failures and unsettled payments. Stop expansion on an isolation failure, incorrect final grade or ledger mismatch. |

**Release rule:** close all six P0s with repeatable evidence before broad rollout. A P1 workflow should stay off until it passes its acceptance check. Assign the P2 work to named owners and make any deployment-specific exceptions explicit.
