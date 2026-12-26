# Prep Studio CSE study-pack scope — 2026 candidate

**Status:** Curator-authored candidate content for Prep Studio. This is **not** an official VTU publication, a complete CSE degree syllabus, or a guarantee that a particular college uses this setup. Courses, module names and semester placements are verbatim from the college's own B.Tech CSE Curriculum sheet (the authoritative curriculum source); the overviews, subtopic briefs, worked examples, things-needed lists and practice items are authored candidate outline-level content. Students should compare the pack with their current college handout and **faculty should review it before it is recommended to a class**.

## What is in the CSE 2026 seed pack

The 2026 CSE seed contains **42 study-pack records, 210 five-module study units and 210 module-linked practice questions**, plus the same two cross-program universal supplement packs the route always adds (Student Toolkit, Science Reasoning — 8 topics). Each study unit renders in the existing Prep format: an explanation, subtopic briefs, a key model, a worked application, an exam tip, a solve method, a **things-needed (prerequisites)** list and a practice item.

### Hours, credits, marks and course codes are not shown

The public pages display **names only** — course names, module names, the semester and the content. Per-course hours, credits, total marks and the sheet's course codes vary college to college, so they are deliberately **not surfaced** on the public pages and not carried in the subject metadata. This is a display decision: the sheet data itself (module names, semester placements) stays verbatim and the sheet stays the source of truth for anything a college wants to confirm.

The 42 CSE-relevant courses (other branches' rows — CAD, chemistry, physics, math, mechanics, workshop — are deliberately **not** seeded; they are not CSE):

| Semester | Courses |
| --- | --- |
| Sem 1 | Engineering Mathematics - I (Calculus & Linear Algebra) · Applied Engineering Physics · Basic Electronics / Basic Electrical Engineering · Problem Solving through C Programming · Communicative & Technical English · Engineering Physics Lab · C Programming Lab |
| Sem 2 | Engineering Mathematics - II (Differential Equations & Transforms) · Applied Engineering Chemistry · Engineering Mechanics & Basic Mechanical/Civil Engg · Computer Aided Engineering Drawing (CAED) · Introduction to Python Programming & Data Analysis · Engineering Chemistry Lab · Engineering Workshop & Digital Fabrication Practice |
| Sem 3 | Discrete Mathematics & Graph Theory · Data Structures and Applications · Digital Logic & Computer Organization · Object Oriented Programming with Java / C++ · Operating Systems |
| Sem 4 | Design and Analysis of Algorithms (DAA) · Database Management Systems (DBMS) · Computer Networks · Software Engineering & Agile Practices · Probability, Linear Algebra & Optimization for AI/DS |
| Sem 5 | Theory of Computation · Artificial Intelligence & Machine Learning · Full-Stack Web Technologies · Professional Elective-I (Cloud Computing AWS/GCP / Data Warehousing / Cyber Security) · Mini Project - I (Full-Stack / AI-ML Application) |
| Sem 6 | Deep Learning & Neural Networks / Big Data Analytics · System Design, Microservices & DevOps · Professional Elective-II (Generative AI & LLMs / Blockchain / IoT / Mobile App Dev) · Open Elective-I · Mini Project - II & Mandatory Summer Internship |
| Sem 7 | Information & Network Security / MLOps · Professional Elective-III (Distributed Systems / NLP / Edge AI) · Professional Elective-IV · Open Elective-II · Major Capstone Project Phase - I |
| Sem 8 | Professional Elective-V (Online / Industry Certification) · Full-Semester SDE / AI Internship · Major Capstone Project Phase - II |

**Artifacts.** 39 of 42 courses carry hand-authored, sanitized SVG diagrams — 180 new diagrams for the 36 newly authored/re-seeded courses (Sem 1: Engineering Mathematics - I, Applied Engineering Physics, Basic Electronics / Basic Electrical Engineering, Communicative & Technical English, Engineering Physics Lab · Sem 2: Engineering Mathematics - II, Applied Engineering Chemistry, Engineering Mechanics & Basic Mechanical/Civil Engg, Computer Aided Engineering Drawing (CAED), Engineering Chemistry Lab, Engineering Workshop & Digital Fabrication Practice · Sem 3-7: every core and elective course) plus the 15 committed diagrams for the retained Sem-1 C (Problem Solving through C Programming, C Programming Lab) and Sem-2 Python (Introduction to Python Programming & Data Analysis) courses. Sem 8 (Professional Elective-V, Full-Semester SDE / AI Internship, Major Capstone Project Phase - II) is untouched and carries no diagrams or snippets. New Sem-1/Sem-2/Sem-3+ topics carry the SVG diagram only — snippets are **not** seeded for the new courses; the retained Sem-1 C and Sem-2 Python topics keep their committed snippets. The 10 first-year board images in `src/assets/prep-images/` (bcse104 / bcsel107) are **not** registered for any topic — they are inert. Boards are a separate, explicit, per-batch pipeline step (`scripts/visual-boards/`), not generated by this seed refresh.

This replaces both the 2022-era candidate map (21 packs / 105 units) and the earlier 2026 refresh (31 packs / 155 units). The old seed files are kept in the repo for review/rollback and are **no longer wired into the catalog** — do not remove them silently until the 2026 pass is merged and verified.

## Sheet-flagged truncations (verbatim, NOT completed)

The sheet has several module name cells with unterminated text. The seed copies them **verbatim** and the candidate status of the pack must not be softened by any completion:

- Data Structures and Applications — Module 5 "Trees (BST" (unterminated)
- Software Engineering & Agile Practices — Module 5 "Software Testing (Unit" (unterminated)
- Artificial Intelligence & Machine Learning — Module 3 "Classification (SVM" (unterminated)
- Professional Elective-I — Module 5 "AWS Core Services (EC2" (unterminated)
- Information & Network Security / MLOps — Module 1 "Cryptography (AES" (unterminated) and Module 3 "ECC)" (odd closing paren in the sheet)

Modules with repeated sheet names (electives/internships/capstones, which the sheet titles identically for all five modules) are kept as verbatim titles, e.g. Open Elective-I = "Cross-branch open elective" ×5, Professional Elective-III = "Advanced specialization elective" ×5, Professional Elective-IV = "Advanced specialization elective" ×5, Open Elective-II = "Interdisciplinary open elective" ×5, Professional Elective-V = "Self-study / Online certification" ×5, Mini Project - II & Mandatory Summer Internship = "SDE / Data Science / AI Summer Internship" ×5, Full-Semester SDE / AI Internship = "16-Week Industry Internship" ×5, Major Capstone Project Phase - I = "Team software product with live deployment" ×5. The per-module content (phases, iteration, review) is authored candidate outline-level content; it is not a sheet-sourced fact.

## Sheet-sourced activity labels

Each course description carries the sheet's own skills activity line (from the Skills tab, verbatim intent), e.g. Problem Solving through C Programming = Git / GitHub / Linux + coding-platform prep, Data Structures and Applications = LeetCode 100 data-structures mastery, Discrete Mathematics & Graph Theory = competitive-programming math foundations, Professional Elective-V = AWS / Kubernetes / TensorFlow certification. The Outcomes and References tabs are template lines only ("CO<n>: Apply and analyze <module> concepts …"; "AICTE Model Curriculum Standard Textbook …") — they are **not** substantive per-course content and are deliberately **not fabricated**.

## What this pack deliberately does NOT claim

- It is not a verified syllabus: no module map is promoted to "follows the official syllabus". Course codes/names/semesters are verbatim from the sheet; content is candidate outline-level.
- There is no verified per-course outcomes list (the sheet's Outcomes tab is a template).
- There is no verified per-course references list (the sheet's References tab is a template).
- No official exams, PYQs, model answers or lab manuals are included.
- No hours, credits, total marks, internals or course codes are shown: those vary college to college, so the public pages carry names and content only.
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
