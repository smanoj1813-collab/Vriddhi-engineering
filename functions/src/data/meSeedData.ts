import { buildMeCatalog } from './meSeedHelpers'
import { ME_SEMESTERS_2026 } from './me2026Seed'

/**
 * 2026 candidate B.Tech ME curriculum — AICTE-VTU-CBCS-2026 (college sheet).
 *
 * 46 Mechanical Engineering-relevant courses across 8 semesters (230 five-module study units).
 * Course names, semesters and module names are verbatim from the college sheet;
 * the overviews, subtopics, worked examples and practice items are authored
 * candidate outline-level content — NOT a verified college syllabus.
 * Per-course hours, total marks, credits and course codes are college-specific
 * and deliberately not surfaced — see docs/PREP_ME_CONTENT_SCOPE.md.
 * Uniform candidate status: see docs/PREP_ME_CONTENT_SCOPE.md.
 */
export const ME_COURSE_SEEDS = ME_SEMESTERS_2026

const ME_CATALOG = buildMeCatalog(ME_COURSE_SEEDS)

export const ME_SUBJECTS = ME_CATALOG.subjects
export const SEEDED_ME_TOPICS = ME_CATALOG.topics
export const SEEDED_ME_QUESTIONS = ME_CATALOG.questions
