# Content coverage audit — 2026-12-12

What learning content exists in this repository today, what it covers, and what
has not been started. Every figure below was read from the files; nothing is
estimated except where marked.

Repository state: `062df22` (PR #35 merged). No content changes were made by this
audit.

---

## 1. The three independent content systems

The app ships three separate bodies of learning content. They are not
interchangeable, have different authoring rules, and are seeded to different
places.

| System | Lives in | Delivered by | Unit of content |
| --- | --- | --- | --- |
| **Course packs** | `content/courses/` | Bundled into the build (`import.meta.glob`) | Self-contained certificate programme |
| **Prep study packs** | `functions/src/data/*SeedData.ts` | `/prep/seed-all` → Firestore | Per-degree-programme subject/topic packs |
| **Question banks** | `content/question-banks/` | Bulk import (faculty UI) or seeder | Per-subject exam questions |

---

## 2. Course packs — 4 of 4 planned complete

Self-contained certificate programmes rendered at `/courses` (public) and
`/student/courses` (college-scoped). Each is a real pack: manifest, lessons,
quiz banks, projects, assessment documents and a facilitator guide.

| Code | Title | Hours | Modules | Topics | Lessons | Words | Slide decks |
| --- | --- | --- | --- | --- | --- | --- | --- |
| VDM-101 | Digital Marketing | 52 | 8 | 36 | 31 | 48,254 | 1 of 8 modules |
| VGC-101 | GenAI for Career Impact | 60 | 8 | 41 | 35 | 66,904 | 1 of 8 modules |
| VHR-101 | HR Analytics | 60 | 8 | 29 | 24 | 38,866 | **8 of 8** |
| VPM-101 | Project Management | 60 | 8 | 29 | 24 | 38,842 | **8 of 8** |

All four have 8 quiz banks, 5 project briefs, 3 assessment docs and a
facilitator guide. All four were reviewed 2026-09-26/28.

### The one real gap in course packs

**In-app slide walkthroughs are 25% complete.** HR Analytics and Project
Management (authored later) have a deck for all 8 modules — 3 topics each, 24
topics per pack. Digital Marketing and GenAI have a single deck covering only
the first module's 4 topics. Since these two packs have 36 and 41 topics
respectively, about 69 topics have no slides.

This is the cheapest meaningful content win: the pattern is established, the
authoring convention is documented in `content/courses/README.md`, and slides are
explicitly optional so nothing is broken — they simply do not exist for those
two packs.

---

## 3. Prep study packs — 11 of 13 programmes covered

The Prep platform's programme catalogue
(`PREP_PROGRAM_CATALOG`, `functions/src/prepShared.ts:590`) lists **13**
programmes. A programme only appears in Prep Studio's seeder if a bundle is
registered in `PREP_SEED_BUNDLES` (`functions/src/routes/prep.ts:188`).

| # | Programme | Status | Subjects/Courses | Study units | Practice Qs |
| --- | --- | --- | --- | --- | --- |
| 1 | BBA | Complete | 20 subjects | 51 topics | 31 |
| 2 | B.Com | **Derived** — no own authoring pass | 19 (filtered from BA/BBA/BSc) | — | — |
| 3 | B.Sc | Complete | 8 subjects | 88 topics | 80 |
| 4 | BA | Complete | 8 subjects | 88 topics | 80 |
| 5 | M.Com | Complete | 8 subjects | 88 topics | 80 |
| 6 | CSE | Complete | 21 courses | 105 modules | 105 |
| 7 | ECE | Complete | 22 courses | 110 modules | 110 |
| 8 | EEE | Complete | 20 courses | 100 modules | 100 |
| 9 | ME | Complete | 20 courses | 100 modules | 100 |
| 10 | Civil (CV) | Complete | 20 courses | 100 modules | 100 |
| 11 | **BCA** | **NOT STARTED** | 0 | 0 | 0 |
| 12 | **MBA** | **NOT STARTED** | 0 | 0 | 0 |
| 13 | MCA | **NOT STARTED** | 0 | 0 | 0 |

Shared tracks, seeded separately and complete:

- **Aptitude** — Quantitative (48), Reasoning (36), Verbal (28) = 112 questions.
- **Companies** — placement guides (`companySeedData.ts`, 62 kB).
- **Universal** — cross-programme concept layer, 5 subjects / 14 topics / 14 MCQs.
- **Previous-year papers** — 50 papers across B.Com (18), BBA (18), B.Sc (6),
  BA (6), BBM (2). Engineering programmes have **no seeded PYQs**.
- **Drive PYQ inventory** — 175 public PDFs catalogued 2026-10-02
  (`drivePyqSources.json`), covering BBA, BSW, Languages and open electives.

### The three genuine gaps

**BCA, MBA, MCA have no content whatsoever.** They appear in the programme
catalogue so students can select them, but nothing is registered in
`PREP_SEED_BUNDLES`, so Prep Studio cannot seed them. A student browsing to BCA
or MBA sees an empty catalogue. This is the largest functional hole in Prep.

**B.Com has no authored pass.** `bcomSeedData.ts` is deliberately *derived*: it
selects the `bcom`-tagged slice of the BA, BBA and B.Sc bundles (6 + 11 + 2 = 19
subjects). That is a sound engineering decision — it avoids duplicating content
the studio already edits — but it means B.Com is only as deep as the other
bundles happen to be, and there is no B.Com-specific authoring. Indian
B.Com-specific papers (Income Tax, GST, Corporate Accounting, Auditing) are
covered only insofar as BBA carries them.

**Engineering PYQs are missing** while the four commerce/arts programmes have
them. The Drive inventory contains only BBA, BSW, Languages and open electives —
no CSE/ECE/EEE/ME/CV papers were ever inventoried.

---

## 4. Question banks — 1 of 23 subjects complete

`content/question-banks/` contains a single programme: **BBA**.

| Item | State |
| --- | --- |
| Core subjects declared | 22 (`subjects.json`) |
| Subjects with a bank | **22 of 22** |
| Questions per subject | 50 |
| **Total questions** | **1,100** |
| Elective groups declared | 5 (Marketing, Finance, HRM, Operations, IT/Systems) |
| Electives with a bank | **0 of 5** |

Every core subject carries 50 questions spread across all 6 units, mixing 7
question types (mcq 19, true_false 8, short_answer 8, fill_in_blank 6,
long_answer 6, case_based 2, numerical 1) and 3 difficulty bands (easy 22,
medium 24, hard 4). Quality is good; coverage stops at BBA.

**No other programme has a hand-authored question bank** — BA, B.Sc, B.Com,
M.Com, BCA, MBA, MCA and all five engineering branches have none. BBA is the
template to copy.

---

## 5. Other content

| Asset | State |
| --- | --- |
| BCU B.Com Sem 1 syllabus | 1 scheme (NEP 2020), Sem 1 only, 9 courses, 25 credits |
| Pre-assessment papers | 3 (BA, B.Com, B.Sc Sem 1), 5 questions each |
| Question paper template | 1 `.docx` |
| Engineering PYQ papers | 0 |

The BCU syllabus seed covers **Sem 1 of one programme**. Semesters 2–6 and every
other programme are unrepresented.

---

## 6. What is actually missing, ranked

Ranked by (student-visible breakage × number of students affected) ÷ effort.

| # | Gap | Impact | Effort |
| --- | --- | --- | --- |
| 1 | **BCA, MBA, MCA have zero content** | Students select these programmes and find an empty catalogue — visible breakage, not a thin section | High (3 full packs, CSE/ECE parity = 20 courses × 100 units each) |
| 2 | **Slide decks for VDM-101 and VGC-101** | 69 topics with no walkthrough in the two oldest packs; new packs have parity | Low — convention established, purely additive |
| 3 | **Elective banks for BBA** | 5 declared elective groups, 0 questions; students taking electives have nothing | Medium |
| 4 | **Question banks for non-BBA programmes** | 1,100 questions exist for BBA; every other programme has 0 | High (per programme) |
| 5 | **Engineering PYQs** | 4 programmes have papers, 5 engineering branches have none | Medium — needs source PDFs |
| 6 | **B.Com authored pass** | Derived only; no B.Com-specific papers | Medium |
| 7 | **BCU syllabus Sem 2–6** | Only Sem 1 of B.Com seeded | Medium |

### Recommendation

Start with **#1 (BCA)**, not because it is smallest — it is not — but because it
is the only gap where the product actively looks broken rather than incomplete.
BCA is also the closest analogue to CSE, which already has a complete,
well-documented 21-course pack to mirror; the ECE/EEE/ME/CV packs were built
exactly this way and `docs/HANDOFF_PREP_MECH_CIVIL.md` records the procedure,
the registration sites and the gotchas.

If the goal is instead maximum visible improvement per hour, **#2** is a
half-day job that completes two of the four certificate packs.

---

## 7. Where content is registered (for whoever starts)

Adding content is never just dropping files — several registries must agree:

- **New course pack** — `content/courses/<id>/course.json`. Discovered
  automatically by `import.meta.glob`; no code change. Validate with
  `npm run validate:courses`, `npm run test:render:courses`.
- **New Prep programme** — author `functions/src/data/<code>SeedData.ts`
  exporting `<CODE>_SUBJECTS`, `SEEDED_<CODE>_TOPICS`, `SEEDED_<CODE>_QUESTIONS`,
  then register the bundle in `PREP_SEED_BUNDLES`
  (`functions/src/routes/prep.ts:188`). Engineering branches additionally need
  `<code>SeedHelpers.ts` and the per-semester `Core*.ts` files.
- **Public hub visibility** — `PUBLIC_PROGRAM_CODES`
  (`src/modules/prep/prepPublicShared.tsx:47`), currently
  `['bca', 'cse', 'ece', 'eee', 'me', 'cv']`.
- **Question bank** — `content/question-banks/<programme>/`
  with `subjects.json` + `<Subject>/questions.json` + `questions.csv`.
  No code registration; imported through the faculty bulk importer.
