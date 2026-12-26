# Prep Studio CSE study-pack scope — 2026 candidate (AICTE-VTU-CBCS-2026)

**Status:** Curator-authored candidate content for Prep Studio. This is **not** an official VTU publication, a complete CSE degree syllabus, or a guarantee that a particular college uses this scheme. Courses, module names, semester placements and the credits/hours line are verbatim from the college's own B.Tech CSE Curriculum sheet (the authoritative curriculum source); the overviews, subtopic briefs, worked examples, things-needed lists and practice items are authored candidate outline-level content. Students should compare the pack with their current college handout and **faculty should review it before it is recommended to a class**.

## Identity block (from the sheet's Program Info tab)

| Field | Value (verbatim) |
| --- | --- |
| University Name | AICTE / VTU / Autonomous B.Tech Standard |
| Program Name | Bachelor of Technology in Computer Science & Engineering |
| Scheme / Regulation | AICTE-VTU-CBCS-2026 |
| Branch / Stream | CSE |
| Academic Year | 2026-2027 |
| Total Semesters | 8 |
| Total Program Credits | 160 |
| Total Program Marks | 4600 |

## What is in the CSE 2026 seed pack

The 2026 CSE seed contains **42 study-pack records, 210 five-module study units and 210 module-linked practice questions**, plus the same two cross-program universal supplement packs the route always adds (Student Toolkit, Science Reasoning — 8 topics). Each study unit renders in the existing Prep format: an explanation, subtopic briefs, a key model, a worked application, an exam tip, a solve method, a **things-needed (prerequisites)** list and a practice item.

The 42 CSE-relevant courses (other branches' rows — CAD, chemistry, physics, math, mechanics, workshop — are deliberately **not** seeded; they are not CSE):

| Semester | Courses (sheet codes) | Credits / Hours |
| --- | --- | --- |
| Sem 1 | CSE-BMAT101 Engineering Mathematics - I (Calculus & Linear Algebra) · CSE-BPHY102 Applied Engineering Physics · CSE-BECE103 Basic Electronics / Basic Electrical Engineering · CSE-BCSE104 Problem Solving through C Programming · CSE-BENG105 Communicative & Technical English · CSE-BPHYL106 Engineering Physics Lab · CSE-BCSEL107 C Programming Lab | 4 cr / 40 h · 4 cr / 40 h · 3 cr / 40 h · 3 cr / 40 h · 2 cr / 25 h · 1 cr / 25 h · 1 cr / 25 h |
| Sem 2 | CSE-BMAT201 Engineering Mathematics - II (Differential Equations & Transforms) · CSE-BCHE202 Applied Engineering Chemistry · CSE-BMEC203 Engineering Mechanics & Basic Mechanical/Civil Engg · CSE-BCAD204 Computer Aided Engineering Drawing (CAED) · CSE-BPYT205 Introduction to Python Programming & Data Analysis · CSE-BCHEL206 Engineering Chemistry Lab · CSE-BWRKL207 Engineering Workshop & Digital Fabrication Practice | 4 cr / 40 h · 4 cr / 40 h · 3 cr / 40 h · 3 cr / 40 h · 3 cr / 40 h · 1 cr / 25 h · 1 cr / 25 h |
| Sem 3 | BCSE301 Discrete Mathematics & Graph Theory · BCSE302 Data Structures and Applications · BCSE303 Digital Logic & Computer Organization · BCSE304 Object Oriented Programming with Java / C++ · BCSE305 Operating Systems | 4 · 4 · 3 · 4 · 3 |
| Sem 4 | BCSE401 Design and Analysis of Algorithms (DAA) · BCSE402 Database Management Systems (DBMS) · BCSE403 Computer Networks · BCSE404 Software Engineering & Agile Practices · BCSE405 Probability, Linear Algebra & Optimization for AI/DS | 4 · 4 · 3 · 3 · 3 |
| Sem 5 | BCSE501 Theory of Computation · BCSE502 Artificial Intelligence & Machine Learning · BCSE503 Full-Stack Web Technologies · BCSE504 Professional Elective-I (Cloud Computing AWS/GCP / Data Warehousing / Cyber Security) · BCSEP505 Mini Project - I (Full-Stack / AI-ML Application) | 3 · 4 · 4 · 3 · 2 |
| Sem 6 | BCSE601 Deep Learning & Neural Networks / Big Data Analytics · BCSE602 System Design, Microservices & DevOps · BCSE603 Professional Elective-II (Generative AI & LLMs / Blockchain / IoT / Mobile App Dev) · BCSE604 Open Elective-I · BCSEI605 Mini Project - II & Mandatory Summer Internship | 4 · 3 · 3 · 3 · 2 |
| Sem 7 | BCSE701 Information & Network Security / MLOps · BCSE702 Professional Elective-III (Distributed Systems / NLP / Edge AI) · BCSE703 Professional Elective-IV · BCSE704 Open Elective-II · BCSEP705 Major Capstone Project Phase - I | 3 · 3 · 3 · 3 · 3 |
| Sem 8 | BCSE801 Professional Elective-V (Online / Industry Certification) · BCSEI803 Full-Semester SDE / AI Internship · BCSEP802 Major Capstone Project Phase - II | 3 · 6 · 8 |

(Total credits = 135 across the 42 courses — full 160 credits includes the non-CSE common/AEC/SEC courses, which are out of scope here.)

**Artifacts.** 39 of 42 courses carry hand-authored, sanitized SVG diagrams — 180 new diagrams for the 36 newly authored/re-seeded courses (Sem 1: BMAT101, BPHY102, BECE103, BENG105, BPHYL106 · Sem 2: BMAT201, BCHE202, BMEC203, BCAD204, BCHEL206, BWRKL207 · Sem 3-7: BCSE301-305, BCSE401-405, BCSE501-505, BCSE601-605, BCSE701-705) plus the 15 committed diagrams for the retained Sem-1 C (BCSE104, BCSEL107) and Sem-2 Python (BPYT205) courses. Sem 8 (BCSE801, BCSEI803, BCSEP802) is untouched and carries no diagrams or snippets. New Sem-1/Sem-2/Sem-3+ topics carry the SVG diagram only — snippets are **not** seeded for the new courses; the retained Sem-1 C and Sem-2 Python topics keep their committed snippets. The 10 first-year board images in `src/assets/prep-images/` (bcse104 / bcsel107) are **not** registered for any topic — they are inert. Boards are a separate, explicit, per-batch pipeline step (`scripts/visual-boards/`), not generated by this seed refresh.

This replaces both the 2022-era candidate map (21 packs / 105 units) and the earlier 2026 refresh (31 packs / 155 units). The old seed files are kept in the repo for review/rollback and are **no longer wired into the catalog** — do not remove them silently until the 2026 pass is merged and verified.

## Sheet-flagged truncations (verbatim, NOT completed)

The sheet has several module name cells with unterminated text. The seed copies them **verbatim** and the candidate status of the pack must not be softened by any completion:

- BCSE302 — Module 5 "Trees (BST" (unterminated)
- BCSE404 — Module 5 "Software Testing (Unit" (unterminated)
- BCSE502 — Module 3 "Classification (SVM" (unterminated)
- BCSE504 — Module 5 "AWS Core Services (EC2" (unterminated)
- BCSE701 — Module 1 "Cryptography (AES" (unterminated) and Module 3 "ECC)" (odd closing paren in the sheet)

Modules with repeated sheet names (electives/internships/capstones, which the sheet titles identically for all five modules) are kept as verbatim titles, e.g. BCSE604 = "Cross-branch open elective" ×5, BCSE702 / BCSE703 = "Advanced specialization elective" ×5, BCSE704 = "Interdisciplinary open elective" ×5, BCSE801 = "Self-study / Online certification" ×5, BCSEI605 = "SDE / Data Science / AI Summer Internship" ×5, BCSEI803 = "16-Week Industry Internship" ×5, BCSEP505 = "Team software product with live deployment" ×5. The per-module content (phases, iteration, review) is authored candidate outline-level content; it is not a sheet-sourced fact.

## Sheet-sourced activity labels

Each course description carries the sheet's own skills activity line (from the Skills tab, verbatim intent), e.g. BCSE104 = Git / GitHub / Linux + coding-platform prep, BCSE302 = LeetCode 100 data-structures mastery, BCSE301 = competitive-programming math foundations, BCSE801 = AWS / Kubernetes / TensorFlow certification. The Outcomes and References tabs are template lines only ("CO<n>: Apply and analyze <module> concepts …"; "AICTE Model Curriculum Standard Textbook …") — they are **not** substantive per-course content and are deliberately **not fabricated**.

## What this pack deliberately does NOT claim

- It is not a verified syllabus: no module map is promoted to "follows the official syllabus". Course codes/names/semesters are verbatim from the sheet; content is candidate outline-level.
- There is no verified per-course outcomes list (the sheet's Outcomes tab is a template).
- There is no verified per-course references list (the sheet's References tab is a template).
- No official exams, PYQs, model answers or lab manuals are included.
- The 2022-era supplemental "Mathematical Foundations for Computing" course and the first-year display retag no longer apply: the 2026 seed has **no** `moduleLabel` and every course carries Modules 1–5 exactly as the sheet shows.
- The 10 first-year board images in `src/assets/prep-images/` (bcse104 / bcsel107) are not registered for any topic — they render nowhere and carry no seed role. The 10 board images are untracked locally (loose files) and are deliberately **not** part of this change; committing them is a separate decision for the team. The deterministic visual-boards pipeline (`scripts/visual-boards/`) is the standing mechanism for new boards; generating boards for the 210 units is a separate, explicit, per-batch step and is out of scope here.

## Faculty review before wider use

Before a department recommends this pack, a faculty member should:

1. Compare the five units of each course with the current college detailed syllabus and note any unit missing, extra, split differently or in a different order.
2. Confirm the truncated module cells against the college's handout (Trees (BST / Software Testing (Unit / Classification (SVM / AWS Core Services (EC2 / Cryptography (AES / ECC)). The seed copies these cells verbatim and never completes them.
3. Confirm that the 42 courses and elective choices (Open Elective-I, Professional Elective-III/IV, Open Elective-II, Professional Elective-V) match the college's own registration scheme — the sheet is the source; the college handout is the check.
4. Re-derive one worked example per course with the values the college permits and correct any value that differs.
5. Confirm semester-8 Capstone Phase I/II and the Summer/Full-Semester Internships against the college's own internship handout.
6. Record corrections and send them to the Prep content maintainers so the seed can be updated and re-seeded.
